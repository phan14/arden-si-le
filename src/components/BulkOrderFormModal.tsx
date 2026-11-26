import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Plus,
  Trash2,
  Building2,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  RefreshCw,
  Image as ImageIcon,
  Banknote,
  CreditCard,
  Layers,
} from 'lucide-react';
import { Order, OrderLineItem, Customer, CustomerProduct, PaymentMethod } from '../types/order';
import {
  calculateDeadlineExcludingSundays,
  formatVND,
  formatNumber,
  formatWithCommas,
  recalculateOrder,
} from '../utils/orderCalculations';
import {
  getCustomerProducts,
  extractCustomersFromOrders,
  getSheetDistinctMetadata,
} from '../utils/customerProductUtils';
import { InitialOrderPaymentPayload } from './OrderFormModal';

interface BulkOrderRow {
  id: string;
  productCode?: string;
  productName: string;
  productImage?: string;
  category: string;
  material: string;
  color: string;
  size: string;
  orderQty: number;
  unitPrice: number;
  unitPriceText: string;
  newPrice?: string;
  notes?: string;
}

interface BulkOrderFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveBatch: (
    orders: Order[],
    paymentEntries?: Array<{ orderId: string } & InitialOrderPaymentPayload>
  ) => Promise<void>;
  customers: Customer[];
  existingOrders: Order[];
  initialCustomerName?: string;
  onSyncFromSheet?: (silent?: boolean) => Promise<Order[] | null>;
}

function getLocalDatetimeNow(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export const BulkOrderFormModal: React.FC<BulkOrderFormModalProps> = ({
  isOpen,
  onClose,
  onSaveBatch,
  customers = [],
  existingOrders = [],
  initialCustomerName,
  onSyncFromSheet,
}) => {
  const effectiveCustomers = useMemo(() => {
    return extractCustomersFromOrders(existingOrders, customers);
  }, [existingOrders, customers]);

  const [onlyWholesaleCustomers, setOnlyWholesaleCustomers] = useState(true);

  const visibleCustomers = useMemo(() => {
    if (!onlyWholesaleCustomers) return effectiveCustomers;
    const wholesale = effectiveCustomers.filter((c) => c.customerType !== 'Khách Lẻ');
    return wholesale.length > 0 ? wholesale : effectiveCustomers;
  }, [effectiveCustomers, onlyWholesaleCustomers]);

  const sheetMeta = useMemo(() => {
    return getSheetDistinctMetadata(existingOrders);
  }, [existingOrders]);

  const [selectedCustomerCode, setSelectedCustomerCode] = useState<string>('');
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>('');
  const [orderDate, setOrderDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [durationDays, setDurationDays] = useState<number>(14);
  const [vatRate, setVatRate] = useState<number>(0.08);
  const [vatBatch, setVatBatch] = useState<string>('Đợt 1');
  const [dueDate, setDueDate] = useState<string>('');
  const [isConfirmed, setIsConfirmed] = useState<boolean>(true);

  // Explicit payment mode — NEVER defaults to silent 50% deposit!
  const [paymentMode, setPaymentMode] = useState<'unpaid' | 'partial' | 'full'>('unpaid');
  const [depositPercent, setDepositPercent] = useState<number>(30);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Chuyển khoản');
  const [paidAt, setPaidAt] = useState<string>(getLocalDatetimeNow());
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [isPullingSheet, setIsPullingSheet] = useState<boolean>(false);

  const [combineIntoSingleOrder, setCombineIntoSingleOrder] = useState<boolean>(true);
  const [singleOrderId, setSingleOrderId] = useState<string>('');
  const [rows, setRows] = useState<BulkOrderRow[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const startingNextIdNum = useMemo(() => {
    let maxNum = 0;
    existingOrders.forEach((o) => {
      const num = parseInt(String(o.id || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });
    return maxNum + 1;
  }, [existingOrders]);

  const currentCustomer = useMemo(() => {
    return (
      visibleCustomers.find(
        (c) =>
          c.id === selectedCustomerCode ||
          c.name.trim().toLowerCase() === selectedCustomerName.trim().toLowerCase()
      ) || visibleCustomers[0]
    );
  }, [visibleCustomers, selectedCustomerCode, selectedCustomerName]);

  // Strict per-customer products ONLY
  const customerTemplateProducts = useMemo(() => {
    return getCustomerProducts(currentCustomer, existingOrders);
  }, [currentCustomer, existingOrders]);

  useEffect(() => {
    if (!isOpen) return;

    const defaultCust =
      visibleCustomers.find((c) => c.name === initialCustomerName) || visibleCustomers[0];
    const custCode = defaultCust?.id || '';
    const custName = defaultCust?.name || '';

    setSelectedCustomerCode(custCode);
    setSelectedCustomerName(custName);

    const today = new Date().toISOString().slice(0, 10);
    setOrderDate(today);
    setStartDate(today);
    setDurationDays(14);
    setVatRate(0.08);
    setIsConfirmed(true);
    setPaymentMode('unpaid');
    setDepositPercent(30);
    setPaidAt(getLocalDatetimeNow());
    setPaymentNote('');
    setCombineIntoSingleOrder(true);
    setSingleOrderId(`DN${startingNextIdNum}`);

    const due = new Date(today);
    due.setDate(due.getDate() + (defaultCust?.paymentTermDays || 15));
    setDueDate(due.toISOString().slice(0, 10));

    const templates = getCustomerProducts(defaultCust, existingOrders);
    if (templates.length > 0) {
      setRows(
        templates.slice(0, 2).map((t, idx) => ({
          id: `DN${startingNextIdNum + idx}`,
          productCode: t.productCode,
          productName: t.name,
          productImage: t.imageUrl || t.images?.[0],
          category: t.category,
          material: t.material,
          color: t.defaultColor || 'Đen',
          size: t.defaultSize || 'S, M, L',
          orderQty: 100,
          unitPrice: t.wholesalePrice || t.unitPrice,
          unitPriceText: formatWithCommas(t.wholesalePrice || t.unitPrice),
        }))
      );
    } else {
      setRows([
        {
          id: `DN${startingNextIdNum}`,
          productName: '',
          category: 'Áo',
          material: 'KATE',
          color: 'Đen',
          size: 'S, M, L',
          orderQty: 100,
          unitPrice: 160000,
          unitPriceText: '160,000',
        },
      ]);
    }
    setFormError(null);
  }, [isOpen]);

  const handleSelectCustomer = (customer: Customer) => {
    setSelectedCustomerCode(customer.id);
    setSelectedCustomerName(customer.name);

    const due = new Date(orderDate || new Date().toISOString().slice(0, 10));
    due.setDate(due.getDate() + (customer.paymentTermDays || 15));
    setDueDate(due.toISOString().slice(0, 10));

    const templates = getCustomerProducts(customer, existingOrders);
    if (templates.length > 0) {
      setRows(
        templates.slice(0, 3).map((p, idx) => ({
          id: `DN${startingNextIdNum + idx}`,
          productCode: p.productCode,
          productName: p.name,
          productImage: p.imageUrl || p.images?.[0],
          category: p.category,
          material: p.material,
          color: p.defaultColor || 'Đen',
          size: p.defaultSize || 'S, M, L',
          orderQty: 100,
          unitPrice: p.wholesalePrice || p.unitPrice,
          unitPriceText: formatWithCommas(p.wholesalePrice || p.unitPrice),
        }))
      );
    }
  };

  const handleAddRow = () => {
    const nextNum = startingNextIdNum + rows.length;
    setRows([
      ...rows,
      {
        id: `DN${nextNum}`,
        productName: '',
        category: 'Áo',
        material: 'KATE',
        color: 'Đen',
        size: 'S, M, L',
        orderQty: 100,
        unitPrice: 150000,
        unitPriceText: '150,000',
      },
    ]);
  };

  const handleLoadAllTemplates = () => {
    if (customerTemplateProducts.length === 0) return;
    setRows(
      customerTemplateProducts.map((p, idx) => ({
        id: `DN${startingNextIdNum + idx}`,
        productCode: p.productCode,
        productName: p.name,
        productImage: p.imageUrl || p.images?.[0],
        category: p.category,
        material: p.material,
        color: p.defaultColor || 'Đen',
        size: p.defaultSize || 'S, M, L',
        orderQty: 100,
        unitPrice: p.wholesalePrice || p.unitPrice,
        unitPriceText: formatWithCommas(p.wholesalePrice || p.unitPrice),
      }))
    );
  };

  const handleDeleteRow = (index: number) => {
    if (rows.length <= 1) return;
    const updated = rows.filter((_, i) => i !== index);
    setRows(updated.map((r, i) => ({ ...r, id: `DN${startingNextIdNum + i}` })));
  };

  const handleUpdateRow = (index: number, updates: Partial<BulkOrderRow>) => {
    setRows((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], ...updates };
      return copy;
    });
  };

  const handleApplyTemplateToRow = (index: number, prod: CustomerProduct) => {
    const price = prod.wholesalePrice || prod.unitPrice;
    handleUpdateRow(index, {
      productCode: prod.productCode,
      productName: prod.name,
      productImage: prod.imageUrl || prod.images?.[0],
      category: prod.category,
      material: prod.material,
      unitPrice: price,
      unitPriceText: formatWithCommas(price),
      color: prod.defaultColor || 'Đen',
      size: prod.defaultSize || 'S, M, L',
    });
  };

  const batchSummary = useMemo(() => {
    let totalQty = 0;
    let subtotal = 0;
    rows.forEach((r) => {
      totalQty += Number(r.orderQty) || 0;
      subtotal += (Number(r.orderQty) || 0) * (Number(r.unitPrice) || 0);
    });
    const vatAmount = Math.round(subtotal * vatRate);
    const grandTotalWithVat = subtotal + vatAmount;
    const depositAmount =
      paymentMode === 'unpaid'
        ? 0
        : paymentMode === 'full'
        ? grandTotalWithVat
        : Math.round(grandTotalWithVat * (depositPercent / 100));
    const remainingDebt = Math.max(0, grandTotalWithVat - depositAmount);

    return {
      totalQty,
      subtotal,
      vatAmount,
      grandTotalWithVat,
      depositAmount,
      remainingDebt,
    };
  }, [rows, vatRate, paymentMode, depositPercent]);

  if (!isOpen) return null;

  const handleSubmitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.productName.trim()) {
        setFormError(`Dòng ${i + 1} chưa nhập tên sản phẩm!`);
        return;
      }
      if (!r.orderQty || r.orderQty <= 0) {
        setFormError(`Dòng ${i + 1} (${r.productName}) số lượng phải > 0!`);
        return;
      }
      if (!r.unitPrice || r.unitPrice <= 0) {
        setFormError(`Dòng ${i + 1} (${r.productName}) đơn giá phải > 0!`);
        return;
      }
    }

    setIsSaving(true);
    try {
      const deadline = calculateDeadlineExcludingSundays(startDate, durationDays);
      const parsedDate = new Date(orderDate);
      const year = isNaN(parsedDate.getFullYear()) ? new Date().getFullYear() : parsedDate.getFullYear();
      const month = isNaN(parsedDate.getMonth()) ? new Date().getMonth() + 1 : parsedDate.getMonth() + 1;
      const isoPaidAt = paidAt ? new Date(paidAt).toISOString() : new Date().toISOString();
      const cType = currentCustomer?.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';

      const paymentEntries: Array<{ orderId: string } & InitialOrderPaymentPayload> = [];

      if (combineIntoSingleOrder) {
        const ordId = (singleOrderId || rows[0]?.id || `DN${startingNextIdNum}`).trim();
        const lineItems: OrderLineItem[] = rows.map((r, idx) => ({
          id: `${ordId}-${idx + 1}`,
          productCode: r.productCode,
          productName: r.productName.trim(),
          productImage: r.productImage,
          category: r.category,
          material: r.material || 'KATE',
          color: r.color || 'Đen',
          size: r.size || 'S, M, L',
          orderQty: r.orderQty,
          producedQty: 0,
          deliveredQty: 0,
          unitPrice: r.unitPrice,
          notes: r.notes,
        }));

        const totalPaid = batchSummary.depositAmount;
        if (totalPaid > 0) {
          paymentEntries.push({
            orderId: ordId,
            amount: totalPaid,
            method: paymentMethod,
            paidAt: isoPaidAt,
            note:
              paymentNote.trim() ||
              (paymentMode === 'full'
                ? 'Thanh toán đủ khi tạo đơn nhiều mặt hàng'
                : `Đặt cọc ${depositPercent}% khi tạo đơn nhiều mặt hàng`),
          });
        }

        const summaryProductName =
          rows.length === 1
            ? rows[0].productName.trim()
            : `${rows.length} mặt hàng: ${rows
                .map((r) => `${r.orderQty} ${r.productName.trim()}`)
                .join(' + ')}`;

        const distinctMats = Array.from(new Set(rows.map((r) => r.material || 'KATE'))).join(', ');
        const distinctCats = Array.from(new Set(rows.map((r) => r.category || 'Áo'))).join(', ');
        const distinctColors = Array.from(new Set(rows.map((r) => r.color || 'Nhiều màu'))).join(', ');
        const distinctSizes = Array.from(new Set(rows.map((r) => r.size || 'S-XL'))).join(', ');

        const singleMultiItemOrder = recalculateOrder({
          id: ordId,
          customerCode: selectedCustomerCode,
          customerName: selectedCustomerName,
          customerType: cType,
          orderDate,
          startDate,
          durationDays,
          deadline,
          dueDate: dueDate || undefined,
          isConfirmed,
          productCode: rows[0]?.productCode,
          productName: summaryProductName,
          productImage: rows[0]?.productImage,
          items: lineItems,
          vatBatch,
          material: distinctMats,
          category: distinctCats,
          color: distinctColors,
          size: distinctSizes,
          orderQty: batchSummary.totalQty,
          producedQty: 0,
          deliveredQty: 0,
          unitPrice:
            batchSummary.totalQty > 0
              ? Math.round(batchSummary.subtotal / batchSummary.totalQty)
              : 0,
          vatRate,
          deposit: 0,
          paidAmount: 0,
          paymentMethod: undefined,
          lastPaidAt: undefined,
          notes: rows
            .map((r) => `${r.productName.trim()}: ${r.orderQty}c × ${formatVND(r.unitPrice)}`)
            .join(' | '),
          inputStatus: 'Đang SX',
          autoStatus: 'Đang SX',
          productionStage: totalPaid === 0 ? 'Chưa cọc' : 'Chưa may',
          year,
          month,
          vatInvoiceStatus: 'Chờ xuất gộp',
        }) as Order;

        await onSaveBatch([singleMultiItemOrder], paymentEntries);
        setIsSaving(false);
        onClose();
        return;
      }

      const createdOrders: Order[] = rows.map((r) => {
        const lineEstimated = r.orderQty * r.unitPrice;
        const lineVat = Math.round(lineEstimated * vatRate);
        const lineTotalWithVat = lineEstimated + lineVat;

        let linePaid = 0;
        if (paymentMode === 'full') linePaid = lineTotalWithVat;
        else if (paymentMode === 'partial') linePaid = Math.round(lineTotalWithVat * (depositPercent / 100));

        if (linePaid > 0) {
          paymentEntries.push({
            orderId: r.id.trim(),
            amount: linePaid,
            method: paymentMethod,
            paidAt: isoPaidAt,
            note:
              paymentNote.trim() ||
              (paymentMode === 'full' ? 'Thanh toán đủ khi tạo lô đơn' : `Đặt cọc ${depositPercent}% khi tạo lô đơn`),
          });
        }

        const draft: Partial<Order> = {
          id: r.id.trim(),
          customerCode: selectedCustomerCode,
          customerName: selectedCustomerName,
          customerType: cType,
          orderDate,
          startDate,
          durationDays,
          deadline,
          dueDate: dueDate || undefined,
          isConfirmed,
          productCode: r.productCode,
          productName: r.productName.trim(),
          productImage: r.productImage,
          vatBatch,
          material: r.material || 'KATE',
          category: r.category,
          color: r.color || 'Đen',
          size: r.size || 'S, M, L',
          orderQty: r.orderQty,
          deliveredQty: 0,
          unitPrice: r.unitPrice,
          newPrice: r.newPrice || '',
          vatRate,
          deposit: 0,
          paidAmount: 0,
          paymentMethod: undefined,
          lastPaidAt: undefined,
          notes: r.notes || '',
          inputStatus: 'Đang SX',
          autoStatus: 'Đang SX',
          productionStage: linePaid === 0 ? 'Chưa cọc' : 'Chưa may',
          year,
          month,
          vatInvoiceStatus: 'Chờ xuất gộp',
        };

        return recalculateOrder(draft) as Order;
      });

      await onSaveBatch(createdOrders, paymentEntries);
      setIsSaving(false);
      onClose();
    } catch (err) {
      console.error(err);
      setIsSaving(false);
      setFormError('Không thể lưu danh sách đơn hàng.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl overflow-hidden my-2 sm:my-4 max-h-[96vh] flex flex-col">
        {/* HEADER */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-200">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">Nhập Nhiều Mẫu Hàng Theo Lô (Khách Sỉ)</h3>
                <span className="bg-emerald-500 text-white font-mono text-[10px] font-bold px-2 py-0.5 rounded-md">
                  {rows.length} mẫu
                </span>
              </div>
              <p className="text-xs text-blue-200/80 mt-0.5">
                Danh mục mẫu tách riêng theo khách • Tự động ghi nhận công nợ chính xác nếu chưa thu tiền
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onSyncFromSheet && (
              <button
                type="button"
                onClick={async () => {
                  setIsPullingSheet(true);
                  await onSyncFromSheet(false);
                  setIsPullingSheet(false);
                }}
                disabled={isPullingSheet}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isPullingSheet ? 'animate-spin' : ''}`} />
                <span>{isPullingSheet ? 'Đang lấy...' : 'Đồng bộ GG Sheet'}</span>
              </button>
            )}
            <button type="button" onClick={onClose} className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmitBatch} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1 bg-slate-50/50">
          {/* SECTION 1: CUSTOMER & BATCH CONFIG */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h4 className="font-bold text-slate-800 uppercase text-xs flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                1. Thông Tin Khách Hàng & Tiến Độ
              </h4>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWholesaleCustomers}
                  onChange={(e) => setOnlyWholesaleCustomers(e.target.checked)}
                  className="rounded text-blue-600"
                />
                Chỉ lọc Khách Sỉ
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3">
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Khách hàng *</label>
                <select
                  value={selectedCustomerCode}
                  onChange={(e) => {
                    const cust = visibleCustomers.find((c) => c.id === e.target.value);
                    if (cust) handleSelectCustomer(cust);
                  }}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                >
                  {visibleCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.name} ({getCustomerProducts(c, existingOrders).length} mẫu)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày bắt đầu</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Số ngày HT</label>
                <input type="number" min={1} max={90} value={durationDays} onChange={(e) => setDurationDays(Number(e.target.value) || 14)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Thuế VAT</label>
                <select value={String(vatRate)} onChange={(e) => setVatRate(parseFloat(e.target.value))} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold">
                  <option value="0">0%</option>
                  <option value="0.08">8%</option>
                  <option value="0.1">10%</option>
                  <option value="0.13">13%</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Đợt VAT</label>
                <input type="text" value={vatBatch} onChange={(e) => setVatBatch(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold" />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer bg-blue-50/80 px-3 py-1.5 rounded-xl border border-blue-200">
                  <input type="checkbox" checked={isConfirmed} onChange={(e) => setIsConfirmed(e.target.checked)} className="w-4 h-4 rounded text-blue-600" />
                  <span className="text-xs font-bold text-slate-800">Chốt mẫu sản xuất ngay (✓)</span>
                </label>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-semibold">Hạn thanh toán:</span>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="px-2 py-1 border border-slate-300 rounded-lg text-xs font-mono" />
                </div>
              </div>

              {customerTemplateProducts.length > 0 && (
                <button
                  type="button"
                  onClick={handleLoadAllTemplates}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Điền tất cả {customerTemplateProducts.length} mẫu riêng của khách</span>
                </button>
              )}
            </div>
          </div>

          {/* SECTION 2: MULTI-ROW TABLE */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h4 className="font-bold text-slate-800 uppercase text-xs flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <span>2. Danh Sách Mặt Hàng ({rows.length} dòng)</span>
                </h4>
                <div className="flex items-center bg-white rounded-lg p-0.5 border border-slate-300 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCombineIntoSingleOrder(true)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                      combineIntoSingleOrder
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    1 Đơn Nhiều Mặt Hàng (#{singleOrderId || rows[0]?.id})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCombineIntoSingleOrder(false)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                      !combineIntoSingleOrder
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Tách {rows.length} Đơn Riêng
                  </button>
                </div>
              </div>
              <button type="button" onClick={handleAddRow} className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Thêm Dòng Mẫu</span>
              </button>
            </div>

            <div className="overflow-x-auto max-h-[340px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-700 font-bold text-[11px] uppercase border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 px-2 text-center w-10">STT</th>
                    <th className="py-2.5 px-2 text-center w-20">Mã Đơn</th>
                    <th className="py-2.5 px-3 min-w-[220px]">Tên Sản Phẩm / Mẫu Riêng *</th>
                    <th className="py-2.5 px-2 w-20">Loại</th>
                    <th className="py-2.5 px-2 w-24">Vải</th>
                    <th className="py-2.5 px-2 w-28">Màu / Size</th>
                    <th className="py-2.5 px-2 text-right w-28">SL *</th>
                    <th className="py-2.5 px-2 text-right w-40">Đơn Giá *</th>
                    <th className="py-2.5 px-3 text-right w-32">Thành Tiền</th>
                    <th className="py-2.5 px-2 text-center w-10">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((row, idx) => {
                    const lineEst = (Number(row.orderQty) || 0) * (Number(row.unitPrice) || 0);
                    return (
                      <tr key={idx} className="hover:bg-slate-50/80">
                        <td className="py-2 px-2 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-blue-700 bg-blue-50/40">{row.id}</td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            {row.productImage ? (
                              <img src={row.productImage} alt="" className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0" />
                            ) : (
                              <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                              </div>
                            )}
                            <input
                              type="text"
                              required
                              placeholder="Tên sản phẩm..."
                              value={row.productName}
                              onChange={(e) => handleUpdateRow(idx, { productName: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                            />
                          </div>
                          {customerTemplateProducts.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1 text-[10px]">
                              {customerTemplateProducts.map((p) => (
                                <button
                                  key={p.productCode || p.name}
                                  type="button"
                                  onClick={() => handleApplyTemplateToRow(idx, p)}
                                  className="px-1.5 py-0.5 bg-slate-100 hover:bg-blue-100 hover:text-blue-800 text-slate-600 rounded font-medium cursor-pointer"
                                >
                                  +{p.productCode ? `[${p.productCode}] ` : ''}{p.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <input type="text" list="bulk-cat" value={row.category} onChange={(e) => handleUpdateRow(idx, { category: e.target.value })} className="w-full px-2 py-1 border border-slate-300 rounded-lg text-xs font-semibold" />
                          <datalist id="bulk-cat">{sheetMeta.categories.map((c) => <option key={c} value={c} />)}</datalist>
                        </td>
                        <td className="py-2 px-2">
                          <input type="text" list="bulk-mat" value={row.material} onChange={(e) => handleUpdateRow(idx, { material: e.target.value.toUpperCase() })} className="w-full px-2 py-1 border border-slate-300 rounded-lg text-xs uppercase" />
                          <datalist id="bulk-mat">{sheetMeta.materials.map((m) => <option key={m} value={m} />)}</datalist>
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex gap-1">
                            <input type="text" placeholder="Màu" value={row.color} onChange={(e) => handleUpdateRow(idx, { color: e.target.value })} className="w-1/2 px-1.5 py-1 border border-slate-300 rounded-lg text-[11px]" />
                            <input type="text" placeholder="Size" value={row.size} onChange={(e) => handleUpdateRow(idx, { size: e.target.value })} className="w-1/2 px-1.5 py-1 border border-slate-300 rounded-lg text-[11px]" />
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <input type="number" min={1} required value={row.orderQty || ''} onChange={(e) => handleUpdateRow(idx, { orderQty: parseInt(e.target.value, 10) || 0 })} className="w-28 px-2.5 py-1 border border-slate-300 rounded-lg text-right font-mono font-bold text-xs" />
                        </td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="text"
                            required
                            value={row.unitPriceText}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              handleUpdateRow(idx, { unitPrice: raw ? parseInt(raw, 10) : 0, unitPriceText: formatWithCommas(raw) });
                            }}
                            className="w-40 px-2.5 py-1 border border-slate-300 rounded-lg text-right font-mono font-bold text-emerald-800 text-xs"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">{formatVND(lineEst)}</td>
                        <td className="py-2 px-2 text-center">
                          <button type="button" onClick={() => handleDeleteRow(idx)} disabled={rows.length <= 1} className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION 3: FINANCIAL SUMMARY & EXPLICIT PAYMENT OPTION */}
          <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-2.5 rounded-xl border border-blue-200">
                <span className="text-[10px] text-slate-500 block uppercase">Tổng số lượng</span>
                <span className="text-base font-bold font-mono text-slate-900">{formatNumber(batchSummary.totalQty)} cái</span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200">
                <span className="text-[10px] text-slate-500 block uppercase">Cộng tiền hàng</span>
                <span className="text-base font-bold font-mono text-slate-900">{formatVND(batchSummary.subtotal)}</span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200">
                <span className="text-[10px] text-slate-500 block uppercase">Thuế VAT ({Math.round(vatRate * 100)}%)</span>
                <span className="text-base font-bold font-mono text-slate-700">{formatVND(batchSummary.vatAmount)}</span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200">
                <span className="text-[10px] text-slate-500 block uppercase">Tổng thanh toán (+VAT)</span>
                <span className="text-base font-bold font-mono text-blue-700">{formatVND(batchSummary.grandTotalWithVat)}</span>
              </div>
            </div>

            {/* Explicit Payment Choice */}
            <div className="pt-2 border-t border-blue-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-800">Thanh toán khi tạo lô:</span>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('unpaid')}
                    className={`px-3 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      paymentMode === 'unpaid' ? 'bg-rose-600 text-white' : 'bg-white text-slate-700 border border-slate-300'
                    }`}
                  >
                    Chưa thanh toán (Ghi công nợ)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('partial')}
                    className={`px-3 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      paymentMode === 'partial' ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 border border-slate-300'
                    }`}
                  >
                    Đặt cọc một phần
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('full')}
                    className={`px-3 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      paymentMode === 'full' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border border-slate-300'
                    }`}
                  >
                    Thanh toán đủ 100%
                  </button>
                </div>

                <div className="font-mono text-xs text-slate-700">
                  Đã thu: <strong className="text-emerald-700">{formatVND(batchSummary.depositAmount)}</strong> • Công nợ:{' '}
                  <strong className="text-rose-600 text-sm">{formatVND(batchSummary.remainingDebt)}</strong>
                </div>
              </div>

              {paymentMode !== 'unpaid' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-white p-3 rounded-xl border border-blue-200">
                  {paymentMode === 'partial' && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Tỷ lệ đặt cọc</label>
                      <div className="flex gap-1">
                        {[20, 30, 50, 70].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setDepositPercent(pct)}
                            className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              depositPercent === pct ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">Phương thức</label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Tiền mặt')}
                        className={`flex-1 py-1.5 rounded text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          paymentMethod === 'Tiền mặt' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Banknote className="w-3.5 h-3.5" /> Tiền mặt
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Chuyển khoản')}
                        className={`flex-1 py-1.5 rounded text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          paymentMethod === 'Chuyển khoản' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5" /> CK
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">Ngày giờ nhận tiền</label>
                    <input
                      type="datetime-local"
                      value={paidAt}
                      onChange={(e) => setPaidAt(e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono text-[11px]"
                    />
                  </div>
                  <div className={paymentMode === 'full' ? 'sm:col-span-2' : ''}>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">Ghi chú giao dịch</label>
                    <input
                      type="text"
                      value={paymentNote}
                      onChange={(e) => setPaymentNote(e.target.value)}
                      placeholder="Ghi chú thu tiền..."
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* FOOTER */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-white/95 p-2 -mx-4 -mb-4 px-5 rounded-b-2xl shadow-lg">
            <span className="text-[11px] text-slate-500 font-medium">
              {combineIntoSingleOrder
                ? `Sẽ tạo 1 đơn #${singleOrderId || rows[0]?.id} gồm ${rows.length} mặt hàng (${formatNumber(batchSummary.totalQty)} SP) cho ${selectedCustomerName}`
                : `Sẽ tạo ${rows.length} đơn (${rows.map((r) => r.id).join(', ')}) cho ${selectedCustomerName}`}
            </span>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={onClose} className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 font-semibold text-xs cursor-pointer">
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={isSaving || rows.length === 0}
                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSaving
                    ? 'Đang lưu...'
                    : combineIntoSingleOrder
                    ? `Lưu Đơn #${singleOrderId || rows[0]?.id} (${rows.length} mặt hàng)`
                    : `Lưu ${rows.length} đơn hàng`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
