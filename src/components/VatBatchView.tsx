import React, { useState, useMemo } from 'react';
import {
  Receipt,
  CheckCircle,
  Clock,
  Printer,
  ChevronDown,
  ChevronRight,
  Plus,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Building2,
  FileText,
  History,
  Search,
} from 'lucide-react';
import {
  Customer,
  OperatorSession,
  Order,
  VatInvoice,
} from '../types/order';
import {
  formatVND,
  formatNumber,
  formatDateDDMMYYYY,
  formatDateTimeVN,
} from '../utils/orderCalculations';
import {
  CreateVatInvoiceInput,
  validateVatMergeOrders,
} from '../services/vatInvoiceService';
import { normalizeCustomerCode } from '../utils/customerProductUtils';
import { PaginationBar, paginateItems } from './PaginationBar';

interface VatBatchViewProps {
  orders: Order[];
  customers?: Customer[];
  vatInvoices?: VatInvoice[];
  operator?: OperatorSession;
  canCancelVatInvoice?: boolean;
  onBatchUpdateStatus: (batchName: string, status: Order['vatInvoiceStatus']) => Promise<void>;
  onPrintBatch: (batchName: string, batchOrders: Order[]) => void;
  onCreateVatInvoice?: (input: CreateVatInvoiceInput) => Promise<void>;
  onCancelVatInvoice?: (invoiceId: string, reason: string) => Promise<void>;
}

export const VatBatchView: React.FC<VatBatchViewProps> = ({
  orders,
  customers = [],
  vatInvoices = [],
  operator = { name: 'Quản lý xưởng', role: 'ADMIN' },
  canCancelVatInvoice = true,
  onBatchUpdateStatus,
  onPrintBatch,
  onCreateVatInvoice,
  onCancelVatInvoice,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'merge' | 'invoices' | 'legacy'>('merge');

  // VAT Invoice Merge Builder state
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string>('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => {
    const num = String(vatInvoices.length + 1).padStart(3, '0');
    return `HDVAT-${new Date().getFullYear()}-${num}`;
  });
  const [issuedAt, setIssuedAt] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [vatBatchName, setVatBatchName] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isCreatingInvoice, setIsCreatingInvoice] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  // Cancel invoice dialog
  const [invoiceToCancel, setInvoiceToCancel] = useState<VatInvoice | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');

  // Search & Pagination state (10 / 20 / 50 / 100)
  const [mergeOrderSearch, setMergeOrderSearch] = useState('');
  const [mergePage, setMergePage] = useState(1);
  const [mergePageSize, setMergePageSize] = useState<number>(20);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesPageSize, setInvoicesPageSize] = useState<number>(10);
  const [batchesPage, setBatchesPage] = useState(1);
  const [batchesPageSize, setBatchesPageSize] = useState<number>(10);
  const [batchOrdersPages, setBatchOrdersPages] = useState<Record<string, number>>({});
  const [batchOrdersPageSizes, setBatchOrdersPageSizes] = useState<Record<string, number>>({});

  React.useEffect(() => {
    setMergePage(1);
  }, [selectedCustomerKey, mergeOrderSearch]);

  React.useEffect(() => {
    setInvoicesPage(1);
  }, [invoiceSearch]);

  // Distinct customer options from non-cancelled orders
  const customerOptions = useMemo(() => {
    const map = new Map<string, { key: string; code: string; name: string; eligibleCount: number }>();
    orders.forEach((o) => {
      if (o.inputStatus === 'Đã hủy') return;
      const normCode = normalizeCustomerCode(o.customerCode);
      const key = normCode || (o.customerName || '').trim().toLowerCase();
      if (!key) return;
      const existing = map.get(key);
      const isEligible = o.vatInvoiceStatus !== 'Đã xuất gộp';
      if (existing) {
        if (isEligible) existing.eligibleCount += 1;
      } else {
        map.set(key, {
          key,
          code: o.customerCode || '',
          name: o.customerName || o.customerCode,
          eligibleCount: isEligible ? 1 : 0,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.eligibleCount - a.eligibleCount);
  }, [orders]);

  const effectiveCustomerKey = selectedCustomerKey || customerOptions[0]?.key || '';

  const customerEligibleOrders = useMemo(() => {
    if (!effectiveCustomerKey) return [];
    const q = mergeOrderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (o.inputStatus === 'Đã hủy') return false;
      const normCode = normalizeCustomerCode(o.customerCode);
      const key = normCode || (o.customerName || '').trim().toLowerCase();
      if (key !== effectiveCustomerKey) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        (o.vatBatch || '').toLowerCase().includes(q)
      );
    });
  }, [orders, effectiveCustomerKey, mergeOrderSearch]);

  const mergeOrdersSlice = useMemo(
    () => paginateItems(customerEligibleOrders, mergePage, mergePageSize),
    [customerEligibleOrders, mergePage, mergePageSize]
  );

  const filteredVatInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return vatInvoices;
    return vatInvoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (inv.customerTaxCode || '').toLowerCase().includes(q) ||
        inv.orderIds.some((id) => id.toLowerCase().includes(q))
    );
  }, [vatInvoices, invoiceSearch]);

  const vatInvoicesSlice = useMemo(
    () => paginateItems(filteredVatInvoices, invoicesPage, invoicesPageSize),
    [filteredVatInvoices, invoicesPage, invoicesPageSize]
  );

  const selectedOrdersList = useMemo(
    () => orders.filter((o) => selectedOrderIds.has(o.id)),
    [orders, selectedOrderIds]
  );

  const matchedCustomerProfile = useMemo(() => {
    const sampleOrder = customerEligibleOrders[0] || selectedOrdersList[0];
    if (!sampleOrder) return undefined;
    const normCode = normalizeCustomerCode(sampleOrder.customerCode);
    return customers.find(
      (c) =>
        (normCode && normalizeCustomerCode(c.id) === normCode) ||
        c.name.trim().toLowerCase() === (sampleOrder.customerName || '').trim().toLowerCase()
    );
  }, [customers, customerEligibleOrders, selectedOrdersList]);

  const mergeValidation = useMemo(
    () => validateVatMergeOrders(selectedOrdersList, vatInvoices),
    [selectedOrdersList, vatInvoices]
  );

  // Legacy VAT Batch summaries (kept for 100% compatibility with existing Đợt 1, Đợt 2...)
  const batchSummaries = useMemo(() => {
    const map: { [key: string]: Order[] } = {};
    orders.forEach((o) => {
      const batch = o.vatBatch || 'Chưa phân đợt';
      if (!map[batch]) map[batch] = [];
      map[batch].push(o);
    });

    const entries = Object.entries(map);
    entries.sort((a, b) => {
      const numA = parseInt(a[0].replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b[0].replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    return entries.map(([batchName, batchOrders]) => {
      const activeBatchOrders = batchOrders.filter((o) => o.inputStatus !== 'Đã hủy');
      const orderCount = activeBatchOrders.length;
      const totalDeliveredQty = activeBatchOrders.reduce((sum, o) => sum + (Number(o.deliveredQty) || 0), 0);
      const totalActual = activeBatchOrders.reduce((sum, o) => sum + (Number(o.actualTotal || o.estimatedTotal) || 0), 0);
      const totalVat = activeBatchOrders.reduce((sum, o) => {
        const sub = Number(o.actualTotal || o.estimatedTotal) || 0;
        const vat = o.deliveredQty > 0 ? (Number(o.vatAmount) || 0) : Math.round(sub * (o.vatRate ?? 0.08));
        return sum + vat;
      }, 0);
      const totalWithVat = totalActual + totalVat;
      const exportedCount = activeBatchOrders.filter((o) => o.vatInvoiceStatus === 'Đã xuất gộp').length;
      const isAllExported = orderCount > 0 && exportedCount === orderCount;
      const customerNames = Array.from(new Set(activeBatchOrders.map((o) => o.customerName))).join(', ');
      const rates = Array.from(new Set(activeBatchOrders.map((o) => `${(o.vatRate * 100).toFixed(0)}%`))).join(', ');

      return {
        batchName,
        orders: batchOrders,
        orderCount,
        customerNames,
        rates,
        totalDeliveredQty,
        totalActual,
        totalVat,
        totalWithVat,
        isAllExported,
      };
    });
  }, [orders]);

  const latestBatchFromSummaries = batchSummaries.length > 0 ? batchSummaries[batchSummaries.length - 1].batchName : null;
  const [expandedBatch, setExpandedBatch] = useState<string | null>(latestBatchFromSummaries);
  const [updatingBatch, setUpdatingBatch] = useState<string | null>(null);

  const handleToggleOrderSelect = (orderId: string) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const handleSelectAllUnissuedForCustomer = () => {
    const ids = customerEligibleOrders
      .filter((o) => o.vatInvoiceStatus !== 'Đã xuất gộp')
      .map((o) => o.id);
    setSelectedOrderIds(new Set(ids));
  };

  const handleCreateInvoice = async (status: 'Đã xuất VAT' | 'Nháp') => {
    if (!onCreateVatInvoice) return;
    setBuilderError(null);
    if (!mergeValidation.valid) {
      setBuilderError(mergeValidation.errors[0]);
      return;
    }

    setIsCreatingInvoice(true);
    try {
      await onCreateVatInvoice({
        orders: selectedOrdersList,
        customer: matchedCustomerProfile,
        invoiceNumber,
        issuedAt,
        vatBatchName: vatBatchName.trim() || selectedOrdersList[0]?.vatBatch || 'Gộp VAT',
        notes,
        createdBy: operator.name,
        role: operator.role,
        status,
      });
      setSelectedOrderIds(new Set());
      setNotes('');
      setInvoiceNumber(`HDVAT-${new Date().getFullYear()}-${String(vatInvoices.length + 2).padStart(3, '0')}`);
      setActiveSubTab('invoices');
    } catch (err: any) {
      setBuilderError(err?.message || 'Không thể lập hóa đơn VAT gộp.');
    } finally {
      setIsCreatingInvoice(false);
    }
  };

  const handleToggleBatchStatus = async (batchName: string, currentExported: boolean) => {
    setUpdatingBatch(batchName);
    try {
      const newStatus = currentExported ? 'Chờ xuất gộp' : 'Đã xuất gộp';
      await onBatchUpdateStatus(batchName, newStatus);
    } finally {
      setUpdatingBatch(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header & Tabs */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">Quản Lý Gộp Đơn & Xuất Hóa Đơn VAT</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Kiểm tra điều kiện cùng khách hàng, chống xuất trùng hóa đơn VAT và lưu vết hóa đơn độc lập với thanh toán/công nợ.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => setActiveSubTab('merge')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
              activeSubTab === 'merge' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
            }`}
          >
            + Gộp đơn xuất VAT
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('invoices')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
              activeSubTab === 'invoices' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
            }`}
          >
            Hóa đơn VAT đã lập ({vatInvoices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('legacy')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
              activeSubTab === 'legacy' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
            }`}
          >
            Đợt VAT ({batchSummaries.length})
          </button>
        </div>
      </div>

      {/* TAB 1: Validated VAT Batch Merge Builder */}
      {activeSubTab === 'merge' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 cols: Customer & Eligible Orders selection */}
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                <select
                  value={effectiveCustomerKey}
                  onChange={(e) => {
                    setSelectedCustomerKey(e.target.value);
                    setSelectedOrderIds(new Set());
                    setBuilderError(null);
                  }}
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                >
                  {customerOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.name} ({opt.code}) — {opt.eligibleCount} đơn chờ xuất VAT
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleSelectAllUnissuedForCustomer}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg font-bold cursor-pointer"
                >
                  Chọn tất cả đơn chưa xuất VAT
                </button>
                {selectedOrderIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedOrderIds(new Set())}
                    className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 rounded-lg font-semibold cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={mergeOrderSearch}
                  onChange={(e) => setMergeOrderSearch(e.target.value)}
                  placeholder="Tìm mã đơn, tên sản phẩm, đợt VAT..."
                  className="w-full pl-8 pr-3 py-1 border border-slate-300 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Tổng {customerEligibleOrders.length} đơn
              </span>
            </div>

            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-bold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">Chọn</th>
                    <th className="py-2.5 px-3">Mã đơn</th>
                    <th className="py-2.5 px-3">Sản phẩm</th>
                    <th className="py-2.5 px-3 text-right">SL</th>
                    <th className="py-2.5 px-3 text-right">Trước thuế</th>
                    <th className="py-2.5 px-3 text-right">VAT</th>
                    <th className="py-2.5 px-3 text-right">Tổng (+VAT)</th>
                    <th className="py-2.5 px-3 text-center">Trạng thái VAT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {mergeOrdersSlice.pagedItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400 italic">
                        Không có đơn hàng nào cho khách hàng này.
                      </td>
                    </tr>
                  ) : (
                    mergeOrdersSlice.pagedItems.map((o) => {
                      const alreadyIssued = o.vatInvoiceStatus === 'Đã xuất gộp';
                      const checked = selectedOrderIds.has(o.id);
                      const sub = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
                      const vat = o.vatAmount > 0 ? o.vatAmount : Math.round(sub * (o.vatRate ?? 0.08));
                      return (
                        <tr
                          key={o.id}
                          onClick={() => handleToggleOrderSelect(o.id)}
                          className={`cursor-pointer transition-colors ${
                            checked
                              ? 'bg-blue-50/70'
                              : alreadyIssued
                              ? 'bg-slate-50/60 opacity-60'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleOrderSelect(o.id)}
                              className="w-4 h-4 rounded text-blue-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-blue-700">{o.id}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{o.productName}</div>
                            <div className="text-[10px] text-slate-500">
                              {formatDateDDMMYYYY(o.orderDate)} • {o.vatBatch}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {formatNumber(o.deliveredQty > 0 ? o.deliveredQty : o.orderQty)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">{formatVND(sub)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">{formatVND(vat)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {formatVND(sub + vat)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {alreadyIssued ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                Đã xuất {o.vatInvoiceNumber ? `(${o.vatInvoiceNumber})` : ''}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                {o.vatInvoiceStatus}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              compact
              totalItems={mergeOrdersSlice.totalItems}
              currentPage={mergeOrdersSlice.validPage}
              pageSize={mergePageSize}
              onPageChange={setMergePage}
              onPageSizeChange={(size) => {
                setMergePageSize(size);
                setMergePage(1);
              }}
              itemLabel="đơn hàng"
            />
          </div>

          {/* Right Col: VAT Invoice Summary & Issuance Form */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4 text-xs h-fit">
            <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>Thông Tin Hóa Đơn VAT Gộp</span>
            </h4>

            {/* Validation Status Box */}
            {selectedOrdersList.length > 0 && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  mergeValidation.valid
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {mergeValidation.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div>
                  {mergeValidation.valid ? (
                    <span>
                      Hợp lệ gộp <strong>{selectedOrdersList.length}</strong> đơn cho{' '}
                      <strong>{mergeValidation.customerName}</strong>.
                    </span>
                  ) : (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {mergeValidation.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Số hóa đơn VAT *</label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-blue-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ngày xuất HĐ *</label>
                  <input
                    type="date"
                    value={issuedAt}
                    onChange={(e) => setIssuedAt(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tên đợt xuất VAT (tùy chọn)</label>
                <input
                  type="text"
                  value={vatBatchName}
                  onChange={(e) => setVatBatchName(e.target.value)}
                  placeholder={selectedOrdersList[0]?.vatBatch || 'VD: Đợt tháng 04/2026'}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>

              {matchedCustomerProfile && (
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-[11px] space-y-0.5">
                  <div className="font-bold text-slate-800">
                    {matchedCustomerProfile.companyName || matchedCustomerProfile.name}
                  </div>
                  <div className="text-slate-600">
                    MST: <span className="font-mono font-semibold">{matchedCustomerProfile.taxCode || 'Chưa cập nhật MST'}</span>
                  </div>
                  <div className="text-slate-500 truncate">{matchedCustomerProfile.address || 'Chưa có địa chỉ'}</div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ghi chú hóa đơn</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú kê khai thuế / nội dung..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="p-3.5 bg-blue-50/70 rounded-xl border border-blue-200 space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Tiền trước thuế ({selectedOrdersList.length} đơn):</span>
                <strong>{formatVND(mergeValidation.subtotal)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Thuế VAT ({(mergeValidation.effectiveVatRate * 100).toFixed(0)}%):</span>
                <strong>{formatVND(mergeValidation.vatAmount)}</strong>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-blue-200 text-sm text-blue-800">
                <span className="font-sans font-bold">Tổng hóa đơn VAT:</span>
                <strong>{formatVND(mergeValidation.totalWithVat)}</strong>
              </div>
            </div>

            {builderError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-[11px]">
                {builderError}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={isCreatingInvoice || !mergeValidation.valid || !onCreateVatInvoice}
                onClick={() => handleCreateInvoice('Đã xuất VAT')}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isCreatingInvoice ? 'Đang xuất hóa đơn...' : 'Phát Hành Hóa Đơn VAT Gộp'}</span>
              </button>
              <button
                type="button"
                disabled={isCreatingInvoice || !mergeValidation.valid || !onCreateVatInvoice}
                onClick={() => handleCreateInvoice('Nháp')}
                className="w-full py-2 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-xl font-semibold cursor-pointer"
              >
                Lưu bản nháp VAT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Issued VAT Invoices List */}
      {activeSubTab === 'invoices' && (
        <div className="space-y-4">
          {vatInvoices.length > 0 && (
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder="Tìm số HĐ VAT, tên khách hàng, MST, mã đơn..."
                  className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <span className="text-xs text-slate-500">
                Tổng cộng: <strong className="font-mono text-slate-900">{filteredVatInvoices.length}</strong> hóa đơn
              </span>
            </div>
          )}

          {vatInvoicesSlice.pagedItems.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-xs">
              Chưa có hóa đơn VAT gộp nào được phát hành từ công cụ gộp đơn.
            </div>
          ) : (
            vatInvoicesSlice.pagedItems.map((inv) => {
              const linkedOrders = orders.filter((o) => inv.orderIds.includes(o.id));
              return (
                <div key={inv.id} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="p-4 sm:p-5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-sm text-blue-700">{inv.invoiceNumber}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            inv.status === 'Đã xuất VAT'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : inv.status === 'Đã hủy'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                        <span className="text-xs font-bold text-slate-900">{inv.customerName}</span>
                        {inv.customerTaxCode && (
                          <span className="text-[11px] font-mono text-slate-500">MST: {inv.customerTaxCode}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Ngày xuất: <span className="font-mono">{formatDateDDMMYYYY(inv.issuedAt)}</span> • Người lập:{' '}
                        <strong>{inv.createdBy}</strong> • Gộp {inv.orderIds.length} đơn:{' '}
                        <span className="font-mono font-semibold text-blue-700">{inv.orderIds.join(', ')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-5 text-xs font-mono">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block font-sans">Trước thuế</span>
                        <strong>{formatVND(inv.subtotal)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block font-sans">Thuế VAT</span>
                        <strong>{formatVND(inv.vatAmount)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block font-sans">Tổng (+VAT)</span>
                        <strong className="text-blue-700 text-sm">{formatVND(inv.totalWithVat)}</strong>
                      </div>

                      <div className="flex items-center gap-2 font-sans">
                        {linkedOrders.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onPrintBatch(inv.invoiceNumber, linkedOrders)}
                            className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>In bảng kê</span>
                          </button>
                        )}
                        {inv.status !== 'Đã hủy' && canCancelVatInvoice && onCancelVatInvoice && (
                          <button
                            type="button"
                            onClick={() => {
                              setInvoiceToCancel(inv);
                              setCancelReason('');
                            }}
                            className="px-3 py-1.5 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Hủy HĐ</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {inv.history && inv.history.length > 0 && (
                    <div className="px-5 py-2.5 bg-white text-[11px] text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="font-semibold text-slate-700 flex items-center gap-1">
                        <History className="w-3 h-3" /> Lịch sử:
                      </span>
                      {inv.history.map((h, i) => (
                        <span key={i}>
                          [{formatDateTimeVN(h.at)}] <strong>{h.action}</strong> ({h.by})
                          {h.note ? ` — ${h.note}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {vatInvoicesSlice.totalItems > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <PaginationBar
                totalItems={vatInvoicesSlice.totalItems}
                currentPage={vatInvoicesSlice.validPage}
                pageSize={invoicesPageSize}
                onPageChange={setInvoicesPage}
                onPageSizeChange={(size) => {
                  setInvoicesPageSize(size);
                  setInvoicesPage(1);
                }}
                itemLabel="hóa đơn VAT"
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Legacy Batch Summaries (kept for existing vatBatch grouping) */}
      {activeSubTab === 'legacy' && (() => {
        const batchesSlice = paginateItems(batchSummaries, batchesPage, batchesPageSize);
        return (
        <div className="space-y-4">
          {batchesSlice.pagedItems.map((b) => {
            const isExpanded = expandedBatch === b.batchName;
            const isUpdating = updatingBatch === b.batchName;
            const batchOrdSize = batchOrdersPageSizes[b.batchName] || 10;
            const batchOrdSlice = paginateItems(b.orders, batchOrdersPages[b.batchName] || 1, batchOrdSize);

            return (
              <div
                key={b.batchName}
                className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden transition-all"
              >
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 bg-slate-50/50 hover:bg-slate-50 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setExpandedBatch(isExpanded ? null : b.batchName)}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                    >
                      {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>

                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">{b.batchName}</h4>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-600 font-medium">{b.customerNames}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">{b.orderCount} đơn hàng</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Thuế suất áp dụng: <strong className="font-mono text-slate-600">{b.rates}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 text-xs font-mono tabular-nums">
                    <div className="text-right hidden sm:block">
                      <span className="text-[11px] text-slate-400 block font-sans">Tổng SL giao:</span>
                      <span className="font-semibold text-slate-800">{formatNumber(b.totalDeliveredQty)} cái</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-slate-400 block font-sans">Tiền trước thuế:</span>
                      <span className="font-semibold text-slate-800">{formatVND(b.totalActual)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-slate-400 block font-sans">Thuế VAT:</span>
                      <span className="font-semibold text-slate-600">{formatVND(b.totalVat)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-slate-400 block font-sans">Tổng (+Thuế):</span>
                      <span className="font-bold text-blue-700 text-sm">{formatVND(b.totalWithVat)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onPrintBatch(b.batchName, b.orders)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-500" />
                      <span>In bảng kê</span>
                    </button>

                    <button
                      disabled={isUpdating}
                      onClick={() => handleToggleBatchStatus(b.batchName, b.isAllExported)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors shadow-xs ${
                        b.isAllExported
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {b.isAllExported ? (
                        <>
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Đã xuất gộp HĐ</span>
                        </>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5" />
                          <span>Chốt xuất gộp</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="bg-white">
                    <div className="p-4 overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase font-semibold border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3">Mã đơn</th>
                            <th className="py-2 px-3">Khách hàng</th>
                            <th className="py-2 px-3">Tên sản phẩm</th>
                            <th className="py-2 px-3 text-right">SL đặt</th>
                            <th className="py-2 px-3 text-right">SL giao</th>
                            <th className="py-2 px-3 text-right">Thành tiền</th>
                            <th className="py-2 px-3 text-right">Thuế VAT</th>
                            <th className="py-2 px-3 text-right">Tổng (+Thuế)</th>
                            <th className="py-2 px-3 text-center">Trạng thái HĐ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {batchOrdSlice.pagedItems.map((order) => (
                            <tr key={order.id} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 font-mono font-medium text-blue-600">{order.id}</td>
                              <td className="py-2 px-3 text-slate-700">{order.customerName}</td>
                              <td className="py-2 px-3 font-medium text-slate-900">{order.productName}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNumber(order.orderQty)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {formatNumber(order.deliveredQty)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {formatVND(order.actualTotal || order.estimatedTotal)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                {formatVND(
                                  order.deliveredQty > 0
                                    ? order.vatAmount
                                    : Math.round((order.actualTotal || order.estimatedTotal) * (order.vatRate ?? 0.08))
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-700">
                                {formatVND(order.deliveredQty > 0 ? order.totalWithVat : (order.estimatedTotalWithVat ?? order.totalWithVat))}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span
                                  className={`text-[11px] font-medium ${
                                    order.vatInvoiceStatus === 'Đã xuất gộp'
                                      ? 'text-emerald-700'
                                      : order.vatInvoiceStatus === 'Chờ xuất gộp'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {order.vatInvoiceStatus}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {batchOrdSlice.totalItems > 10 && (
                      <PaginationBar
                        compact
                        totalItems={batchOrdSlice.totalItems}
                        currentPage={batchOrdSlice.validPage}
                        pageSize={batchOrdSize}
                        onPageChange={(page) =>
                          setBatchOrdersPages((p) => ({ ...p, [b.batchName]: page }))
                        }
                        onPageSizeChange={(size) => {
                          setBatchOrdersPageSizes((s) => ({ ...s, [b.batchName]: size }));
                          setBatchOrdersPages((p) => ({ ...p, [b.batchName]: 1 }));
                        }}
                        itemLabel="đơn hàng"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {batchesSlice.totalItems > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <PaginationBar
                totalItems={batchesSlice.totalItems}
                currentPage={batchesSlice.validPage}
                pageSize={batchesPageSize}
                onPageChange={setBatchesPage}
                onPageSizeChange={(size) => {
                  setBatchesPageSize(size);
                  setBatchesPage(1);
                }}
                itemLabel="đợt VAT"
              />
            </div>
          )}
        </div>
        );
      })()}

      {/* Cancel VAT Invoice Modal */}
      {invoiceToCancel && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl border border-slate-200 space-y-3 text-xs">
            <h4 className="font-bold text-slate-900 text-sm">
              Hủy Hóa Đơn VAT {invoiceToCancel.invoiceNumber}
            </h4>
            <p className="text-slate-600 leading-relaxed">
              Thao tác này sẽ chuyển hóa đơn sang trạng thái <strong>Đã hủy</strong> và mở khóa{' '}
              <strong>{invoiceToCancel.orderIds.length}</strong> đơn hàng liên kết về lại trạng thái chờ xuất VAT. Dữ liệu thanh toán/công nợ không bị thay đổi.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lý do hủy hóa đơn</label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="VD: Sai thông tin mã số thuế, cần xuất lại..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setInvoiceToCancel(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = invoiceToCancel;
                  setInvoiceToCancel(null);
                  await onCancelVatInvoice?.(target.id, cancelReason);
                }}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg cursor-pointer"
              >
                Xác nhận hủy HĐ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
