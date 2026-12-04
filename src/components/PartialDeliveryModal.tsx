import { DeliveryVatFields } from './DeliveryVatFields';
import React, { useState, useMemo, useRef } from 'react';
import { toPng } from 'html-to-image';
import {
  X,
  Printer,
  Copy,
  Check,
  Truck,
  Camera,
  CheckCircle2,
  AlertTriangle,
  PackageCheck,
  RotateCcw,
  FileDown,
  History,
  UserCheck,
} from 'lucide-react';
import { DeliveryRecord, OperatorSession, Order } from '../types/order';
import {
  formatDateDDMMYYYY,
  formatNumber,
  formatVND,
} from '../utils/orderCalculations';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { exportElementToPdf, printElementSafely } from '../utils/printPdfUtils';
import { CreateDeliveryLineInput } from '../services/deliveryService';
import { PaginationBar, paginateItems } from './PaginationBar';

interface DeliverableRow {
  rowKey: string;
  orderId: string;
  orderItemId?: string;
  productCode?: string;
  productName: string;
  material: string;
  color: string;
  size: string;
  orderQty: number;
  deliveredPreviouslyQty: number;
  remainingQty: number;
  overProducedQty?: number;
  unitPrice: number;
  vatRate: number;
}

interface PartialDeliveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  deliveries?: DeliveryRecord[];
  operator?: OperatorSession;
  onCreateDeliveryBatch: (payload: {
    idempotencyKey?: string;
    invoiceRequested?: boolean;
    vatRate?: number;
    deliveryDate: string;
    driverName?: string;
    confirmedBy: string;
    note?: string;
    allowOverDelivery?: boolean;
    lines: CreateDeliveryLineInput[];
  }) => Promise<DeliveryRecord | void>;
  initialCustomerName?: string;
}

export const PartialDeliveryModal: React.FC<PartialDeliveryModalProps> = ({
  isOpen,
  onClose,
  orders,
  deliveries = [],
  operator,
  onCreateDeliveryBatch,
  initialCustomerName,
}) => {
  const printRef = useRef<HTMLDivElement>(null);
  const pendingDelivery = useRef<{ fingerprint: string; key: string } | null>(null);
  const savingRef = useRef(false);

  const [selectedCustomer, setSelectedCustomer] = useState<string>(
    initialCustomerName || 'ALL'
  );
  const [deliveryDate, setDeliveryDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [invoiceRequested, setInvoiceRequested] = useState(false);
  const [deliveryVatRate, setDeliveryVatRate] = useState(0.08);
  const [driverName, setDriverName] = useState<string>('');
  const [confirmedBy, setConfirmedBy] = useState<string>(
    () => operator?.name || 'Quản lý kho'
  );
  const [deliveryNote, setDeliveryNote] = useState<string>('');
  const [allowOverDelivery, setAllowOverDelivery] = useState<boolean>(false);
  const [deliverQuantities, setDeliverQuantities] = useState<Record<string, number>>({});

  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [rowsPage, setRowsPage] = useState(1);
  const [rowsPageSize, setRowsPageSize] = useState<number>(20);
  const [pastDelPage, setPastDelPage] = useState(1);
  const [pastDelPageSize, setPastDelPageSize] = useState<number>(10);

  React.useEffect(() => {
    setRowsPage(1);
    setPastDelPage(1);
    setInvoiceRequested(false);
  }, [selectedCustomer]);

  const customerList = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.customerName && o.inputStatus !== 'Đã hủy') set.add(o.customerName);
    });
    return Array.from(set).sort();
  }, [orders]);

  React.useEffect(() => {
    if (initialCustomerName) {
      setSelectedCustomer(initialCustomerName);
    } else if (customerList.length > 0 && selectedCustomer === 'ALL') {
      setSelectedCustomer(customerList[0]);
    }
  }, [initialCustomerName, customerList]);

  React.useEffect(() => {
    if (operator?.name) setConfirmedBy(operator.name);
  }, [operator]);

  const customerOrders = useMemo(() => {
    const active = orders.filter((o) => o.inputStatus !== 'Đã hủy');
    if (selectedCustomer === 'ALL') return active;
    return active.filter((o) => o.customerName === selectedCustomer);
  }, [orders, selectedCustomer]);

  // Expand both multi-item Order.items[] AND single-item orders into deliverable line items
  const deliverableRows = useMemo<DeliverableRow[]>(() => {
    const rows: DeliverableRow[] = [];
    customerOrders.forEach((o) => {
      const vatRate = invoiceRequested ? deliveryVatRate : 0;
      if (Array.isArray(o.items) && o.items.length > 0) {
        o.items.forEach((it) => {
          const prev = it.deliveredQty || 0;
          const itemPassed = Math.max(0, (it.producedQty || 0) - (it.defectQty || 0));
          const itemOver = it.overProducedQty ?? Math.max(0, itemPassed - it.orderQty);
          rows.push({
            rowKey: `${o.id}::${it.id}`,
            orderId: o.id,
            orderItemId: it.id,
            productCode: it.productCode,
            productName: it.productName,
            material: it.material || o.material,
            color: it.color || o.color,
            size: it.size || o.size,
            orderQty: it.orderQty,
            deliveredPreviouslyQty: prev,
            remainingQty: Math.max(0, it.orderQty - prev),
            overProducedQty: itemOver,
            unitPrice: it.unitPrice,
            vatRate,
          });
        });
      } else {
        const prev = o.deliveredQty || 0;
        const ordPassed = o.passedQty ?? Math.max(0, (o.producedQty || 0) - (o.defectQty || 0));
        const ordOver = o.overProducedQty ?? Math.max(0, ordPassed - o.orderQty);
        rows.push({
          rowKey: o.id,
          orderId: o.id,
          productCode: o.productCode,
          productName: o.productName,
          material: o.material,
          color: o.color,
          size: o.size,
          orderQty: o.orderQty,
          deliveredPreviouslyQty: prev,
          remainingQty: Math.max(0, o.orderQty - prev),
          overProducedQty: ordOver,
          unitPrice: o.unitPrice,
          vatRate,
        });
      }
    });
    return rows;
  }, [customerOrders, invoiceRequested, deliveryVatRate]);

  const customerPastDeliveries = useMemo(() => {
    return deliveries.filter(
      (d) =>
        !d.isVoided &&
        (selectedCustomer === 'ALL' ||
          d.customerName.trim().toLowerCase() === selectedCustomer.trim().toLowerCase())
    );
  }, [deliveries, selectedCustomer]);

  React.useEffect(() => {
    const initialMap: Record<string, number> = {};
    deliverableRows.forEach((r) => {
      initialMap[r.rowKey] = 0;
    });
    setDeliverQuantities(initialMap);
    setAllowOverDelivery(false);
  }, [selectedCustomer, deliverableRows.length]);

  if (!isOpen) return null;

  const activeBatchItems = deliverableRows.filter(
    (r) => (deliverQuantities[r.rowKey] || 0) > 0
  );

  const overDeliveredItems = activeBatchItems.filter(
    (r) => (deliverQuantities[r.rowKey] || 0) > r.remainingQty
  );

  const batchTotalQty = activeBatchItems.reduce(
    (sum, r) => sum + (deliverQuantities[r.rowKey] || 0),
    0
  );

  const batchSubtotal = activeBatchItems.reduce(
    (sum, r) => sum + (deliverQuantities[r.rowKey] || 0) * r.unitPrice,
    0
  );

  const batchVat = activeBatchItems.reduce(
    (sum, r) =>
      sum + Math.round((deliverQuantities[r.rowKey] || 0) * r.unitPrice * r.vatRate),
    0
  );

  const batchTotalWithVat = batchSubtotal + batchVat;

  const handleFillAllRemaining = () => {
    const newMap: Record<string, number> = {};
    deliverableRows.forEach((r) => {
      newMap[r.rowKey] = r.remainingQty;
    });
    setDeliverQuantities(newMap);
    setToastMessage('⚡ Đã điền toàn bộ số lượng còn thiếu của các mặt hàng!');
    setTimeout(() => setToastMessage(''), 2500);
  };

  const handleResetQuantities = () => {
    const newMap: Record<string, number> = {};
    deliverableRows.forEach((r) => {
      newMap[r.rowKey] = 0;
    });
    setDeliverQuantities(newMap);
  };

  const handleAdjustQty = (row: DeliverableRow, addQty: number) => {
    setDeliverQuantities((prev) => {
      const current = prev[row.rowKey] || 0;
      const next = allowOverDelivery
        ? Math.max(0, current + addQty)
        : Math.min(row.remainingQty, Math.max(0, current + addQty));
      return { ...prev, [row.rowKey]: next };
    });
  };

  const handleSaveBatchDelivery = async () => {
    if (savingRef.current) return;
    if (activeBatchItems.length === 0) {
      setToastMessage('⚠️ Vui lòng nhập số lượng giao lớn hơn 0 cho ít nhất 1 mặt hàng!');
      setTimeout(() => setToastMessage(''), 3000);
      return;
    }

    if (overDeliveredItems.length > 0 && !allowOverDelivery) {
      setToastMessage(
        `⚠️ Có ${overDeliveredItems.length} mặt hàng đang nhập vượt quá SL còn phải giao! Hãy chỉnh lại hoặc bật cho phép giao vượt.`
      );
      setTimeout(() => setToastMessage(''), 4000);
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setToastMessage('⏳ Đang lập phiếu giao hàng & cập nhật công nợ đợt giao...');

    try {
      const lines: CreateDeliveryLineInput[] = activeBatchItems.map((r) => ({
        orderId: r.orderId,
        orderItemId: r.orderItemId,
        deliverQty: deliverQuantities[r.rowKey] || 0,
      }));

      const fingerprint = JSON.stringify({ deliveryDate, lines, selectedCustomer, invoiceRequested, deliveryVatRate });
      if (pendingDelivery.current?.fingerprint !== fingerprint) {
        pendingDelivery.current = { fingerprint, key: crypto.randomUUID() };
      }
      const created = await onCreateDeliveryBatch({
        idempotencyKey: pendingDelivery.current.key,
        deliveryDate,
        invoiceRequested,
        vatRate: deliveryVatRate,
        driverName: driverName.trim() || undefined,
        confirmedBy: confirmedBy.trim() || 'Quản lý kho',
        note: deliveryNote.trim() || undefined,
        allowOverDelivery,
        lines,
      });

      pendingDelivery.current = null;
      handleResetQuantities();
      setIsSaving(false);
      setToastMessage(
        `✅ Đã lập phiếu ${(created as DeliveryRecord)?.deliveryNumber || 'giao hàng'} (${formatNumber(
          batchTotalQty
        )} SP · Nợ phát sinh ${formatVND(batchTotalWithVat)})!`
      );
      setTimeout(() => setToastMessage(''), 4500);
    } catch (err: any) {
      console.error('Lỗi khi lưu đợt giao hàng:', err);
      setIsSaving(false);
      setToastMessage(`❌ ${err?.message || 'Lỗi lưu dữ liệu. Vui lòng thử lại.'}`);
      setTimeout(() => setToastMessage(''), 4000);
    } finally {
      savingRef.current = false;
    }
  };

  const handleExportPdf = async () => {
    if (!printRef.current) return;
    setIsExportingPdf(true);
    setToastMessage('⏳ Đang tạo file PDF biên bản giao hàng...');
    const safeCust = (selectedCustomer === 'ALL' ? 'Chung' : selectedCustomer).replace(
      /[^a-zA-Z0-9_\u00C0-\u1EF9-]/g,
      '_'
    );
    const fileName = `Phieu_Giao_Hang_${safeCust}_${deliveryDate}.pdf`;
    const success = await exportElementToPdf(printRef.current, {
      fileName,
      documentTitle: `PHIẾU GIAO HÀNG - ${WORKSHOP_INFO.name}`,
    });
    setIsExportingPdf(false);
    setToastMessage(
      success
        ? '✓ Đã xuất và tải file PDF phiếu giao hàng thành công!'
        : '❌ Không thể xuất file PDF. Vui lòng thử lại.'
    );
    setTimeout(() => setToastMessage(''), 3500);
  };

  const handlePrint = () => {
    const safeCust = (selectedCustomer === 'ALL' ? 'Chung' : selectedCustomer).replace(
      /[^a-zA-Z0-9_\u00C0-\u1EF9-]/g,
      '_'
    );
    const fileName = `Phieu_Giao_Hang_${safeCust}_${deliveryDate}.pdf`;
    printElementSafely(printRef.current, {
      fileName,
      documentTitle: `PHIẾU GIAO HÀNG - ${WORKSHOP_INFO.name}`,
      onFallbackToPdf: () => {
        setToastMessage('Lệnh in trực tiếp bị hạn chế, tự động chuyển sang tải PDF...');
        setTimeout(() => setToastMessage(''), 4000);
      },
    });
  };

  const handleCaptureImage = async () => {
    if (!printRef.current) return;
    setIsCapturingImage(true);
    setToastMessage('📸 Đang tạo ảnh phiếu giao hàng...');
    try {
      const dataUrl = await toPng(printRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        fontEmbedCSS: '',
        skipFonts: true,
      });

      const link = document.createElement('a');
      const cleanCustomer = selectedCustomer.replace(/[^a-zA-Z0-9]/g, '_');
      link.download = `PhieuGiaoHang_${cleanCustomer}_${deliveryDate}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải ảnh phiếu giao hàng! Dễ dàng gửi qua Zalo.');
      setTimeout(() => setToastMessage(''), 4000);
    } catch (err) {
      console.error('Lỗi tạo ảnh phiếu giao:', err);
      setToastMessage('❌ Không thể tạo ảnh. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturingImage(false);
    }
  };

  const handleCopyZaloMessage = async () => {
    if (activeBatchItems.length === 0) {
      setToastMessage('⚠️ Vui lòng nhập số lượng giao lớn hơn 0 trước khi copy!');
      setTimeout(() => setToastMessage(''), 2500);
      return;
    }

    const itemsText = activeBatchItems
      .map((r, idx) => {
        const qty = deliverQuantities[r.rowKey] || 0;
        const totalDelivered = r.deliveredPreviouslyQty + qty;
        const remaining = Math.max(0, r.orderQty - totalDelivered);
        return `${idx + 1}. [Đơn #${r.orderId}] ${r.productName} (${r.color}, Sz ${r.size})
   • Đợt này giao: ${formatNumber(qty)} cái | Lũy kế: ${formatNumber(totalDelivered)}/${formatNumber(r.orderQty)} | Còn: ${formatNumber(remaining)}
   • Thành tiền: ${formatVND(qty * r.unitPrice)}`;
      })
      .join('\n');

    const msg = `🚚 PHIẾU GIAO HÀNG ĐỢT LẺ - ${WORKSHOP_INFO.name.toUpperCase()}
Khách hàng: ${selectedCustomer}
Ngày giao: ${formatDateDDMMYYYY(deliveryDate)}
------------------------------------------
${itemsText}
------------------------------------------
👉 TỔNG SL ĐỢT NÀY: ${formatNumber(batchTotalQty)} cái
👉 TIỀN HÀNG: ${formatVND(batchSubtotal)} | VAT: ${formatVND(batchVat)}
👉 PHẢI THU ĐỢT GIAO NÀY (+VAT): ${formatVND(batchTotalWithVat)}
${driverName ? `Người giao: ${driverName}\n` : ''}Người xác nhận: ${confirmedBy}
${deliveryNote ? `Ghi chú: ${deliveryNote}\n` : ''}Kính mong Quý khách kiểm đếm và xác nhận!`;

    try {
      await navigator.clipboard.writeText(msg);
      setCopied(true);
      setToastMessage('📋 Đã sao chép tin nhắn phiếu giao gửi Zalo!');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4000);
    } catch {
      setToastMessage('⚠️ Không thể chép tự động.');
      setTimeout(() => setToastMessage(''), 3000);
    }
  };

  const totalOrderedSum = deliverableRows.reduce((s, r) => s + r.orderQty, 0);
  const totalPrevDeliveredSum = deliverableRows.reduce((s, r) => s + r.deliveredPreviouslyQty, 0);
  const totalRemainingSum = deliverableRows.reduce((s, r) => s + r.remainingQty, 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[95vh] flex flex-col overflow-hidden">
        {toastMessage && (
          <div className="bg-emerald-700 text-white text-xs py-2 px-4 text-center font-medium shrink-0 no-print">
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Header */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0 gap-2 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Truck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Lập Phiếu Giao Hàng Nhiều Đợt (Theo Từng Mặt Hàng)
                <span className="bg-emerald-600 text-white text-[10px] px-2 py-0.5 rounded-full font-mono">
                  Đợt này: {formatNumber(batchTotalQty)} SP
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Giao hàng tách bạch thanh toán • Tạo phiếu GH- riêng & ghi nhận công nợ đúng theo SL thực tế đã giao
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Controls */}
          <div className="bg-emerald-50/60 rounded-2xl border border-emerald-200 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-800 mb-1">1. Khách hàng nhận *</label>
                <select
                  value={selectedCustomer}
                  onChange={(e) => setSelectedCustomer(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-900"
                >
                  {customerList.map((c) => (
                    <option key={c} value={c}>
                      {c} ({orders.filter((o) => o.customerName === c && o.inputStatus !== 'Đã hủy').length} đơn)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">2. Ngày giao hàng *</label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">3. Người giao hàng</label>
                <input
                  type="text"
                  placeholder="VD: Tài xế Tuấn - Xe tải nhỏ"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                  4. Người xác nhận giao *
                </label>
                <input
                  type="text"
                  value={confirmedBy}
                  onChange={(e) => setConfirmedBy(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs items-center">
              <input
                type="text"
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                placeholder="Ghi chú đợt giao (VD: Giao đợt 1 cho chi nhánh Q.7, khách kiểm đủ)..."
                className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
              />
              <label
                className="flex items-center gap-2 text-[11px] font-semibold text-amber-800 cursor-pointer"
                title="Chỉ tick khi khách đồng ý đặt bổ sung hoặc xuất từ hàng dư kho"
              >
                <input
                  type="checkbox"
                  checked={allowOverDelivery}
                  onChange={(e) => setAllowOverDelivery(e.target.checked)}
                  className="rounded text-amber-600"
                />
                <span>
                  Xác nhận khách đặt bổ sung / xuất từ hàng dư kho (mặc định khóa giao vượt SL đặt)
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/70 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFillAllRemaining}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>Giao đủ SL còn thiếu</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetQuantities}
                  className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                  <span>Đặt lại về 0</span>
                </button>
              </div>

              <div className="font-mono text-xs flex flex-wrap items-center gap-2">
                <span className="text-slate-600">
                  SL đợt này: <strong className="text-emerald-700">{formatNumber(batchTotalQty)}</strong> cái
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-600">
                  Tiền hàng: <strong>{formatVND(batchSubtotal)}</strong>
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-600">
                  Phải thu (+VAT): <strong className="text-blue-700 text-sm">{formatVND(batchTotalWithVat)}</strong>
                </span>
              </div>
            </div>
          </div>

          {overDeliveredItems.length > 0 && !allowOverDelivery && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-800 flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Cảnh báo vượt số lượng đặt:{' '}
                {overDeliveredItems.map((r) => `${r.productName} (còn ${r.remainingQty})`).join(', ')}. Vui lòng giảm số lượng hoặc tick cho phép giao vượt.
              </span>
            </div>
          )}

          {/* Items table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Chi Tiết Mặt Hàng Có Thể Giao ({deliverableRows.length} dòng)
              </h4>
              <span className="text-[11px] text-slate-500">
                Tổng đặt: <strong>{formatNumber(totalOrderedSum)}</strong> · Đã giao:{' '}
                <strong className="text-emerald-700">{formatNumber(totalPrevDeliveredSum)}</strong> · Còn phải giao:{' '}
                <strong className="text-amber-700">{formatNumber(totalRemainingSum)}</strong>
              </span>
            </div>

            <DeliveryVatFields requested={invoiceRequested} rate={deliveryVatRate} onRequestedChange={setInvoiceRequested} onRateChange={setDeliveryVatRate} />
              <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 font-bold text-[10px] uppercase border-b border-slate-200">
                    <th className="py-2.5 px-3 text-center">Mã Đơn</th>
                    <th className="py-2.5 px-3">Mặt Hàng / Quy Cách</th>
                    <th className="py-2.5 px-3 text-right">Đặt</th>
                    <th className="py-2.5 px-3 text-right">Đã Giao</th>
                    <th className="py-2.5 px-3 text-right text-amber-700">Còn Lại</th>
                    <th className="py-2.5 px-3 text-center bg-emerald-100/80 text-emerald-900 border-x border-emerald-300 w-36">
                      Giao Đợt Này
                    </th>
                    <th className="py-2.5 px-3 w-32">Tiến Độ Sau Giao</th>
                    <th className="py-2.5 px-3 text-right">Thành Tiền (+VAT)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-medium">
                  {deliverableRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400 italic">
                        Khách hàng này chưa có đơn hàng đang hoạt động.
                      </td>
                    </tr>
                  ) : (
                    paginateItems(deliverableRows, rowsPage, rowsPageSize).pagedItems.map((r) => {
                      const deliverNow = deliverQuantities[r.rowKey] || 0;
                      const afterDelivered = r.deliveredPreviouslyQty + deliverNow;
                      const pct = r.orderQty > 0 ? Math.min(100, Math.round((afterDelivered / r.orderQty) * 100)) : 0;
                      const isOver = deliverNow > r.remainingQty;
                      const lineTotalWithVat =
                        deliverNow * r.unitPrice + Math.round(deliverNow * r.unitPrice * r.vatRate);

                      return (
                        <tr
                          key={r.rowKey}
                          className={`hover:bg-slate-50 ${
                            isOver ? 'bg-rose-50/70' : deliverNow > 0 ? 'bg-emerald-50/40' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-700">
                            #{r.orderId}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">
                              {r.productName}
                              {(r.overProducedQty || 0) > 0 && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.2 rounded bg-teal-50 text-teal-700 border border-teal-200 font-mono text-[10px]">
                                  Dư kho +{formatNumber(r.overProducedQty)}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {r.material} · {r.color} · Sz {r.size} · ĐG {formatVND(r.unitPrice)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">
                            {formatNumber(r.orderQty)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                            {formatNumber(r.deliveredPreviouslyQty)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700">
                            {formatNumber(r.remainingQty)}
                          </td>
                          <td className="py-2 px-2 text-center bg-emerald-50/80 border-x border-emerald-200">
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min={0}
                                value={deliverNow === 0 ? '' : deliverNow}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  const safeVal = isNaN(val) ? 0 : Math.max(0, val);
                                  setDeliverQuantities((prev) => ({
                                    ...prev,
                                    [r.rowKey]: safeVal,
                                  }));
                                }}
                                placeholder="0"
                                className={`w-16 px-2 py-1 text-center font-mono font-bold text-sm bg-white border rounded-lg focus:outline-none ${
                                  isOver && !allowOverDelivery
                                    ? 'border-rose-500 text-rose-700'
                                    : 'border-emerald-400 text-emerald-900'
                                }`}
                              />
                              <div className="flex flex-col gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustQty(r, 10)}
                                  className="px-1.5 py-0.2 bg-emerald-200 hover:bg-emerald-300 text-emerald-900 text-[9px] font-bold rounded cursor-pointer"
                                >
                                  +10
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeliverQuantities((prev) => ({
                                      ...prev,
                                      [r.rowKey]: r.remainingQty,
                                    }))
                                  }
                                  className="px-1.5 py-0.2 bg-amber-200 hover:bg-amber-300 text-amber-900 text-[9px] font-bold rounded cursor-pointer"
                                >
                                  Hết
                                </button>
                              </div>
                            </div>
                            {isOver && (
                              <div className="text-[9px] text-rose-600 font-bold mt-0.5">
                                Vượt {deliverNow - r.remainingQty} SP!
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                              <span>
                                {formatNumber(afterDelivered)}/{formatNumber(r.orderQty)}
                              </span>
                              <span className={pct >= 100 ? 'text-emerald-700 font-bold' : 'text-slate-600'}>
                                {pct}%
                              </span>
                            </div>
                            <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  pct >= 100 ? 'bg-emerald-600' : 'bg-blue-600'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {formatVND(lineTotalWithVat)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {deliverableRows.length > 0 && (
              <PaginationBar
                compact
                totalItems={deliverableRows.length}
                currentPage={paginateItems(deliverableRows, rowsPage, rowsPageSize).validPage}
                pageSize={rowsPageSize}
                onPageChange={setRowsPage}
                onPageSizeChange={(size) => {
                  setRowsPageSize(size);
                  setRowsPage(1);
                }}
                itemLabel="mặt hàng"
              />
            )}
          </div>

          {/* Past Deliveries Summary for this Customer */}
          {customerPastDeliveries.length > 0 && (() => {
            const pastSlice = paginateItems(customerPastDeliveries, pastDelPage, pastDelPageSize);
            return (
            <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
              <div className="p-3 space-y-2">
                <div className="text-[11px] font-bold uppercase text-slate-700 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-blue-600" />
                  <span>Lịch sử các đợt đã giao ({customerPastDeliveries.length} phiếu)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {pastSlice.pagedItems.map((del) => (
                    <div
                      key={del.id}
                      className="bg-white p-2.5 rounded-lg border border-slate-200 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-blue-700">{del.deliveryNumber}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                            del.paymentStatus === 'Đã thanh toán đủ'
                              ? 'bg-emerald-100 text-emerald-800'
                              : del.paymentStatus === 'Thanh toán một phần'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {del.paymentStatus}
                        </span>
                      </div>
                      <div className="text-slate-500">
                        Ngày {formatDateDDMMYYYY(del.deliveryDate)} · {formatNumber(del.totalQty)} SP · Đơn{' '}
                        {del.orderIds.join(', ')}
                      </div>
                      <div className="flex items-center justify-between font-mono pt-0.5">
                        <span className="text-slate-700">Tổng: {formatVND(del.totalAmount)}</span>
                        <span className={del.remainingDebt > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                          Nợ: {formatVND(del.remainingDebt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <PaginationBar
                compact
                totalItems={pastSlice.totalItems}
                currentPage={pastSlice.validPage}
                pageSize={pastDelPageSize}
                onPageChange={setPastDelPage}
                onPageSizeChange={(size) => {
                  setPastDelPageSize(size);
                  setPastDelPage(1);
                }}
                itemLabel="phiếu đã giao"
              />
            </div>
            );
          })()}

          {/* Printable Preview */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800 uppercase">
              📄 Xem Trước Phiếu Giao Hàng (Chưa bao gồm thu tiền)
            </div>
            <div
              ref={printRef}
              className="p-6 bg-white rounded-2xl border border-slate-300 shadow-sm space-y-4 text-slate-900"
            >
              <div className="flex justify-between items-start border-b-2 border-slate-900 pb-3">
                <div>
                  <h2 className="text-base font-bold uppercase text-slate-900">
                    {WORKSHOP_INFO.brandName}
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Địa chỉ: {WORKSHOP_INFO.address} · Hotline: {WORKSHOP_INFO.phone}
                  </p>
                </div>
                <div className="text-right font-mono text-xs">
                  <span className="font-bold block text-slate-900 text-sm">
                    PHIẾU GIAO HÀNG ĐỢT LẺ
                  </span>
                  <span className="text-slate-500 text-[11px]">
                    Ngày giao: {formatDateDDMMYYYY(deliveryDate)}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs grid grid-cols-2 gap-2">
                <div>
                  <p>
                    Khách hàng: <strong className="text-slate-900 text-sm">{selectedCustomer}</strong>
                  </p>
                  <p>
                    Số mặt hàng giao đợt này: <strong className="font-mono">{activeBatchItems.length} dòng</strong>
                  </p>
                </div>
                <div className="text-right">
                  <p>
                    Người giao: <strong>{driverName || 'Nhân viên xưởng'}</strong> · Xác nhận:{' '}
                    <strong>{confirmedBy}</strong>
                  </p>
                  <p>
                    Tổng SL giao đợt này:{' '}
                    <strong className="font-mono text-emerald-800 text-sm">{formatNumber(batchTotalQty)} cái</strong>
                  </p>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-300 border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold text-[10px] uppercase border-b border-slate-300">
                    <th className="py-2 px-2 border-r border-slate-300 text-center">STT</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-center">Đơn</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-left">Mặt Hàng / Quy Cách</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Đặt</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Đã Giao Cũ</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right bg-emerald-50">Giao Đợt Này</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Còn Thiếu</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Đơn Giá</th>
                    <th className="py-2 px-2 text-right">Tiền Hàng Đợt Này</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeBatchItems.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-slate-400 italic">
                        Chưa nhập số lượng giao đợt này.
                      </td>
                    </tr>
                  ) : (
                    activeBatchItems.map((r, idx) => {
                      const qty = deliverQuantities[r.rowKey] || 0;
                      const remAfter = Math.max(0, r.orderQty - (r.deliveredPreviouslyQty + qty));
                      return (
                        <tr key={r.rowKey}>
                          <td className="py-2 px-2 border-r border-slate-300 text-center font-mono">{idx + 1}</td>
                          <td className="py-2 px-2 border-r border-slate-300 text-center font-mono font-bold text-blue-700">
                            {r.orderId}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300">
                            <div className="font-bold">{r.productName}</div>
                            <div className="text-[10px] text-slate-500">
                              {r.color} · Sz {r.size}
                            </div>
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono">
                            {formatNumber(r.orderQty)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono text-slate-600">
                            {formatNumber(r.deliveredPreviouslyQty)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono font-bold text-emerald-800 bg-emerald-50">
                            {formatNumber(qty)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono font-bold text-amber-800">
                            {formatNumber(remAfter)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono">
                            {formatVND(r.unitPrice)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold">
                            {formatVND(qty * r.unitPrice)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 text-xs border-t border-slate-300">
                    <td colSpan={5} className="py-1.5 px-2 text-right font-semibold">
                      Cộng tiền hàng / Thuế VAT:
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-800 bg-emerald-50">
                      {formatNumber(batchTotalQty)}
                    </td>
                    <td colSpan={2} className="py-1.5 px-2 text-right font-mono text-slate-600">
                      VAT: {formatVND(batchVat)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold">
                      {formatVND(batchSubtotal)}
                    </td>
                  </tr>
                  <tr className="bg-slate-100 font-bold text-xs border-t border-slate-300">
                    <td colSpan={8} className="py-2 px-2 text-right uppercase">
                      TỔNG GIÁ TRỊ PHẢI THU ĐỢT GIAO NÀY (+VAT):
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-blue-900 text-sm">
                      {formatVND(batchTotalWithVat)}
                    </td>
                  </tr>
                </tfoot>
              </table>

              <div className="grid grid-cols-3 gap-4 pt-8 text-center text-xs">
                <div className="space-y-12">
                  <p className="font-bold text-slate-800 uppercase">Người lập phiếu</p>
                  <p className="text-slate-400 italic">(Ký, họ tên)</p>
                </div>
                <div className="space-y-12">
                  <p className="font-bold text-slate-800 uppercase">Người giao hàng</p>
                  <p className="text-slate-400 italic">(Ký, họ tên)</p>
                </div>
                <div className="space-y-12">
                  <p className="font-bold text-slate-800 uppercase">Đại diện nhận hàng</p>
                  <p className="text-slate-400 italic">(Ký, ghi rõ họ tên)</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0 no-print">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSaveBatchDelivery}
              disabled={isSaving || activeBatchItems.length === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-xs disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Đang lưu...' : 'Xác Nhận Lập Phiếu Giao Hàng'}</span>
            </button>

            <button
              type="button"
              onClick={handleCaptureImage}
              disabled={isCapturingImage || activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>Chụp ảnh phiếu</span>
            </button>

            <button
              type="button"
              onClick={handleCopyZaloMessage}
              disabled={activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-blue-600" />}
              <span>{copied ? 'Đã chép!' : 'Chép tin Zalo'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf || activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>{isExportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>In Phiếu</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
