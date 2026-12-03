import React, { useMemo, useState } from 'react';
import {
  History,
  Banknote,
  Search,
  Calendar,
  Building2,
  User,
  Wallet,
  CreditCard,
  CheckCircle2,
  ArrowRight,
  X,
  Plus,
  Truck,
  ArrowDownUp,
  Coins,
  Receipt,
  Sparkles,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import { LedgerDetailModal, LedgerDetailTarget } from './LedgerDetailModal';
import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  Order,
  PaymentAllocation,
  PaymentMethod,
  PaymentTransaction,
} from '../types/order';
import {
  formatVND,
  formatDateTimeVN,
  formatDateDDMMYYYY,
  formatNumber,
  evaluateDeliveryOverdue,
  summarizeCustomerOverdue,
} from '../utils/orderCalculations';
import { getCustomerReconciliationLedger } from '../services/paymentService';
import { normalizeCustomerCode, orderBelongsToCustomer } from '../utils/customerProductUtils';
import { PaginationBar, paginateItems } from './PaginationBar';

type HistorySubTab = 'transactions' | 'deliveries' | 'allocations' | 'advances';

const formatAllocationModeLabel = (mode?: string): string => {
  switch (mode) {
    case 'FIFO':
      return 'Cũ trừ trước (FIFO)';
    case 'MANUAL':
      return 'Tự chọn phiếu';
    case 'ADVANCE':
      return 'Cọc / Trả trước';
    case 'ADVANCE_OFFSET':
      return 'Cấn trừ từ cọc';
    default:
      return mode || 'Khác';
  }
};

interface PaymentHistoryViewProps {
  payments: PaymentTransaction[];
  deliveries?: DeliveryRecord[];
  paymentAllocations?: PaymentAllocation[];
  customerAdvances?: CustomerAdvance[];
  orders: Order[];
  customers: Customer[];
  onOpenPaymentForOrder: (order: Order) => void;
  onOpenPaymentForDelivery?: (delivery: DeliveryRecord) => void;
  onOpenPaymentForCustomer: (customer: Customer, unpaidOrders: Order[]) => void;
  onSelectOrder: (order: Order) => void;
  onLoadDemoData?: () => void;
  canAdjustPayment?: boolean;
  onReversePayment?: (payload: { paymentId: string; reason: string }) => Promise<void>;
}

export const PaymentHistoryView: React.FC<PaymentHistoryViewProps> = ({
  payments,
  deliveries = [],
  paymentAllocations = [],
  customerAdvances = [],
  orders,
  customers,
  onOpenPaymentForOrder,
  onOpenPaymentForDelivery,
  onOpenPaymentForCustomer,
  onSelectOrder,
  onLoadDemoData,
  canAdjustPayment = true,
  onReversePayment,
}) => {
  const [subTab, setSubTab] = useState<HistorySubTab>('transactions');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('ALL');
  const [customerFilterSearch, setCustomerFilterSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Khách Sỉ' | 'Khách Lẻ'>('ALL');
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerSort, setLedgerSort] = useState<'newest' | 'oldest' | 'amount-desc'>('newest');
  const [detailTarget, setDetailTarget] = useState<LedgerDetailTarget | null>(null);

  // O(N) pre-aggregated txCount & remainingDebt per customer (scales to 500 customers x 10,000 orders)
  const customerMetricsMap = useMemo(() => {
    const txCountByCode = new Map<string, number>();
    const txCountByName = new Map<string, number>();
    for (const p of payments) {
      const code = normalizeCustomerCode(p.customerCode);
      const name = (p.customerName || '').trim().toLowerCase();
      if (code) txCountByCode.set(code, (txCountByCode.get(code) || 0) + 1);
      if (name) txCountByName.set(name, (txCountByName.get(name) || 0) + 1);
    }

    const activeDelivs = deliveries.filter((d) => !d.isVoided);
    const useDeliveries = activeDelivs.length > 0;
    const debtByCode = new Map<string, number>();
    const debtByName = new Map<string, number>();

    if (useDeliveries) {
      for (const d of activeDelivs) {
        const debt = d.remainingDebt || 0;
        if (debt <= 0) continue;
        const code = normalizeCustomerCode(d.customerCode);
        const name = (d.customerName || '').trim().toLowerCase();
        if (code) debtByCode.set(code, (debtByCode.get(code) || 0) + debt);
        if (name) debtByName.set(name, (debtByName.get(name) || 0) + debt);
      }
    } else {
      for (const o of orders) {
        if (o.inputStatus === 'Đã hủy') continue;
        const debt = o.remainingDebt || 0;
        if (debt <= 0) continue;
        const code = normalizeCustomerCode(o.customerCode);
        const name = (o.customerName || '').trim().toLowerCase();
        if (code) debtByCode.set(code, (debtByCode.get(code) || 0) + debt);
        else if (name) debtByName.set(name, (debtByName.get(name) || 0) + debt);
      }
    }

    const result = new Map<string, { txCount: number; debt: number }>();
    for (const c of customers) {
      const cNorm = normalizeCustomerCode(c.id);
      const cName = c.name.trim().toLowerCase();
      const txCount = cNorm
        ? txCountByCode.get(cNorm) ?? txCountByName.get(cName) ?? 0
        : txCountByName.get(cName) ?? 0;
      const debt = useDeliveries
        ? cNorm
          ? debtByCode.get(cNorm) ?? debtByName.get(cName) ?? 0
          : debtByName.get(cName) ?? 0
        : cNorm
        ? debtByCode.get(cNorm) ?? 0
        : debtByName.get(cName) ?? 0;
      result.set(c.id, { txCount, debt });
    }
    return result;
  }, [customers, payments, deliveries, orders]);

  const filteredSelectorCustomers = useMemo(() => {
    const q = customerFilterSearch.trim().toLowerCase();
    const list = q
      ? customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.id.toLowerCase().includes(q)
        )
      : customers;
    return list;
  }, [customers, customerFilterSearch]);

  const visibleCustomerChips = useMemo(() => {
    const sorted = [...filteredSelectorCustomers].sort((a, b) => {
      if (a.id === selectedCustomerId) return -1;
      if (b.id === selectedCustomerId) return 1;
      const da = customerMetricsMap.get(a.id)?.debt || 0;
      const db = customerMetricsMap.get(b.id)?.debt || 0;
      return db - da;
    });
    return sorted.slice(0, 12);
  }, [filteredSelectorCustomers, selectedCustomerId, customerMetricsMap]);

  // Per-tab & sidebar pagination state (10 / 20 / 50 / 100)
  const [txPage, setTxPage] = useState(1);
  const [txPageSize, setTxPageSize] = useState<number>(20);
  const [delPage, setDelPage] = useState(1);
  const [delPageSize, setDelPageSize] = useState<number>(20);
  const [allocPage, setAllocPage] = useState(1);
  const [allocPageSize, setAllocPageSize] = useState<number>(20);
  const [advPage, setAdvPage] = useState(1);
  const [advPageSize, setAdvPageSize] = useState<number>(20);
  const [unpaidQueuePage, setUnpaidQueuePage] = useState(1);
  const [unpaidQueuePageSize, setUnpaidQueuePageSize] = useState<number>(10);

  React.useEffect(() => {
    setTxPage(1);
    setDelPage(1);
    setAllocPage(1);
    setAdvPage(1);
  }, [selectedCustomerId, methodFilter, typeFilter, deliveryStatusFilter, fromDate, toDate, searchQuery]);

  React.useEffect(() => {
    setUnpaidQueuePage(1);
  }, [selectedCustomerId]);

  const selectedCustomer = useMemo(
    () => (selectedCustomerId === 'ALL' ? null : customers.find((c) => c.id === selectedCustomerId) || null),
    [selectedCustomerId, customers]
  );

  const matchesSelectedCustomer = (code?: string, name?: string): boolean => {
    if (!selectedCustomer) return true;
    const norm = normalizeCustomerCode(code);
    const custNorm = normalizeCustomerCode(selectedCustomer.id);
    if (norm && custNorm && norm === custNorm) return true;
    return (name || '').trim().toLowerCase() === selectedCustomer.name.trim().toLowerCase();
  };

  // Unpaid DeliveryRecords sorted oldest-first (FIFO order)
  const unpaidDeliveries = useMemo(
    () =>
      deliveries
        .filter((d) => !d.isVoided && (d.remainingDebt || 0) > 0)
        .sort((a, b) =>
          (a.deliveryDate || a.deliveredAt || a.createdAt).localeCompare(
            b.deliveryDate || b.deliveredAt || b.createdAt
          )
        ),
    [deliveries]
  );

  // Active unpaid orders for fallback quick collection
  const unpaidOrders = useMemo(
    () =>
      orders
        .filter((o) => o.inputStatus !== 'Đã hủy' && (o.remainingDebt || 0) > 0)
        .sort((a, b) => (b.remainingDebt || 0) - (a.remainingDebt || 0)),
    [orders]
  );

  const totalSystemDebt = useMemo(() => {
    const activeDeliveries = deliveries.filter((d) => !d.isVoided);
    if (activeDeliveries.length > 0) {
      return activeDeliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0);
    }
    return unpaidOrders.reduce((s, o) => s + (o.remainingDebt || 0), 0);
  }, [deliveries, unpaidOrders]);

  const totalOpenAdvances = useMemo(
    () =>
      customerAdvances
        .filter((a) => a.status === 'Còn dư' && a.remainingAmount > 0)
        .reduce((s, a) => s + a.remainingAmount, 0),
    [customerAdvances]
  );

  // Filtered transactions
  const filteredPayments = useMemo(() => {
    const list = payments.filter((tx) => {
      if (!matchesSelectedCustomer(tx.customerCode, tx.customerName)) return false;
      if (typeFilter !== 'ALL' && tx.customerType !== typeFilter) return false;
      if (methodFilter !== 'ALL' && tx.method !== methodFilter) return false;

      const datePart = (tx.paidAt || '').slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          tx.id.toLowerCase().includes(q) ||
          tx.orderId.toLowerCase().includes(q) ||
          (tx.deliveryIds || []).some((d) => d.toLowerCase().includes(q)) ||
          (tx.customerName || '').toLowerCase().includes(q) ||
          (tx.customerCode || '').toLowerCase().includes(q) ||
          (tx.confirmedBy || '').toLowerCase().includes(q) ||
          (tx.note || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (ledgerSort === 'oldest') {
      return [...list].sort((a, b) => (a.paidAt || '').localeCompare(b.paidAt || ''));
    }
    if (ledgerSort === 'amount-desc') {
      return [...list].sort((a, b) => (b.amount || 0) - (a.amount || 0));
    }
    return [...list].sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || ''));
  }, [payments, selectedCustomer, typeFilter, methodFilter, fromDate, toDate, searchQuery, ledgerSort]);

  // Filtered DeliveryRecords
  const filteredDeliveries = useMemo(() => {
    const list = deliveries.filter((d) => {
      if (!matchesSelectedCustomer(d.customerCode, d.customerName)) return false;
      if (typeFilter !== 'ALL' && d.customerType !== typeFilter) return false;
      if (deliveryStatusFilter === 'UNPAID' && d.remainingDebt <= 0) return false;
      if (deliveryStatusFilter === 'PAID' && d.remainingDebt > 0) return false;

      const datePart = (d.deliveryDate || '').slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          d.deliveryNumber.toLowerCase().includes(q) ||
          d.orderIds.some((oid) => oid.toLowerCase().includes(q)) ||
          (d.customerName || '').toLowerCase().includes(q) ||
          (d.driverName || '').toLowerCase().includes(q) ||
          (d.confirmedBy || '').toLowerCase().includes(q) ||
          d.items.some((it) => it.productName.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    if (ledgerSort === 'oldest') {
      return [...list].sort((a, b) => (a.deliveryDate || a.createdAt).localeCompare(b.deliveryDate || b.createdAt));
    }
    if (ledgerSort === 'amount-desc') {
      return [...list].sort((a, b) => (b.remainingDebt || b.totalAmount || 0) - (a.remainingDebt || a.totalAmount || 0));
    }
    return [...list].sort((a, b) => (b.deliveryDate || b.createdAt).localeCompare(a.deliveryDate || a.createdAt));
  }, [deliveries, selectedCustomer, typeFilter, deliveryStatusFilter, fromDate, toDate, searchQuery, ledgerSort]);

  // Filtered PaymentAllocations
  const filteredAllocations = useMemo(() => {
    const list = paymentAllocations.filter((a) => {
      if (!matchesSelectedCustomer(a.customerCode, a.customerName)) return false;
      const datePart = (a.allocatedAt || '').slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          a.id.toLowerCase().includes(q) ||
          a.paymentId.toLowerCase().includes(q) ||
          (a.deliveryNumber || '').toLowerCase().includes(q) ||
          a.orderId.toLowerCase().includes(q) ||
          a.customerName.toLowerCase().includes(q) ||
          (a.note || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (ledgerSort === 'oldest') {
      return [...list].sort((a, b) => (a.allocatedAt || '').localeCompare(b.allocatedAt || ''));
    }
    if (ledgerSort === 'amount-desc') {
      return [...list].sort((a, b) => (b.allocatedAmount || 0) - (a.allocatedAmount || 0));
    }
    return [...list].sort((a, b) => (b.allocatedAt || '').localeCompare(a.allocatedAt || ''));
  }, [paymentAllocations, selectedCustomer, fromDate, toDate, searchQuery, ledgerSort]);

  // Filtered CustomerAdvances
  const filteredAdvances = useMemo(() => {
    const list = customerAdvances.filter((adv) => {
      if (!matchesSelectedCustomer(adv.customerCode, adv.customerName)) return false;
      const datePart = (adv.receivedAt || '').slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          adv.id.toLowerCase().includes(q) ||
          adv.paymentId.toLowerCase().includes(q) ||
          (adv.orderId || '').toLowerCase().includes(q) ||
          adv.customerName.toLowerCase().includes(q) ||
          (adv.note || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (ledgerSort === 'oldest') {
      return [...list].sort((a, b) => (a.receivedAt || '').localeCompare(b.receivedAt || ''));
    }
    if (ledgerSort === 'amount-desc') {
      return [...list].sort((a, b) => (b.remainingAmount || b.originalAmount || 0) - (a.remainingAmount || a.originalAmount || 0));
    }
    return [...list].sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));
  }, [customerAdvances, selectedCustomer, fromDate, toDate, searchQuery, ledgerSort]);

  const txSlice = useMemo(() => paginateItems(filteredPayments, txPage, txPageSize), [filteredPayments, txPage, txPageSize]);
  const delSlice = useMemo(() => paginateItems(filteredDeliveries, delPage, delPageSize), [filteredDeliveries, delPage, delPageSize]);
  const allocSlice = useMemo(() => paginateItems(filteredAllocations, allocPage, allocPageSize), [filteredAllocations, allocPage, allocPageSize]);
  const advSlice = useMemo(() => paginateItems(filteredAdvances, advPage, advPageSize), [filteredAdvances, advPage, advPageSize]);

  const stats = useMemo(() => {
    const totalFiltered = filteredPayments.reduce((s, p) => s + p.amount, 0);
    const totalCash = filteredPayments
      .filter((p) => p.method === 'Tiền mặt')
      .reduce((s, p) => s + p.amount, 0);
    const totalBank = filteredPayments
      .filter((p) => p.method === 'Chuyển khoản')
      .reduce((s, p) => s + p.amount, 0);
    return { totalFiltered, totalCash, totalBank };
  }, [filteredPayments]);

  const selectedCustomerSummary = useMemo(() => {
    if (!selectedCustomer) return null;
    const custOrders = orders.filter(
      (o) => orderBelongsToCustomer(o, selectedCustomer) && o.inputStatus !== 'Đã hủy'
    );
    const custUnpaid = custOrders.filter((o) => (o.remainingDebt || 0) > 0);
    const custDeliveries = deliveries.filter(
      (d) => !d.isVoided && matchesSelectedCustomer(d.customerCode, d.customerName)
    );
    const custAdvances = customerAdvances.filter(
      (a) =>
        matchesSelectedCustomer(a.customerCode, a.customerName) &&
        a.status === 'Còn dư' &&
        a.remainingAmount > 0
    );

    const ledger = getCustomerReconciliationLedger({
      customerCode: selectedCustomer.id,
      customerName: selectedCustomer.name,
      orders,
      deliveries,
      payments,
      advances: customerAdvances,
    });
    const overdueSummary = summarizeCustomerOverdue(custDeliveries, selectedCustomer, custOrders);

    return {
      orderCount: custOrders.length,
      deliveryCount: custDeliveries.length,
      estimatedTotalWithVat: custOrders.reduce(
        (s, o) => s + (o.estimatedTotalWithVat ?? o.totalWithVat ?? 0),
        0
      ),
      deliveredReceivable: ledger.totalDeliveredNet,
      totalPaid: ledger.totalCashPaid,
      remainingDebt: custDeliveries.length > 0 ? ledger.remainingReceivableOnDeliveries : ledger.remainingReceivableOnOrders,
      advanceBalance: custAdvances.reduce((s, a) => s + a.remainingAmount, 0),
      unpaidOrders: custUnpaid,
      unpaidDeliveries: custDeliveries.filter((d) => !d.isVoided && d.remainingDebt > 0),
      ledger,
      overdueSummary,
    };
  }, [selectedCustomer, orders, deliveries, payments, customerAdvances]);

  const filteredUnpaidDeliveries = useMemo(() => {
    if (!selectedCustomer) return unpaidDeliveries;
    return unpaidDeliveries.filter((d) => matchesSelectedCustomer(d.customerCode, d.customerName));
  }, [unpaidDeliveries, selectedCustomer]);

  const unpaidQueueSlice = useMemo(
    () => paginateItems(filteredUnpaidDeliveries, unpaidQueuePage, unpaidQueuePageSize),
    [filteredUnpaidDeliveries, unpaidQueuePage, unpaidQueuePageSize]
  );

  const filteredUnpaidOrders = useMemo(() => {
    if (!selectedCustomer) return unpaidOrders;
    return unpaidOrders.filter((o) => orderBelongsToCustomer(o, selectedCustomer));
  }, [unpaidOrders, selectedCustomer]);

  const getDeliveryBadge = (deliveryId: string) => {
    const found = deliveries.find((d) => d.id === deliveryId || d.deliveryNumber === deliveryId);
    return found ? found.deliveryNumber : deliveryId;
  };

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-600 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Sổ Thu Tiền, Công Nợ Từng Lần Giao & Phân Bổ FIFO
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Công nợ chỉ phát sinh theo từng phiếu giao hàng thực tế (GH-...). Tiền cọc trước giao & tiền dư được giữ trong Khoản Trả Trước (ADV-) để cấn trừ minh bạch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          {onLoadDemoData && (
            <button
              type="button"
              onClick={onLoadDemoData}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              title="Nạp lại bộ dữ liệu mẫu gồm đơn nhiều mặt hàng, 5 phiếu giao, phân bổ FIFO và trả trước"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span>Nạp Demo mẫu</span>
            </button>
          )}
          {(unpaidDeliveries.length > 0 || unpaidOrders.length > 0) && (
            <button
              type="button"
              onClick={() => {
                if (filteredUnpaidDeliveries.length > 0 && onOpenPaymentForDelivery) {
                  onOpenPaymentForDelivery(filteredUnpaidDeliveries[0]);
                } else {
                  onOpenPaymentForOrder(filteredUnpaidOrders[0] || unpaidOrders[0]);
                }
              }}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ghi nhận thu tiền & phân bổ</span>
            </button>
          )}
        </div>
      </div>

      {/* 5 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 block">Tổng đã thu (đang lọc)</span>
          <strong className="text-lg font-bold font-mono text-emerald-700 block mt-1">
            {formatVND(stats.totalFiltered)}
          </strong>
          <span className="text-[11px] text-slate-400">{filteredPayments.length} giao dịch thu</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <CreditCard className="w-3.5 h-3.5 text-blue-600" /> Chuyển khoản
          </span>
          <strong className="text-lg font-bold font-mono text-blue-700 block mt-1">
            {formatVND(stats.totalBank)}
          </strong>
          <span className="text-[11px] text-slate-400">
            {filteredPayments.filter((p) => p.method === 'Chuyển khoản').length} lượt CK
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <Banknote className="w-3.5 h-3.5 text-emerald-600" /> Tiền mặt
          </span>
          <strong className="text-lg font-bold font-mono text-slate-900 block mt-1">
            {formatVND(stats.totalCash)}
          </strong>
          <span className="text-[11px] text-slate-400">
            {filteredPayments.filter((p) => p.method === 'Tiền mặt').length} lượt TM
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-rose-200 bg-rose-50/30 shadow-xs">
          <span className="text-[11px] text-rose-700 font-semibold flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5" /> Nợ phải thu đã giao
          </span>
          <strong className="text-lg font-bold font-mono text-rose-600 block mt-1">
            {formatVND(totalSystemDebt)}
          </strong>
          <span className="text-[11px] text-rose-600/80">
            {unpaidDeliveries.length} phiếu giao đang nợ
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/30 shadow-xs col-span-2 lg:col-span-1">
          <span className="text-[11px] text-indigo-800 font-semibold flex items-center gap-1">
            <Coins className="w-3.5 h-3.5" /> Khách trả trước / Cọc dư
          </span>
          <strong className="text-lg font-bold font-mono text-indigo-700 block mt-1">
            {formatVND(totalOpenAdvances)}
          </strong>
          <span className="text-[11px] text-indigo-600/80">
            {customerAdvances.filter((a) => a.status === 'Còn dư' && a.remainingAmount > 0).length} khoản sẵn sàng cấn trừ
          </span>
        </div>
      </div>

      {/* Quick Customer Selector + Filters */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-xs font-bold text-slate-800">Chọn khách hàng để đối chiếu sổ thu & công nợ:</span>
          <div className="flex items-center gap-2 flex-wrap">
            {customers.length > 8 && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerFilterSearch}
                    onChange={(e) => setCustomerFilterSearch(e.target.value)}
                    placeholder={`Lọc ${customers.length} khách...`}
                    className="pl-7 pr-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-slate-50 focus:bg-white w-44"
                  />
                </div>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-semibold max-w-[220px]"
                >
                  <option value="ALL">Tất cả ({customers.length} khách)</option>
                  {filteredSelectorCustomers.slice(0, 200).map((c) => {
                    const m = customerMetricsMap.get(c.id);
                    return (
                      <option key={c.id} value={c.id}>
                        {c.name} ({m?.txCount || 0} GD{m?.debt ? ` · Nợ ${formatVND(m.debt)}` : ''})
                      </option>
                    );
                  })}
                </select>
              </>
            )}
            {selectedCustomerId !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedCustomerId('ALL')}
                className="text-[11px] text-blue-700 hover:underline font-semibold cursor-pointer"
              >
                Xem tất cả khách hàng
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            onClick={() => setSelectedCustomerId('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              selectedCustomerId === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            Tất cả khách ({payments.length} GD)
          </button>

          {visibleCustomerChips.map((c) => {
            const metrics = customerMetricsMap.get(c.id) || { txCount: 0, debt: 0 };
            const txCount = metrics.txCount;
            const cDebt = metrics.debt;
            const isSelected = selectedCustomerId === c.id;
            const isRetail = c.customerType === 'Khách Lẻ';

            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCustomerId(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                }`}
              >
                {isRetail ? (
                  <User className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-emerald-600'}`} />
                ) : (
                  <Building2 className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-blue-600'}`} />
                )}
                <span>{c.name}</span>
                <span className={`font-mono text-[10px] ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                  ({txCount})
                </span>
                {cDebt > 0 && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-rose-50 text-rose-600 border border-rose-200'
                    }`}
                  >
                    Nợ {formatVND(cDebt)}
                  </span>
                )}
              </button>
            );
          })}

          {filteredSelectorCustomers.length > 12 && (
            <span className="text-[11px] text-slate-500 px-2">
              Hiển thị 12/{filteredSelectorCustomers.length} khách ưu tiên theo công nợ — dùng ô lọc hoặc danh sách thả xuống để chọn nhanh
            </span>
          )}
        </div>

        {/* Selected Customer Reconciliation Snapshot */}
        {selectedCustomer && selectedCustomerSummary && (
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold block">Đối chiếu tổng hợp công nợ khách hàng</span>
                <strong className="text-slate-900 text-sm">
                  {selectedCustomer.name} ({selectedCustomer.customerType || 'Khách Sỉ'}) · {selectedCustomerSummary.orderCount} đơn · {selectedCustomerSummary.deliveryCount} phiếu giao
                </strong>
              </div>
              <div className="flex items-center gap-2">
                {selectedCustomerSummary.overdueSummary.totalOverdueDebt > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-800 font-bold text-[11px] font-mono">
                    Quá hạn: {formatVND(selectedCustomerSummary.overdueSummary.totalOverdueDebt)} ({selectedCustomerSummary.overdueSummary.overdueDeliveryCount} phiếu)
                  </span>
                )}
                {selectedCustomerSummary.remainingDebt > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedCustomerSummary.unpaidDeliveries.length > 0 && onOpenPaymentForDelivery) {
                        onOpenPaymentForDelivery(selectedCustomerSummary.unpaidDeliveries[0]);
                      } else {
                        onOpenPaymentForCustomer(selectedCustomer, selectedCustomerSummary.unpaidOrders);
                      }
                    }}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Banknote className="w-4 h-4" />
                    <span>Thu tiền & Phân bổ FIFO</span>
                  </button>
                )}
              </div>
            </div>

            {Math.abs(selectedCustomerSummary.ledger.discrepancy) > 1 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Phát hiện chênh lệch đối soát: {formatVND(Math.abs(selectedCustomerSummary.ledger.discrepancy))}.</strong>
                  <span className="block mt-0.5 text-[11px]">
                    Theo đơn: {formatVND(selectedCustomerSummary.ledger.remainingReceivableOnOrders)} · theo phiếu giao: {formatVND(selectedCustomerSummary.ledger.remainingReceivableOnDeliveries)}. Vui lòng kiểm tra giao hàng, trả hàng hoặc bút toán điều chỉnh trước khi chốt sổ.
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-blue-200/70">
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">Đã giao gốc</span>
                <strong className="font-mono text-slate-900">{formatVND(selectedCustomerSummary.ledger.totalDeliveredGross)}</strong>
              </div>
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">Hàng trả lại</span>
                <strong className="font-mono text-amber-700">-{formatVND(selectedCustomerSummary.ledger.totalReturned)}</strong>
              </div>
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">Điều chỉnh (+/-)</span>
                <strong className="font-mono text-slate-800">
                  +{formatVND(selectedCustomerSummary.ledger.totalAdjustmentIncrease)} / -{formatVND(selectedCustomerSummary.ledger.totalAdjustmentDecrease)}
                </strong>
              </div>
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">Đã thanh toán</span>
                <strong className="font-mono text-emerald-700">{formatVND(selectedCustomerSummary.ledger.totalCashPaid)}</strong>
              </div>
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-indigo-700 uppercase font-bold block">Trả trước / Cọc dư</span>
                <strong className="font-mono text-indigo-700">{formatVND(selectedCustomerSummary.ledger.totalUnallocatedAdvance)}</strong>
              </div>
              <div className="bg-white/80 rounded-lg p-2 border border-blue-100">
                <span className="text-[10px] text-rose-700 uppercase font-bold block">Còn phải thu</span>
                <strong className={`font-mono ${selectedCustomerSummary.remainingDebt > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {formatVND(selectedCustomerSummary.remainingDebt)}
                </strong>
              </div>
            </div>
          </div>
        )}

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã phiếu GH-, mã đơn #DN..., mã GD, tên khách, người thu..."
              className="w-full pl-8 pr-8 py-1.5 border border-slate-300 rounded-lg bg-slate-50 focus:bg-white text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as any)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
          >
            <option value="ALL">Tất cả nhóm khách (Sỉ & Lẻ)</option>
            <option value="Khách Sỉ">Chỉ Khách Sỉ</option>
            <option value="Khách Lẻ">Chỉ Khách Lẻ</option>
          </select>

          {subTab === 'deliveries' ? (
            <select
              value={deliveryStatusFilter}
              onChange={(e) => setDeliveryStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
            >
              <option value="ALL">Mọi trạng thái phiếu giao</option>
              <option value="UNPAID">Chỉ phiếu còn công nợ</option>
              <option value="PAID">Phiếu đã thu đủ</option>
            </select>
          ) : (
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as any)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
            >
              <option value="ALL">Mọi hình thức thanh toán</option>
              <option value="Chuyển khoản">Chuyển khoản</option>
              <option value="Tiền mặt">Tiền mặt</option>
            </select>
          )}

          <select
            value={ledgerSort}
            onChange={(e) => setLedgerSort(e.target.value as typeof ledgerSort)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
          >
            <option value="newest">Sắp xếp: Mới nhất</option>
            <option value="oldest">Sắp xếp: Cũ nhất</option>
            <option value="amount-desc">Số tiền cao → thấp</option>
          </select>

          <div className="flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-1.5 py-1 border border-slate-300 rounded-lg text-[11px] font-mono"
              title="Từ ngày"
            />
            <span className="text-slate-400">-</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-1.5 py-1 border border-slate-300 rounded-lg text-[11px] font-mono"
              title="Đến ngày"
            />
          </div>
        </div>
      </div>

      {/* Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs">
        <button
          type="button"
          onClick={() => setSubTab('transactions')}
          className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'transactions'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Receipt className="w-3.5 h-3.5 text-emerald-600" />
          <span>1. Nhật Ký Thu Tiền ({filteredPayments.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('deliveries')}
          className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'deliveries'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Truck className="w-3.5 h-3.5 text-blue-600" />
          <span>2. Công Nợ Theo Đợt Giao ({filteredDeliveries.length})</span>
          {unpaidDeliveries.length > 0 && (
            <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-mono text-[10px]">
              {unpaidDeliveries.length} nợ
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('allocations')}
          className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'allocations'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ArrowDownUp className="w-3.5 h-3.5 text-indigo-600" />
          <span>3. Chi Tiết Phân Bổ (ALLOC-{filteredAllocations.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('advances')}
          className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'advances'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Coins className="w-3.5 h-3.5 text-amber-600" />
          <span>4. Trả Trước & Cọc Dư ({filteredAdvances.length})</span>
        </button>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Left 2 Columns: Active Sub-tab Table */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {subTab === 'transactions' && (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Sổ Nhật Ký Thu Tiền Thực Tế ({filteredPayments.length} giao dịch)
                </h4>
                <span className="text-[11px] text-blue-700 font-medium">
                  💡 Bấm vào bất kỳ dòng nào để mở form xem chi tiết đầy đủ
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-3">Ngày giờ & Mã GD</th>
                      <th className="py-3 px-3">Khách hàng</th>
                      <th className="py-3 px-3">Đơn / Đợt giao phân bổ</th>
                      <th className="py-3 px-3 text-right">Thực nhận</th>
                      <th className="py-3 px-3 text-right">Phân bổ / Dư</th>
                      <th className="py-3 px-3 text-center">Hình thức</th>
                      <th className="py-3 px-3">Xác nhận & Ghi chú</th>
                      <th className="py-3 px-3 text-center">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {txSlice.pagedItems.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-slate-400">
                          <p className="font-medium text-slate-500">Chưa có giao dịch thu tiền nào khớp điều kiện lọc.</p>
                        </td>
                      </tr>
                    ) : (
                      txSlice.pagedItems.map((tx) => {
                        const firstOrderId = (tx.orderIds && tx.orderIds[0]) || tx.orderId;
                        const matchedOrder = orders.find((o) => o.id === firstOrderId);
                        return (
                          <tr
                            key={tx.id}
                            onClick={() => setDetailTarget({ kind: 'payment', payment: tx })}
                            className={`hover:bg-blue-50/50 transition-colors cursor-pointer group ${
                              tx.isReversed ? 'opacity-65 bg-slate-50/70' : ''
                            }`}
                          >
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-800 flex items-center gap-1.5">
                                <span>{formatDateTimeVN(tx.paidAt)}</span>
                                {tx.isReversed && (
                                  <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                    ĐÃ HỦY
                                  </span>
                                )}
                                {tx.kind === 'adjustment' && (
                                  <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                    ĐIỀU CHỈNH
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400 group-hover:text-blue-600">
                                {tx.id}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-semibold text-slate-900">{tx.customerName}</div>
                              <span
                                className={`inline-block text-[10px] font-bold px-1.5 py-0.2 rounded mt-0.5 ${
                                  tx.customerType === 'Khách Lẻ'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-blue-50 text-blue-700'
                                }`}
                              >
                                {tx.customerType}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (matchedOrder) onSelectOrder(matchedOrder);
                                }}
                                className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                              >
                                {tx.orderId.startsWith('TRẢ') || tx.orderId.startsWith('HOÀN') ? tx.orderId : `#${tx.orderId}`}
                              </button>
                              {tx.deliveryIds && tx.deliveryIds.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {tx.deliveryIds.map((did) => (
                                    <span
                                      key={did}
                                      className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200"
                                    >
                                      {getDeliveryBadge(did)}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {tx.allocationMode && (
                                <span className="inline-block text-[10px] text-slate-600 mt-0.5">
                                  Cách chia: <strong>{formatAllocationModeLabel(tx.allocationMode)}</strong>
                                </span>
                              )}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-mono font-bold whitespace-nowrap ${
                                tx.amount < 0
                                  ? 'text-rose-600'
                                  : tx.isReversed
                                  ? 'line-through text-slate-400'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {tx.amount >= 0 ? `+${formatVND(tx.amount)}` : formatVND(tx.amount)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono whitespace-nowrap">
                              {tx.allocatedAmount !== undefined ? (
                                <>
                                  <div className="text-[11px] font-semibold text-slate-700">
                                    Cấn nợ: {formatVND(tx.allocatedAmount)}
                                  </div>
                                  {(tx.unallocatedAmount || 0) > 0 && (
                                    <div className="text-[10px] text-indigo-700 font-bold">
                                      Dư/Cọc: {formatVND(tx.unallocatedAmount)}
                                    </div>
                                  )}
                                </>
                              ) : tx.remainingDebtAfter === 0 ? (
                                <span className="text-emerald-600 font-bold inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> Đủ
                                </span>
                              ) : (
                                <span className="text-rose-600">
                                  Nợ sau: {formatVND(tx.remainingDebtAfter || 0)}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  tx.method === 'Tiền mặt'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {tx.method}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-medium text-slate-800">
                                {tx.confirmedBy}{' '}
                                <span className="text-[10px] text-slate-400">({tx.role})</span>
                              </div>
                              {tx.note && (
                                <div className="text-[11px] text-slate-500 mt-0.5 max-w-xs line-clamp-2">{tx.note}</div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailTarget({ kind: 'payment', payment: tx });
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 group-hover:bg-blue-600 text-slate-700 group-hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Xem</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                totalItems={txSlice.totalItems}
                currentPage={txSlice.validPage}
                pageSize={txPageSize}
                onPageChange={setTxPage}
                onPageSizeChange={(size) => {
                  setTxPageSize(size);
                  setTxPage(1);
                }}
                itemLabel="giao dịch"
              />
            </>
          )}

          {subTab === 'deliveries' && (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Công Nợ Theo Từng Lần Giao Hàng ({filteredDeliveries.length} phiếu)
                </h4>
                <span className="text-[11px] text-blue-700 font-medium">
                  💡 Bấm vào dòng phiếu giao để xem từng sản phẩm & lịch sử thu
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-3">Mã Phiếu & Ngày Giao</th>
                      <th className="py-3 px-3">Khách / Đơn Hàng</th>
                      <th className="py-3 px-3">SL & Mặt hàng giao</th>
                      <th className="py-3 px-3 text-right">Giá trị (+VAT)</th>
                      <th className="py-3 px-3 text-right">Đã thu</th>
                      <th className="py-3 px-3 text-right">Còn nợ</th>
                      <th className="py-3 px-3 text-center">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {delSlice.pagedItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400">
                          Chưa có phiếu giao hàng nào khớp bộ lọc.
                        </td>
                      </tr>
                    ) : (
                      delSlice.pagedItems.map((del) => (
                        <tr
                          key={del.id}
                          onClick={() => setDetailTarget({ kind: 'delivery', delivery: del })}
                          className={`hover:bg-blue-50/50 transition-colors cursor-pointer group ${
                            del.isVoided ? 'opacity-60 bg-slate-50/80' : ''
                          }`}
                        >
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-blue-700 group-hover:underline flex items-center gap-1.5">
                              <span>{del.deliveryNumber}</span>
                              {del.isVoided && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold no-underline">
                                  ĐÃ HỦY
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateDDMMYYYY(del.deliveryDate)}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900">{del.customerName}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              Đơn: {del.orderIds.map((id) => `#${id}`).join(', ')}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-mono font-bold text-slate-800">
                              {formatNumber(del.totalQty)} sản phẩm
                            </div>
                            <div className="text-[11px] text-slate-500 max-w-xs truncate">
                              {del.items.map((it) => `${it.deliveredQty} ${it.productName}`).join(', ')}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {formatVND(del.totalAmount)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                            {formatVND(del.paidAmount)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold whitespace-nowrap">
                            {del.isVoided ? (
                              <span className="text-slate-400 line-through">{formatVND(del.remainingDebt)}</span>
                            ) : del.remainingDebt > 0 ? (
                              <span className="text-rose-600">{formatVND(del.remainingDebt)}</span>
                            ) : (
                              <span className="text-emerald-700">Đủ 100%</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailTarget({ kind: 'delivery', delivery: del });
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Xem</span>
                              </button>
                              {!del.isVoided && del.remainingDebt > 0 && onOpenPaymentForDelivery ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenPaymentForDelivery(del);
                                  }}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                >
                                  Thu tiền
                                </button>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    del.isVoided
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {del.isVoided ? 'Đã hủy' : del.paymentStatus}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                totalItems={delSlice.totalItems}
                currentPage={delSlice.validPage}
                pageSize={delPageSize}
                onPageChange={setDelPage}
                onPageSizeChange={(size) => {
                  setDelPageSize(size);
                  setDelPage(1);
                }}
                itemLabel="phiếu giao"
              />
            </>
          )}

          {subTab === 'allocations' && (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Chi Tiết Phân Bổ Tiền Thanh Toán Vào Từng Đợt Giao ({filteredAllocations.length})
                </h4>
                <span className="text-[11px] text-blue-700 font-medium">
                  💡 Bấm vào dòng để xem đối chiếu Nợ trước / Sau & chứng từ gốc
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-3">Thời gian & Mã GD</th>
                      <th className="py-3 px-3">Khách hàng</th>
                      <th className="py-3 px-3">Phiếu giao / Đơn</th>
                      <th className="py-3 px-3 text-right">Nợ trước</th>
                      <th className="py-3 px-3 text-right">Số phân bổ</th>
                      <th className="py-3 px-3 text-right">Nợ còn sau</th>
                      <th className="py-3 px-3 text-center">Kiểu</th>
                      <th className="py-3 px-3 text-center">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {allocSlice.pagedItems.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-slate-400">
                          Chưa có bản ghi phân bổ thanh toán nào.
                        </td>
                      </tr>
                    ) : (
                      allocSlice.pagedItems.map((al) => (
                        <tr
                          key={al.id}
                          onClick={() => setDetailTarget({ kind: 'allocation', allocation: al })}
                          className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                        >
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-800">
                              {formatDateTimeVN(al.allocatedAt)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">{al.paymentId}</div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900">{al.customerName}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-blue-700">{al.deliveryNumber}</div>
                            <div className="text-[11px] font-mono text-slate-500">Đơn: #{al.orderId}</div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                            {formatVND(al.targetDebtBefore)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                            +{formatVND(al.allocatedAmount)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold whitespace-nowrap">
                            {al.targetDebtAfter === 0 ? (
                              <span className="text-emerald-700">0 ₫ (Đủ)</span>
                            ) : (
                              <span className="text-rose-600">{formatVND(al.targetDebtAfter)}</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                al.allocationMode === 'FIFO'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : al.allocationMode === 'ADVANCE_OFFSET'
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {formatAllocationModeLabel(al.allocationMode)}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailTarget({ kind: 'allocation', allocation: al });
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 group-hover:bg-blue-600 text-slate-700 group-hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Xem</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                totalItems={allocSlice.totalItems}
                currentPage={allocSlice.validPage}
                pageSize={allocPageSize}
                onPageChange={setAllocPage}
                onPageSizeChange={(size) => {
                  setAllocPageSize(size);
                  setAllocPage(1);
                }}
                itemLabel="bản ghi phân bổ"
              />
            </>
          )}

          {subTab === 'advances' && (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Sổ Theo Dõi Tiền Trả Trước & Cọc Đơn Chưa Giao ({filteredAdvances.length})
                </h4>
                <span className="text-[11px] text-blue-700 font-medium">
                  💡 Bấm vào dòng để xem lịch sử cấn trừ & nguồn tiền cọc
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-3">Ngày nhận & Mã</th>
                      <th className="py-3 px-3">Khách hàng</th>
                      <th className="py-3 px-3">Nguồn gốc</th>
                      <th className="py-3 px-3 text-right">Tiền ban đầu</th>
                      <th className="py-3 px-3 text-right">Đã cấn trừ</th>
                      <th className="py-3 px-3 text-right">Còn dư</th>
                      <th className="py-3 px-3 text-center">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {advSlice.pagedItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400">
                          Chưa có khoản trả trước / cọc dư nào.
                        </td>
                      </tr>
                    ) : (
                      advSlice.pagedItems.map((adv) => {
                        const custUnpaidDel = unpaidDeliveries.find(
                          (d) =>
                            d.customerCode === adv.customerCode ||
                            d.customerName.trim().toLowerCase() === adv.customerName.trim().toLowerCase()
                        );
                        return (
                          <tr
                            key={adv.id}
                            onClick={() => setDetailTarget({ kind: 'advance', advance: adv })}
                            className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                          >
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-800">
                                {formatDateTimeVN(adv.receivedAt)}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400">{adv.id}</div>
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-900">{adv.customerName}</td>
                            <td className="py-3 px-3">
                              <div className="font-medium text-slate-700">
                                {adv.sourceType === 'order_deposit'
                                  ? `Cọc đơn #${adv.orderId || '—'}`
                                  : 'Thanh toán vượt công nợ'}
                              </div>
                              {adv.note && (
                                <div className="text-[11px] text-slate-400 max-w-xs truncate">{adv.note}</div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {formatVND(adv.originalAmount)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                              {formatVND(adv.usedAmount)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-indigo-700 whitespace-nowrap">
                              {formatVND(adv.remainingAmount)}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDetailTarget({ kind: 'advance', advance: adv });
                                  }}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Xem</span>
                                </button>
                                {adv.status === 'Còn dư' && adv.remainingAmount > 0 && custUnpaidDel && onOpenPaymentForDelivery ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenPaymentForDelivery(custUnpaidDel);
                                    }}
                                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                                  >
                                    Cấn trừ nợ
                                  </button>
                                ) : (
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      adv.status === 'Còn dư'
                                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {adv.status}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                totalItems={advSlice.totalItems}
                currentPage={advSlice.validPage}
                pageSize={advPageSize}
                onPageChange={setAdvPage}
                onPageSizeChange={(size) => {
                  setAdvPageSize(size);
                  setAdvPage(1);
                }}
                itemLabel="khoản trả trước"
              />
            </>
          )}
        </div>

        {/* Right Column: Actionable Unpaid Delivery Slips (FIFO order) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-rose-50/70 flex items-center justify-between">
            <h4 className="text-xs font-bold text-rose-900 uppercase tracking-wider flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-rose-600" />
              Đợt Giao Đang Nợ ({filteredUnpaidDeliveries.length})
            </h4>
            <span className="text-[10px] font-semibold text-rose-700">Cũ nhất trên cùng</span>
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {unpaidQueueSlice.pagedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Không có phiếu giao hàng nào đang còn công nợ.
              </div>
            ) : (
              unpaidQueueSlice.pagedItems.map((del) => (
                <div
                  key={del.id}
                  onClick={() => setDetailTarget({ kind: 'delivery', delivery: del })}
                  className="p-3.5 hover:bg-blue-50/50 transition-colors space-y-2 text-xs cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-blue-700 hover:underline">
                          {del.deliveryNumber}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">{del.customerName}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        Đơn: {del.orderIds.map((id) => `#${id}`).join(', ')} • {formatNumber(del.totalQty)} cái
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded shrink-0 ${
                        del.paymentStatus === 'Thanh toán một phần'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {del.paymentStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-200/70 font-mono">
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans block">Giá trị giao</span>
                      <strong className="text-slate-800">{formatVND(del.totalAmount)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans block">Đã thu</span>
                      <strong className="text-emerald-700">{formatVND(del.paidAmount)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans block">Còn nợ</span>
                      <strong className="text-rose-600">{formatVND(del.remainingDebt)}</strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {(() => {
                      const matchedCust = customers.find(
                        (c) => c.id === del.customerCode || c.name.trim().toLowerCase() === del.customerName.trim().toLowerCase()
                      );
                      const ov = evaluateDeliveryOverdue(del, undefined, matchedCust, orders);
                      return (
                        <span className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                          <span>Giao: {formatDateDDMMYYYY(del.deliveryDate)}</span>
                          {ov.dueDate && <span>· Hạn: {formatDateDDMMYYYY(ov.dueDate)}</span>}
                          {ov.isOverdue && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-bold">
                              Quá {ov.overdueDays} ngày
                            </span>
                          )}
                        </span>
                      );
                    })()}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailTarget({ kind: 'delivery', delivery: del });
                        }}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Chi tiết</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenPaymentForDelivery) {
                            onOpenPaymentForDelivery(del);
                          } else {
                            const targetOrd = orders.find((o) => o.id === del.orderIds[0]);
                            if (targetOrd) onOpenPaymentForOrder(targetOrd);
                          }
                        }}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <span>Thu tiền</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <PaginationBar
            compact
            totalItems={unpaidQueueSlice.totalItems}
            currentPage={unpaidQueueSlice.validPage}
            pageSize={unpaidQueuePageSize}
            onPageChange={setUnpaidQueuePage}
            onPageSizeChange={(size) => {
              setUnpaidQueuePageSize(size);
              setUnpaidQueuePage(1);
            }}
            itemLabel="phiếu nợ"
          />
        </div>
      </div>

      {/* Spacious Detail Modal for Payment / Delivery / Allocation / Advance */}
      <LedgerDetailModal
        target={detailTarget}
        onClose={() => setDetailTarget(null)}
        onSelectTarget={(next) => setDetailTarget(next)}
        payments={payments}
        deliveries={deliveries}
        paymentAllocations={paymentAllocations}
        customerAdvances={customerAdvances}
        orders={orders}
        customers={customers}
        canAdjustPayment={canAdjustPayment}
        onReversePayment={onReversePayment}
        onOpenOrder={onSelectOrder}
        onOpenPaymentForDelivery={onOpenPaymentForDelivery}
      />
    </div>
  );
};

