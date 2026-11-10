import React, { useState, useMemo, useRef } from 'react';
import { toPng } from 'html-to-image';
import {
  X,
  Printer,
  Copy,
  Check,
  Truck,
  Camera,
  Search,
  Filter,
  CheckCircle2,
  Calendar,
  AlertCircle,
  ArrowRight,
  PackageCheck,
  RotateCcw,
  FileDown,
} from 'lucide-react';
import { Order } from '../types/order';
import { formatVND, formatNumber } from '../utils/orderCalculations';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { exportElementToPdf, printElementSafely } from '../utils/printPdfUtils';

interface PartialDeliveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  onUpdateOrderQty: (updatedOrders: Order[]) => Promise<void>;
  initialCustomerName?: string;
}

export const PartialDeliveryModal: React.FC<PartialDeliveryModalProps> = ({
  isOpen,
  onClose,
  orders,
  onUpdateOrderQty,
  initialCustomerName,
}) => {
  const printRef = useRef<HTMLDivElement>(null);

  // Selected customer
  const [selectedCustomer, setSelectedCustomer] = useState<string>(
    initialCustomerName || 'ALL'
  );

  // Delivery details
  const [deliveryDate, setDeliveryDate] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [batchTitle, setBatchTitle] = useState<string>('Giao hàng đợt lẻ');
  const [driverName, setDriverName] = useState<string>('');
  const [deliveryNote, setDeliveryNote] = useState<string>('');

  // Map of orderId -> qty to deliver this batch
  const [deliverQuantities, setDeliverQuantities] = useState<Record<string, number>>({});

  // UI status states
  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  // Distinct customers list
  const customerList = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.customerName) set.add(o.customerName);
    });
    return Array.from(set).sort();
  }, [orders]);

  // Set default selected customer if none chosen
  React.useEffect(() => {
    if (initialCustomerName) {
      setSelectedCustomer(initialCustomerName);
    } else if (customerList.length > 0 && selectedCustomer === 'ALL') {
      setSelectedCustomer(customerList[0]);
    }
  }, [initialCustomerName, customerList]);

  // Relevant orders for selected customer
  const customerOrders = useMemo(() => {
    if (selectedCustomer === 'ALL') return orders;
    return orders.filter((o) => o.customerName === selectedCustomer);
  }, [orders, selectedCustomer]);

  // Reset deliver quantities map when customer changes
  React.useEffect(() => {
    const initialMap: Record<string, number> = {};
    customerOrders.forEach((o) => {
      // Default deliverThisTime to 0 so user explicitly inputs how many items are being dispatched
      initialMap[o.id] = 0;
    });
    setDeliverQuantities(initialMap);
  }, [selectedCustomer, customerOrders]);

  if (!isOpen) return null;

  // Items that have > 0 quantity being delivered in this batch
  const activeBatchItems = customerOrders.filter(
    (o) => (deliverQuantities[o.id] || 0) > 0
  );

  // Totals for this partial batch
  const batchTotalQty = activeBatchItems.reduce(
    (sum, o) => sum + (deliverQuantities[o.id] || 0),
    0
  );

  const batchTotalValue = activeBatchItems.reduce((sum, o) => {
    const qty = deliverQuantities[o.id] || 0;
    return sum + qty * o.unitPrice;
  }, 0);

  // Set all items to deliver their full remaining quantities
  const handleFillAllRemaining = () => {
    const newMap: Record<string, number> = {};
    customerOrders.forEach((o) => {
      const remaining = Math.max(0, o.orderQty - (o.deliveredQty || 0));
      newMap[o.id] = remaining;
    });
    setDeliverQuantities(newMap);
    setToastMessage('⚡ Đã điền toàn bộ số lượng còn thiếu!');
    setTimeout(() => setToastMessage(''), 2500);
  };

  // Reset all quantities to 0
  const handleResetQuantities = () => {
    const newMap: Record<string, number> = {};
    customerOrders.forEach((o) => {
      newMap[o.id] = 0;
    });
    setDeliverQuantities(newMap);
  };

  // Quick qty adjustment button (+1, +5, +10, Max)
  const handleAdjustQty = (orderId: string, addQty: number, maxQty: number) => {
    setDeliverQuantities((prev) => {
      const current = prev[orderId] || 0;
      const next = Math.min(maxQty, Math.max(0, current + addQty));
      return { ...prev, [orderId]: next };
    });
  };

  // Save partial delivery to database (accumulates deliveredQty)
  const handleSaveBatchDelivery = async () => {
    if (activeBatchItems.length === 0) {
      setToastMessage('⚠️ Vui lòng nhập số lượng giao lớn hơn 0 cho ít nhất 1 mẫu hàng!');
      setTimeout(() => setToastMessage(''), 3000);
      return;
    }

    setIsSaving(true);
    setToastMessage('⏳ Đang lưu dữ liệu đợt giao hàng...');

    try {
      const updatedOrders: Order[] = customerOrders
        .filter((o) => (deliverQuantities[o.id] || 0) > 0)
        .map((o) => {
          const deliverNow = deliverQuantities[o.id] || 0;
          const newDelivered = (o.deliveredQty || 0) + deliverNow;
          
          return {
            ...o,
            deliveredQty: newDelivered,
            // Recalculate totals
            actualTotal: newDelivered * o.unitPrice,
            autoStatus: newDelivered >= o.orderQty ? 'Đã giao' : 'Đang SX',
            inputStatus: newDelivered >= o.orderQty ? 'Hoàn thành' : 'Đang SX',
            notes: o.notes
              ? `${o.notes} | [Giao ${deliverNow}c ngày ${deliveryDate}]`
              : `[Giao ${deliverNow}c ngày ${deliveryDate}]`,
          };
        });

      await onUpdateOrderQty(updatedOrders);
      setIsSaving(false);
      setToastMessage('✅ Đã cập nhật thành công số lượng giao hàng đợt này!');
      setTimeout(() => setToastMessage(''), 3500);
    } catch (err) {
      console.error('Lỗi khi lưu đợt giao hàng:', err);
      setIsSaving(false);
      setToastMessage('❌ Lỗi lưu dữ liệu. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    }
  };

  // Export PDF Action
  const handleExportPdf = async () => {
    if (!printRef.current) return;
    setIsExportingPdf(true);
    setToastMessage('⏳ Đang tạo file PDF biên bản giao hàng...');
    const safeCust = (selectedCustomer === 'ALL' ? 'Chung' : selectedCustomer).replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
    const fileName = `Bien_Ban_Giao_Hang_${safeCust}_${deliveryDate}.pdf`;
    const success = await exportElementToPdf(printRef.current, {
      fileName,
      documentTitle: `BIÊN BẢN GIAO HÀNG - ${WORKSHOP_INFO.name}`,
    });
    setIsExportingPdf(false);
    if (success) {
      setToastMessage('✓ Đã xuất và tải file PDF giao hàng thành công!');
      setTimeout(() => setToastMessage(''), 3000);
    } else {
      setToastMessage('❌ Không thể xuất file PDF. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3500);
    }
  };

  // Print partial delivery document safely
  const handlePrint = () => {
    const safeCust = (selectedCustomer === 'ALL' ? 'Chung' : selectedCustomer).replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
    const fileName = `Bien_Ban_Giao_Hang_${safeCust}_${deliveryDate}.pdf`;
    printElementSafely(printRef.current, {
      fileName,
      documentTitle: `BIÊN BẢN GIAO HÀNG - ${WORKSHOP_INFO.name}`,
      onFallbackToPdf: () => {
        setToastMessage('Lệnh in trực tiếp bị trình duyệt hạn chế, tự động chuyển sang tải PDF...');
        setTimeout(() => setToastMessage(''), 4000);
      },
    });
  };

  // Capture delivery ticket as PNG image
  const handleCaptureImage = async () => {
    if (!printRef.current) return;
    setIsCapturingImage(true);
    setToastMessage('📸 Đang tạo ảnh phiếu giao hàng lẻ...');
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
      link.download = `PhieuGiaoHangLe_${cleanCustomer}_${deliveryDate}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải file ảnh phiếu giao đợt về máy! Dễ dàng gửi qua Zalo.');
      setTimeout(() => setToastMessage(''), 4000);
    } catch (err) {
      console.error('Lỗi tạo ảnh phiếu giao:', err);
      setToastMessage('❌ Không thể tạo ảnh. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturingImage(false);
    }
  };

  // Format Zalo notification message for partial delivery
  const handleCopyZaloMessage = async () => {
    if (activeBatchItems.length === 0) {
      setToastMessage('⚠️ Vui lòng nhập số lượng giao lớn hơn 0 trước khi copy!');
      setTimeout(() => setToastMessage(''), 2500);
      return;
    }

    const itemsText = activeBatchItems
      .map((o, idx) => {
        const qty = deliverQuantities[o.id] || 0;
        const totalDelivered = (o.deliveredQty || 0) + qty;
        const remaining = Math.max(0, o.orderQty - totalDelivered);
        return `${idx + 1}. [Mã ${o.id}] ${o.productName} (${o.color || ''}, Sz ${o.size || ''})
   • Đợt này giao: ${formatNumber(qty)} cái
   • Đã giao cộng dồn: ${formatNumber(totalDelivered)} / ${formatNumber(o.orderQty)} cái
   • Còn thiếu: ${formatNumber(remaining)} cái
   • Tiền đợt này: ${formatVND(qty * o.unitPrice)}`;
      })
      .join('\n');

    const msg = `🚚 PHIẾU GIAO HÀNG TỪNG ĐỢT (LẺ MẪU) - ${WORKSHOP_INFO.name.toUpperCase()}
Kính gửi Khách sỉ: ${selectedCustomer}
Ngày giao: ${deliveryDate}
------------------------------------------
DANH SÁCH HÀNG GIAO ĐỢT NÀY:
${itemsText}
------------------------------------------
👉 TỔNG SỐ LƯỢNG GIAO ĐỢT NÀY: ${formatNumber(batchTotalQty)} cái
👉 TỔNG THÀNH TIỀN ĐỢT GIAO NÀY: ${formatVND(batchTotalValue)}
${driverName ? `Giao hàng bởi: ${driverName}\n` : ''}${deliveryNote ? `Ghi chú: ${deliveryNote}\n` : ''}
Kính mong Quý khách kiểm đếm và xác nhận!
${WORKSHOP_INFO.name} chân thành cảm ơn.`;

    try {
      await navigator.clipboard.writeText(msg);
      setCopied(true);
      setToastMessage('📋 Đã sao chép nội dung phiếu giao! Bạn có thể dán (Ctrl+V) gửi Zalo.');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4000);
    } catch {
      setToastMessage('⚠️ Không thể chép tự động. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Toast Alert Banner */}
        {toastMessage && (
          <div className="bg-emerald-600 text-white text-xs py-2 px-4 text-center font-medium shadow-inner animate-in fade-in shrink-0 no-print flex items-center justify-center gap-2">
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Top Header Bar */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0 flex-wrap gap-2 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Truck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Quản Lý Giao Hàng Từng Đợt (Xuất Lẻ Nhiều Mẫu)
                <span className="bg-emerald-600 text-white text-[10px] px-2 py-0.5 rounded-full font-mono">
                  Đợt giao {batchTotalQty} cái
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Ghi nhận số lượng thực giao hôm nay cho khách sỉ, tự động tính còn lại & in phiếu
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 no-print-scroll">
          {/* SECTION 1: SELECTION & CONTROLS */}
          <div className="bg-gradient-to-br from-emerald-50/70 via-blue-50/30 to-white rounded-2xl border-2 border-emerald-200 p-4 space-y-3 shadow-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {/* Select Customer */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  1. Khách hàng sỉ nhận hàng:
                </label>
                <select
                  value={selectedCustomer}
                  onChange={(e) => setSelectedCustomer(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500"
                >
                  {customerList.map((c) => (
                    <option key={c} value={c}>
                      {c} ({orders.filter((o) => o.customerName === c).length} mẫu đơn)
                    </option>
                  ))}
                </select>
              </div>

              {/* Delivery Date */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  2. Ngày giao đợt này:
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono font-bold text-slate-900"
                />
              </div>

              {/* Driver / Note */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  3. Người giao / Ghi chú đợt:
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Tài xế Tuấn giao chuyến sáng"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-medium text-slate-900"
                />
              </div>
            </div>

            {/* Quick action buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/60 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFillAllRemaining}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition-colors shadow-2xs"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>Giao toàn bộ còn thiếu</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetQuantities}
                  className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg font-semibold text-[11px] flex items-center gap-1 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                  <span>Đặt lại về 0</span>
                </button>
              </div>

              <div className="text-right font-mono text-xs">
                <span className="text-slate-500">Tổng xuất hôm nay: </span>
                <strong className="text-emerald-700 font-bold text-sm bg-emerald-100 px-2 py-0.5 rounded">
                  {formatNumber(batchTotalQty)} cái
                </strong>
                <span className="mx-2 text-slate-300">|</span>
                <span className="text-slate-500">Thành tiền đợt này: </span>
                <strong className="text-blue-700 font-bold text-sm">
                  {formatVND(batchTotalValue)}
                </strong>
              </div>
            </div>
          </div>

          {/* SECTION 2: ITEMS QUANTITY INPUT TABLE */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                📋 Nhập Số Lượng Giao Hôm Nay Cho Khách ({customerOrders.length} mẫu hàng)
              </h4>
              <span className="text-[11px] text-slate-500 italic">
                (Nhập số lượng giao đợt này vào ô màu xanh lá)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 font-bold text-[11px] uppercase border-b border-slate-200">
                    <th className="py-2.5 px-3 w-16 text-center">Mã Đơn</th>
                    <th className="py-2.5 px-3">Tên Mẫu Sản Phẩm</th>
                    <th className="py-2.5 px-3 text-center">Màu / Size</th>
                    <th className="py-2.5 px-3 text-right">Tổng Đặt</th>
                    <th className="py-2.5 px-3 text-right">Đã Giao Cũ</th>
                    <th className="py-2.5 px-3 text-right font-bold text-amber-700">Còn Thiếu</th>
                    <th className="py-2.5 px-3 text-center bg-emerald-100/80 text-emerald-900 border-x border-emerald-300 w-32">
                      Giao Đợt Này
                    </th>
                    <th className="py-2.5 px-3 text-right">Đơn Giá</th>
                    <th className="py-2.5 px-3 text-right">Thành Tiền Đợt Này</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-medium">
                  {customerOrders.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400 italic">
                        Khách hàng này chưa có đơn hàng nào trong hệ thống.
                      </td>
                    </tr>
                  ) : (
                    customerOrders.map((o) => {
                      const prevDelivered = o.deliveredQty || 0;
                      const remaining = Math.max(0, o.orderQty - prevDelivered);
                      const deliverNow = deliverQuantities[o.id] || 0;
                      const lineSubtotal = deliverNow * o.unitPrice;

                      return (
                        <tr
                          key={o.id}
                          className={`hover:bg-slate-50 transition-colors ${
                            deliverNow > 0 ? 'bg-emerald-50/40' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-700 bg-blue-50/50">
                            {o.id}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{o.productName}</div>
                            <div className="text-[10px] text-slate-500">{o.material || 'Vải'}</div>
                          </td>
                          <td className="py-2.5 px-3 text-center text-[11px]">
                            {o.color || 'Mẫu standard'} / Sz {o.size || 'F'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">
                            {formatNumber(o.orderQty)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                            {formatNumber(prevDelivered)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700">
                            {formatNumber(remaining)}
                          </td>

                          {/* EDITABLE DELIVER THIS TIME FIELD */}
                          <td className="py-2 px-2 text-center bg-emerald-50/80 border-x border-emerald-200">
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={o.orderQty}
                                value={deliverNow === 0 ? '' : deliverNow}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  const safeVal = isNaN(val) ? 0 : Math.max(0, val);
                                  setDeliverQuantities((prev) => ({
                                    ...prev,
                                    [o.id]: safeVal,
                                  }));
                                }}
                                placeholder="0"
                                className="w-16 px-2 py-1 text-center font-mono font-bold text-sm bg-white border border-emerald-400 rounded-lg text-emerald-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-2xs"
                              />
                              <div className="flex flex-col gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustQty(o.id, 1, o.orderQty)}
                                  className="px-1 py-0.2 bg-emerald-200 hover:bg-emerald-300 text-emerald-900 text-[9px] font-bold rounded"
                                >
                                  +1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustQty(o.id, remaining, o.orderQty)}
                                  className="px-1 py-0.2 bg-amber-200 hover:bg-amber-300 text-amber-900 text-[9px] font-bold rounded"
                                  title="Giao hết còn thiếu"
                                >
                                  Hết
                                </button>
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                            {formatVND(o.unitPrice)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {formatVND(lineSubtotal)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                    <td colSpan={3} className="py-2.5 px-3 text-right uppercase">
                      TỔNG CỘNG ĐỢT GIAO NÀY:
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {formatNumber(customerOrders.reduce((sum, o) => sum + o.orderQty, 0))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                      {formatNumber(customerOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                      {formatNumber(customerOrders.reduce((sum, o) => sum + Math.max(0, o.orderQty - (o.deliveredQty || 0)), 0))}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-emerald-800 text-sm bg-emerald-100 border-x border-emerald-300">
                      {formatNumber(batchTotalQty)} cái
                    </td>
                    <td className="py-2.5 px-3"></td>
                    <td className="py-2.5 px-3 text-right font-mono text-blue-800 text-sm">
                      {formatVND(batchTotalValue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* SECTION 3: PRINTABLE TICKET PREVIEW */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 px-0.5">
              <span className="flex items-center gap-1.5 uppercase tracking-wide">
                📄 Xem Trước Phiếu Xuất Kho / Giao Hàng Đợt Lẻ
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                Dùng để in ra cho khách ký nhận hoặc gửi ảnh chụp Zalo
              </span>
            </div>

            <div
              ref={printRef}
              className="p-6 bg-white rounded-2xl border border-slate-300 shadow-sm print-container space-y-4 text-slate-900"
            >
              {/* Header */}
              <div className="flex justify-between items-start border-b-2 border-slate-900 pb-3">
                <div>
                  <h2 className="text-base font-bold uppercase tracking-wide text-slate-900">
                    {WORKSHOP_INFO.brandName}
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Địa chỉ: {WORKSHOP_INFO.address} · Hotline / Zalo: {WORKSHOP_INFO.phone}
                  </p>
                </div>
                <div className="text-right font-mono text-xs">
                  <span className="font-bold block text-slate-900 text-sm">
                    PHIẾU GIAO HÀNG TỪNG ĐỢT
                  </span>
                  <span className="text-slate-500 text-[11px]">
                    Ngày giao: {deliveryDate}
                  </span>
                </div>
              </div>

              {/* Customer info */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs grid grid-cols-2 gap-2">
                <div>
                  <p>Khách hàng nhận: <strong className="text-slate-900 text-sm">{selectedCustomer}</strong></p>
                  <p>Số mẫu giao đợt này: <strong className="font-mono">{activeBatchItems.length} mẫu</strong></p>
                </div>
                <div className="text-right">
                  <p>Tài xế / Người giao: <strong className="text-slate-900">{driverName || 'Nhân viên xưởng'}</strong></p>
                  <p>Tổng SL giao hôm nay: <strong className="font-mono text-emerald-800 text-sm">{formatNumber(batchTotalQty)} cái</strong></p>
                </div>
              </div>

              {/* Batch items table */}
              <table className="w-full text-xs border border-slate-300 border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold text-[10px] uppercase border-b border-slate-300">
                    <th className="py-2 px-2 border-r border-slate-300 text-center w-8">STT</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-center">Mã Đơn</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-left">Tên Mẫu SP</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-center">Quy cách</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Tổng Đặt</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Đã Giao Cũ</th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right font-bold text-emerald-800 bg-emerald-50">
                      Giao Đợt Này
                    </th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right font-bold text-amber-800">
                      Còn Thiếu
                    </th>
                    <th className="py-2 px-2 border-r border-slate-300 text-right">Đơn Giá</th>
                    <th className="py-2 px-2 text-right font-bold">Thành Tiền Đợt Này</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeBatchItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-slate-400 italic">
                        Chưa chọn số lượng giao cho mẫu hàng nào. Vui lòng nhập ở bảng phía trên.
                      </td>
                    </tr>
                  ) : (
                    activeBatchItems.map((o, idx) => {
                      const qty = deliverQuantities[o.id] || 0;
                      const prev = o.deliveredQty || 0;
                      const newTotalDelivered = prev + qty;
                      const rem = Math.max(0, o.orderQty - newTotalDelivered);

                      return (
                        <tr key={o.id}>
                          <td className="py-2 px-2 border-r border-slate-300 text-center font-mono">{idx + 1}</td>
                          <td className="py-2 px-2 border-r border-slate-300 text-center font-mono font-bold text-blue-700">{o.id}</td>
                          <td className="py-2 px-2 border-r border-slate-300 font-bold">{o.productName}</td>
                          <td className="py-2 px-2 border-r border-slate-300 text-center text-[10px]">
                            {o.color || ''} / Sz {o.size || ''}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono">{formatNumber(o.orderQty)}</td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono text-slate-600">{formatNumber(prev)}</td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono font-bold text-emerald-800 bg-emerald-50">
                            {formatNumber(qty)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono font-bold text-amber-800">
                            {formatNumber(rem)}
                          </td>
                          <td className="py-2 px-2 border-r border-slate-300 text-right font-mono">{formatVND(o.unitPrice)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold">{formatVND(qty * o.unitPrice)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                    <td colSpan={6} className="py-2 px-2 text-right uppercase">
                      Cộng tiền đợt giao này:
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-emerald-800 text-sm bg-emerald-100">
                      {formatNumber(batchTotalQty)}
                    </td>
                    <td className="py-2 px-2 border-r border-slate-300"></td>
                    <td className="py-2 px-2 border-r border-slate-300"></td>
                    <td className="py-2 px-2 text-right font-mono text-blue-900 text-sm">
                      {formatVND(batchTotalValue)}
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Signatures */}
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
                  <p className="font-bold text-slate-800 uppercase">Khách sỉ nhận hàng</p>
                  <p className="text-slate-400 italic">(Ký, ghi rõ họ tên)</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Actions Bar */}
        <div className="p-3.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0 no-print">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveBatchDelivery}
              disabled={isSaving || activeBatchItems.length === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-xs transition-colors disabled:opacity-50 flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Đang lưu...' : 'Lưu Đợt Giao Hàng Vào Hệ Thống'}</span>
            </button>

            <button
              type="button"
              onClick={handleCaptureImage}
              disabled={isCapturingImage || activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
            >
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>📸 Chụp ảnh phiếu</span>
            </button>

            <button
              type="button"
              onClick={handleCopyZaloMessage}
              disabled={activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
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
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
              title="Tải biên bản giao hàng dạng file PDF"
            >
              <FileDown className="w-4 h-4" />
              <span>{isExportingPdf ? 'Đang xuất PDF...' : 'Xuất File PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={activeBatchItems.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-slate-800 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>In Phiếu Giao</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
