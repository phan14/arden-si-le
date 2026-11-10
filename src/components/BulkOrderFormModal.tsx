import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Plus,
  Trash2,
  Package,
  Building2,
  Calendar,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Check,
  Layers,
  HelpCircle,
  Shirt,
  RefreshCw,
} from 'lucide-react';
import { Order, Customer, CustomerProduct } from '../types/order';
import {
  calculateDeadlineExcludingSundays,
  formatVND,
  formatNumber,
  formatWithCommas,
  parseNumberWithCommas,
  recalculateOrder,
} from '../utils/orderCalculations';
import {
  getCustomerProducts,
  getAllFactoryProducts,
  extractCustomersFromOrders,
  getSheetDistinctMetadata,
} from '../utils/customerProductUtils';

interface BulkOrderRow {
  id: string;
  productName: string;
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
  onSaveBatch: (orders: Order[]) => Promise<void>;
  customers: Customer[];
  existingOrders: Order[];
  initialCustomerName?: string;
  onSyncFromSheet?: (silent?: boolean) => Promise<Order[] | null>;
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
  // Effective customer list merged with Google Sheet orders
  const effectiveCustomers = useMemo(() => {
    return extractCustomersFromOrders(existingOrders, customers);
  }, [existingOrders, customers]);

  const allSheetProducts = useMemo(() => {
    return getAllFactoryProducts(existingOrders);
  }, [existingOrders]);

  const sheetMeta = useMemo(() => {
    return getSheetDistinctMetadata(existingOrders);
  }, [existingOrders]);

  // Shared Order Settings across all rows
  const [selectedCustomerCode, setSelectedCustomerCode] = useState<string>(() => effectiveCustomers[0]?.id || '');
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>(() => effectiveCustomers[0]?.name || '');
  const [orderDate, setOrderDate] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [startDate, setStartDate] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [durationDays, setDurationDays] = useState<number>(14);
  const [vatBatch, setVatBatch] = useState<string>('Đợt 1');
  const [isConfirmed, setIsConfirmed] = useState<boolean>(true);
  const [depositPercent, setDepositPercent] = useState<number>(50); // 50% deposit default
  const [customTotalDepositText, setCustomTotalDepositText] = useState<string>('');
  const [useCustomDeposit, setUseCustomDeposit] = useState<boolean>(false);
  const [isPullingSheet, setIsPullingSheet] = useState<boolean>(false);

  // Rows state
  const [rows, setRows] = useState<BulkOrderRow[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Compute next available numeric ID starting point
  const startingNextIdNum = useMemo(() => {
    let maxNum = 0;
    existingOrders.forEach((o) => {
      const num = parseInt(String(o.id || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });
    return maxNum + 1;
  }, [existingOrders]);

  // Find currently selected customer
  const currentCustomer = useMemo(() => {
    return (
      effectiveCustomers.find(
        (c) =>
          c.id === selectedCustomerCode ||
          c.name.trim().toLowerCase() === selectedCustomerName.trim().toLowerCase()
      ) || effectiveCustomers[0]
    );
  }, [effectiveCustomers, selectedCustomerCode, selectedCustomerName]);

  // Saved template products for current customer (fallback to all sheet products if empty)
  const customerTemplateProducts = useMemo(() => {
    const custProds = getCustomerProducts(currentCustomer, existingOrders);
    return custProds.length > 0 ? custProds : allSheetProducts;
  }, [currentCustomer, existingOrders, allSheetProducts]);

  // Initialize or reset form when modal opens
  useEffect(() => {
    if (!isOpen) return;

    const defaultCust =
      effectiveCustomers.find((c) => c.name === initialCustomerName) || effectiveCustomers[0];
    const custCode = defaultCust?.id || effectiveCustomers[0]?.id || '';
    const custName = defaultCust?.name || effectiveCustomers[0]?.name || '';

    setSelectedCustomerCode(custCode);
    setSelectedCustomerName(custName);

    const today = new Date().toISOString().slice(0, 10);
    setOrderDate(today);
    setStartDate(today);
    setDurationDays(14);
    setIsConfirmed(true);

    // Initialize 2 default rows from Google Sheet products
    const custTemplates = getCustomerProducts(defaultCust, existingOrders);
    const templates = custTemplates.length > 0 ? custTemplates : allSheetProducts;
    const row1: BulkOrderRow = {
      id: `DN${startingNextIdNum}`,
      productName: templates[0]?.name || 'Áo sơ mi KATE',
      category: templates[0]?.category || 'Áo',
      material: templates[0]?.material || 'KATE',
      color: templates[0]?.defaultColor || 'Đen',
      size: templates[0]?.defaultSize || '1,2',
      orderQty: 100,
      unitPrice: templates[0]?.unitPrice || 160000,
      unitPriceText: formatWithCommas(templates[0]?.unitPrice || 160000),
    };

    const row2: BulkOrderRow = {
      id: `DN${startingNextIdNum + 1}`,
      productName: templates[1]?.name || 'Quần tây JEAN',
      category: templates[1]?.category || 'Quần',
      material: templates[1]?.material || 'JEAN',
      color: templates[1]?.defaultColor || 'Xanh đên',
      size: templates[1]?.defaultSize || '2,3',
      orderQty: 80,
      unitPrice: templates[1]?.unitPrice || 190000,
      unitPriceText: formatWithCommas(templates[1]?.unitPrice || 190000),
    };

    setRows([row1, row2]);
    setFormError(null);
  }, [isOpen]);

  // Handle changing customer
  const handleSelectCustomer = (customer: Customer) => {
    setSelectedCustomerCode(customer.id);
    setSelectedCustomerName(customer.name);

    const templates = getCustomerProducts(customer, existingOrders);
    if (templates.length > 0) {
      // Re-populate initial rows using customer's saved products
      const newRows: BulkOrderRow[] = templates.slice(0, 3).map((p, idx) => ({
        id: `DN${startingNextIdNum + idx}`,
        productName: p.name,
        category: p.category,
        material: p.material,
        color: p.defaultColor || 'Đen',
        size: p.defaultSize || '1,2',
        orderQty: 100,
        unitPrice: p.unitPrice,
        unitPriceText: formatWithCommas(p.unitPrice),
      }));
      setRows(newRows);
    }
  };

  // Add empty row
  const handleAddRow = () => {
    const nextNum = startingNextIdNum + rows.length;
    const newRow: BulkOrderRow = {
      id: `DN${nextNum}`,
      productName: '',
      category: 'Áo',
      material: 'KATE',
      color: 'Đen',
      size: '1,2',
      orderQty: 100,
      unitPrice: 150000,
      unitPriceText: '150,000',
    };
    setRows([...rows, newRow]);
  };

  // Quick fill all saved template products for this customer
  const handleLoadAllTemplates = () => {
    if (customerTemplateProducts.length === 0) return;
    const batchRows: BulkOrderRow[] = customerTemplateProducts.map((p, idx) => ({
      id: `DN${startingNextIdNum + idx}`,
      productName: p.name,
      category: p.category,
      material: p.material,
      color: p.defaultColor || 'Đen',
      size: p.defaultSize || '1,2',
      orderQty: 100,
      unitPrice: p.unitPrice,
      unitPriceText: formatWithCommas(p.unitPrice),
    }));
    setRows(batchRows);
  };

  // Delete a row
  const handleDeleteRow = (index: number) => {
    if (rows.length <= 1) return;
    const updated = rows.filter((_, i) => i !== index);
    // Re-index order IDs sequentially
    const reindexed = updated.map((r, i) => ({
      ...r,
      id: `DN${startingNextIdNum + i}`,
    }));
    setRows(reindexed);
  };

  // Update specific row field
  const handleUpdateRow = (index: number, updates: Partial<BulkOrderRow>) => {
    setRows((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], ...updates };
      return copy;
    });
  };

  // Apply template product to a specific row
  const handleApplyTemplateToRow = (index: number, prod: CustomerProduct) => {
    handleUpdateRow(index, {
      productName: prod.name,
      category: prod.category,
      material: prod.material,
      unitPrice: prod.unitPrice,
      unitPriceText: formatWithCommas(prod.unitPrice),
      color: prod.defaultColor || 'Đen',
      size: prod.defaultSize || '1,2',
    });
  };

  // Calculations for entire batch
  const batchSummary = useMemo(() => {
    let totalQty = 0;
    let subtotal = 0;

    rows.forEach((r) => {
      const q = Number(r.orderQty) || 0;
      const p = Number(r.unitPrice) || 0;
      totalQty += q;
      subtotal += q * p;
    });

    const vatAmount = Math.round(subtotal * 0.08);
    const grandTotalWithVat = subtotal + vatAmount;

    let depositAmount = 0;
    if (useCustomDeposit && customTotalDepositText) {
      depositAmount = parseNumberWithCommas(customTotalDepositText);
    } else {
      depositAmount = Math.round(subtotal * (depositPercent / 100));
    }

    const remainingDebt = Math.max(0, grandTotalWithVat - depositAmount);

    return {
      totalQty,
      subtotal,
      vatAmount,
      grandTotalWithVat,
      depositAmount,
      remainingDebt,
    };
  }, [rows, depositPercent, useCustomDeposit, customTotalDepositText]);

  if (!isOpen) return null;

  // Handle Save All Orders
  const handleSubmitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // Validate rows
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.productName.trim()) {
        setFormError(`Dòng thứ ${i + 1} chưa nhập tên sản phẩm!`);
        return;
      }
      if (!r.orderQty || r.orderQty <= 0) {
        setFormError(`Dòng thứ ${i + 1} (${r.productName}) có số lượng phải lớn hơn 0!`);
        return;
      }
      if (!r.unitPrice || r.unitPrice <= 0) {
        setFormError(`Dòng thứ ${i + 1} (${r.productName}) chưa nhập đơn giá hợp lệ!`);
        return;
      }
    }

    setIsSaving(true);

    try {
      const deadline = calculateDeadlineExcludingSundays(startDate, durationDays);
      const parsedDate = new Date(orderDate);
      const year = isNaN(parsedDate.getFullYear()) ? 2026 : parsedDate.getFullYear();
      const month = isNaN(parsedDate.getMonth()) ? 10 : parsedDate.getMonth() + 1;

      // Allocate deposit per row proportionally
      const totalSubtotal = batchSummary.subtotal || 1;

      const createdOrders: Order[] = rows.map((r, idx) => {
        const lineEstimated = r.orderQty * r.unitPrice;
        const lineRatio = lineEstimated / totalSubtotal;
        const lineDeposit = Math.round(batchSummary.depositAmount * lineRatio);

        const draft: Partial<Order> = {
          id: r.id.trim(),
          customerCode: selectedCustomerCode,
          customerName: selectedCustomerName,
          orderDate,
          startDate,
          durationDays,
          deadline,
          isConfirmed,
          productName: r.productName.trim(),
          vatBatch,
          material: r.material || 'KATE',
          category: r.category,
          color: r.color || 'Đen',
          size: r.size || '1,2',
          orderQty: r.orderQty,
          deliveredQty: 0,
          unitPrice: r.unitPrice,
          newPrice: r.newPrice || '',
          estimatedTotal: lineEstimated,
          actualTotal: 0,
          vatRate: 0.08,
          vatAmount: Math.round(lineEstimated * 0.08),
          totalWithVat: Math.round(lineEstimated * 1.08),
          deposit: lineDeposit,
          remainingDebt: Math.max(0, Math.round(lineEstimated * 1.08) - lineDeposit),
          notes: r.notes || '',
          inputStatus: 'Đang SX',
          autoStatus: 'Đang SX',
          year,
          month,
          vatInvoiceStatus: 'Chờ xuất gộp',
        };

        return recalculateOrder(draft) as Order;
      });

      await onSaveBatch(createdOrders);
      setIsSaving(false);
      onClose();
    } catch (err) {
      console.error(err);
      setIsSaving(false);
      setFormError('Không thể lưu danh sách đơn hàng. Vui lòng thử lại.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200/90 w-full max-w-6xl overflow-hidden my-2 sm:my-4 max-h-[96vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
        
        {/* MODAL HEADER */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-900 text-white flex items-center justify-between shrink-0 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/30 backdrop-blur-md border border-blue-400/30 flex items-center justify-center text-blue-200 shadow-inner">
              <FileSpreadsheet className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  Nhập Bảng Đơn Hàng Hàng Loạt Cho Khách Sỉ
                </h3>
                <span className="bg-emerald-500 text-white font-mono text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                  Gộp {rows.length} mẫu hàng
                </span>
              </div>
              <p className="text-xs text-blue-200/80 mt-0.5">
                Thêm 1 lúc nhiều mẫu sản phẩm cho cùng một khách sỉ trong 1 màn hình duy nhất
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
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isPullingSheet ? 'animate-spin' : ''}`} />
                <span>{isPullingSheet ? 'Đang lấy từ Sheet...' : 'Lấy dữ liệu từ GG Sheet'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* MODAL BODY FORM */}
        <form onSubmit={handleSubmitBatch} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1 bg-slate-50/50">
          
          {/* ======================================================== */}
          {/* TOP SECTION: CUSTOMER & COMMON ORDER SETTINGS            */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="font-bold text-slate-800 uppercase tracking-wide text-xs flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                1. Thông Tin Khách Hàng Sỉ & Tiến Độ Sản Xuất
              </h4>
              <span className="text-[11px] text-slate-500 font-medium">
                (Đồng bộ {effectiveCustomers.length} khách hàng & {allSheetProducts.length} sản phẩm từ GG Sheet)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              {/* Select Wholesale Customer */}
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Khách hàng sỉ *
                </label>
                <select
                  value={selectedCustomerCode}
                  onChange={(e) => {
                    const cust = effectiveCustomers.find((c) => c.id === e.target.value);
                    if (cust) handleSelectCustomer(cust);
                  }}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                >
                  {effectiveCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.name} ({getCustomerProducts(c, existingOrders).length} mẫu sản phẩm)
                    </option>
                  ))}
                </select>
              </div>

              {/* Order Date */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày bắt đầu</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-semibold text-slate-900"
                />
              </div>

              {/* Duration Days */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Số ngày HT (trừ CN)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={durationDays}
                  onChange={(e) => setDurationDays(Number(e.target.value) || 14)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-900"
                />
              </div>

              {/* VAT Batch */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Đợt xuất VAT</label>
                <input
                  type="text"
                  value={vatBatch}
                  onChange={(e) => setVatBatch(e.target.value)}
                  placeholder="VD: Đợt 1"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>
            </div>

            {/* Confirmation Checkbox & Quick template load button */}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer bg-blue-50/80 px-3 py-1.5 rounded-xl border border-blue-200">
                <input
                  type="checkbox"
                  checked={isConfirmed}
                  onChange={(e) => setIsConfirmed(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800">
                  Chốt đơn sản xuất ngay (✓) — Khách đã chốt mẫu & may
                </span>
              </label>

              {customerTemplateProducts.length > 0 && (
                <button
                  type="button"
                  onClick={handleLoadAllTemplates}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl font-bold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>⚡ Nhập tự động tất cả {customerTemplateProducts.length} mẫu từ GG Sheet</span>
                </button>
              )}
            </div>
          </div>

          {/* ======================================================== */}
          {/* MIDDLE SECTION: MULTI-ROW ORDER ENTRY GRID               */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-slate-800 uppercase tracking-wide text-xs">
                  2. Bảng Danh Sách Mẫu Hàng Đặt May ({rows.length} mã đơn)
                </h4>
                <span className="text-[10px] text-slate-500 font-medium">
                  (Điền tên mẫu, số lượng và đơn giá cho từng mẫu bên dưới)
                </span>
              </div>

              <button
                type="button"
                onClick={handleAddRow}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Thêm Dòng Mẫu Hàng</span>
              </button>
            </div>

            {/* Rows Table */}
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-700 font-bold text-[11px] uppercase border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 px-2 text-center w-12">STT</th>
                    <th className="py-2.5 px-2 text-center w-20">Mã Đơn</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Tên Sản Phẩm / Mẫu May *</th>
                    <th className="py-2.5 px-2 text-center w-20">Loại</th>
                    <th className="py-2.5 px-2 w-28">Chất Liệu</th>
                    <th className="py-2.5 px-2 text-center w-24">Màu / Size</th>
                    <th className="py-2.5 px-2 text-right w-24">SL Đặt *</th>
                    <th className="py-2.5 px-2 text-right w-32">Đơn Giá (VNĐ) *</th>
                    <th className="py-2.5 px-3 text-right w-36">Thành Tiền</th>
                    <th className="py-2.5 px-2 text-center w-10">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((row, idx) => {
                    const lineEst = (Number(row.orderQty) || 0) * (Number(row.unitPrice) || 0);

                    return (
                      <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                        {/* STT */}
                        <td className="py-2 px-2 text-center font-mono text-slate-400 font-semibold">
                          {idx + 1}
                        </td>

                        {/* ID */}
                        <td className="py-2 px-2 text-center font-mono font-bold text-blue-700 bg-blue-50/50">
                          {row.id}
                        </td>

                        {/* Product Name & Quick Template Pickers */}
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            required
                            placeholder="Tên sản phẩm mẫu (Áo sơ mi, Quần tây...)"
                            value={row.productName}
                            onChange={(e) => handleUpdateRow(idx, { productName: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-blue-500"
                          />
                          {/* Quick pick chips */}
                          {customerTemplateProducts.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1 text-[10px]">
                              {customerTemplateProducts.map((p) => (
                                <button
                                  key={p.name}
                                  type="button"
                                  onClick={() => handleApplyTemplateToRow(idx, p)}
                                  className="px-1.5 py-0.2 bg-slate-100 hover:bg-blue-100 hover:text-blue-800 text-slate-600 rounded font-medium cursor-pointer"
                                  title={`Bấm để điền mẫu: ${p.name}`}
                                >
                                  +{p.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>

                        {/* Category */}
                        <td className="py-2 px-2 text-center">
                          <input
                            type="text"
                            list="bulk-category-list"
                            value={row.category}
                            onChange={(e) =>
                              handleUpdateRow(idx, { category: e.target.value })
                            }
                            placeholder="Áo, Quần..."
                            className="w-full px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800"
                          />
                          <datalist id="bulk-category-list">
                            {sheetMeta.categories.map((cat) => (
                              <option key={cat} value={cat} />
                            ))}
                          </datalist>
                        </td>

                        {/* Material */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            list="bulk-material-list"
                            placeholder="KATE, JEAN.."
                            value={row.material}
                            onChange={(e) => handleUpdateRow(idx, { material: e.target.value.toUpperCase() })}
                            className="w-full px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-medium uppercase"
                          />
                          <datalist id="bulk-material-list">
                            {sheetMeta.materials.map((mat) => (
                              <option key={mat} value={mat} />
                            ))}
                          </datalist>
                        </td>

                        {/* Color / Size */}
                        <td className="py-2 px-2">
                          <div className="flex gap-1">
                            <input
                              type="text"
                              placeholder="Màu"
                              value={row.color}
                              onChange={(e) => handleUpdateRow(idx, { color: e.target.value })}
                              className="w-1/2 px-1.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px]"
                            />
                            <input
                              type="text"
                              placeholder="Size"
                              value={row.size}
                              onChange={(e) => handleUpdateRow(idx, { size: e.target.value })}
                              className="w-1/2 px-1.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px]"
                            />
                          </div>
                        </td>

                        {/* Order Quantity */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min={1}
                            required
                            value={row.orderQty || ''}
                            onChange={(e) =>
                              handleUpdateRow(idx, { orderQty: parseInt(e.target.value, 10) || 0 })
                            }
                            className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-lg text-right font-mono font-bold text-slate-900 text-xs"
                          />
                        </td>

                        {/* Unit Price */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="text"
                            required
                            value={row.unitPriceText}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              const num = raw ? parseInt(raw, 10) : 0;
                              handleUpdateRow(idx, {
                                unitPrice: num,
                                unitPriceText: formatWithCommas(raw),
                              });
                            }}
                            className="w-28 px-2 py-1 bg-white border border-slate-300 rounded-lg text-right font-mono font-bold text-emerald-800 text-xs"
                          />
                        </td>

                        {/* Line Estimated Total */}
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {formatVND(lineEst)}
                        </td>

                        {/* Delete Row Button */}
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(idx)}
                            disabled={rows.length <= 1}
                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                            title="Xóa dòng này"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Bottom table action */}
            <div className="p-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={handleAddRow}
                className="px-3 py-1 bg-white hover:bg-slate-100 text-blue-700 border border-slate-300 rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Thêm Dòng Mẫu Sản Phẩm</span>
              </button>
              <span className="text-slate-500 font-medium">
                Đang có <strong className="font-mono text-slate-900">{rows.length}</strong> mẫu hàng trong bảng
              </span>
            </div>
          </div>

          {/* ======================================================== */}
          {/* BOTTOM SECTION: FINANCIAL SUMMARY                        */}
          {/* ======================================================== */}
          <div className="bg-gradient-to-br from-blue-50/80 to-indigo-50/50 rounded-2xl border border-blue-200 p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-2.5 rounded-xl border border-blue-200 shadow-2xs">
                <span className="text-[10px] text-slate-500 block uppercase font-medium">Tổng số lượng đặt</span>
                <span className="text-base font-bold font-mono text-slate-900">
                  {formatNumber(batchSummary.totalQty)} <span className="text-xs font-normal">cái</span>
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200 shadow-2xs">
                <span className="text-[10px] text-slate-500 block uppercase font-medium">Cộng tiền hàng</span>
                <span className="text-base font-bold font-mono text-slate-900">
                  {formatVND(batchSummary.subtotal)}
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200 shadow-2xs">
                <span className="text-[10px] text-slate-500 block uppercase font-medium">Thuế VAT (8%)</span>
                <span className="text-base font-bold font-mono text-slate-700">
                  {formatVND(batchSummary.vatAmount)}
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-blue-200 shadow-2xs">
                <span className="text-[10px] text-slate-500 block uppercase font-medium">Tổng thanh toán (+VAT)</span>
                <span className="text-base font-bold font-mono text-blue-700">
                  {formatVND(batchSummary.grandTotalWithVat)}
                </span>
              </div>
            </div>

            {/* Deposit settings */}
            <div className="pt-2 border-t border-blue-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-bold text-slate-800">Tiền đặt cọc trước ({depositPercent}%):</span>
                <div className="flex items-center gap-1 flex-wrap">
                  {[0, 30, 50, 70].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        setDepositPercent(pct);
                        setUseCustomDeposit(false);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                        !useCustomDeposit && depositPercent === pct
                          ? pct === 0
                            ? 'bg-amber-600 text-white shadow-2xs'
                            : 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                      }`}
                      title={pct === 0 ? 'Vải khách cấp - Không cọc' : `Đặt cọc ${pct}%`}
                    >
                      {pct === 0 ? '🧵 0% (Vải khách)' : `${pct}%`}
                    </button>
                  ))}
                </div>

                <span className="font-mono font-bold text-emerald-700 text-sm bg-emerald-100 px-2.5 py-0.5 rounded-lg border border-emerald-300">
                  {formatVND(batchSummary.depositAmount)}
                </span>
              </div>

              <div className="font-mono text-xs text-slate-700">
                Công nợ còn lại sau cọc: <strong className="text-rose-600 font-bold text-sm">{formatVND(batchSummary.remainingDebt)}</strong>
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center justify-between gap-2 animate-in fade-in">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{formError}</span>
              </div>
              <button type="button" onClick={() => setFormError(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ======================================================== */}
          {/* MODAL FOOTER ACTIONS                                     */}
          {/* ======================================================== */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-white/95 backdrop-blur-md p-2 -mx-4 -mb-4 px-5 rounded-b-2xl shadow-lg">
            <span className="text-[11px] text-slate-500 font-medium">
              Sẽ tạo {rows.length} mã đơn ({rows.map((r) => r.id).join(', ')}) cho khách sỉ {selectedCustomerName}
            </span>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 font-semibold text-xs transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={isSaving || rows.length === 0}
                className="px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl font-bold text-xs transition-all shadow-md hover:shadow-lg disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSaving ? 'Đang lưu tất cả...' : `✅ LƯU TẤT CẢ ${rows.length} ĐƠN HÀNG NÀY`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
