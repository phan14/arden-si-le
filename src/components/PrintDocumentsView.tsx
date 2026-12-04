import React, { useState, useRef } from 'react';
import { toPng } from 'html-to-image';
import { Printer, ArrowLeft, FileText, CheckCircle2, Camera, Copy, Check, Share2, Scissors, Edit3, Building2, User, FileDown } from 'lucide-react';
import { Order, DeliveryRecord } from '../types/order';
import { formatVND, formatNumber, numberToVietnameseWords, formatDateDDMMYYYY } from '../utils/orderCalculations';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { exportElementToPdf, printElementSafely } from '../utils/printPdfUtils';

interface PrintDocumentsViewProps {
  orders: Order[];
  deliveries?: DeliveryRecord[];
  selectedOrder?: Order | null;
  selectedBatchName?: string | null;
  initialDocType?: 'delivery' | 'vat-batch' | 'deposit' | 'shipping-label' | 'quotation';
  onBackToOrders: () => void;
  onOpenQuotationEditor?: (order?: Order) => void;
}

export const PrintDocumentsView: React.FC<PrintDocumentsViewProps> = ({
  orders,
  deliveries = [],
  selectedOrder,
  selectedBatchName,
  initialDocType = 'delivery',
  onBackToOrders,
  onOpenQuotationEditor,
}) => {
  const docRef = useRef<HTMLDivElement>(null);
  const [docType, setDocType] = useState(initialDocType);
  const [activeOrderId, setActiveOrderId] = useState<string>(selectedOrder ? selectedOrder.id : orders[0]?.id || 'DN1');
  const [activeBatch, setActiveBatch] = useState<string>(selectedBatchName || 'Đợt 1');
  const [boxCountText, setBoxCountText] = useState<string>('Thùng 1 / 1');
  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  // Distinct batches
  const batches = Array.from(new Set(orders.map((o) => o.vatBatch))).sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
    return numA - numB;
  });

  const currentOrder = orders.find((o) => o.id === activeOrderId) || orders[0];
  const latestDelivery = deliveries
    .filter((delivery) => !delivery.isVoided && delivery.orderIds.includes(currentOrder?.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const currentBatchOrders = orders.filter((o) => o.vatBatch === activeBatch);

  if (!currentOrder && docType !== 'vat-batch') {
    return (
      <div className="p-6 text-center text-slate-500 text-sm">
        Không tìm thấy đơn hàng để hiển thị.
      </div>
    );
  }

  const getDocFileName = () => {
    return docType === 'delivery'
      ? `Phieu_Giao_Hang_${currentOrder?.id || 'DN'}`
      : docType === 'vat-batch'
      ? `Bang_Ke_VAT_${activeBatch.replace(/\s+/g, '_')}`
      : docType === 'quotation'
      ? `Bang_Bao_Gia_${currentOrder?.customerName?.replace(/\s+/g, '_') || 'DN'}`
      : `Phieu_Thu_Coc_${currentOrder?.id || 'DN'}`;
  };

  const handlePrint = async () => {
    const fileName = `${getDocFileName()}_${new Date().toISOString().slice(0, 10)}.pdf`;
    await printElementSafely(docRef.current, fileName, (msg) => {
      setToastMessage(msg);
      setTimeout(() => setToastMessage(''), 4500);
    });
  };

  // Direct PDF Export
  const handleExportPdf = async () => {
    if (!docRef.current) return;
    setIsExportingPdf(true);
    setToastMessage('📄 Đang tạo file PDF chứng từ...');
    try {
      const fileName = `${getDocFileName()}_${new Date().toISOString().slice(0, 10)}.pdf`;
      const ok = await exportElementToPdf(docRef.current, fileName);
      if (ok) {
        setToastMessage('✅ Đã tải file PDF chứng từ về máy thành công!');
        setTimeout(() => setToastMessage(''), 4500);
      } else {
        setToastMessage('❌ Không thể tạo file PDF. Vui lòng thử lại.');
        setTimeout(() => setToastMessage(''), 3000);
      }
    } catch (err) {
      console.error('Lỗi xuất PDF chứng từ:', err);
      setToastMessage('❌ Lỗi khi xuất PDF.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Capture document canvas as image PNG using html-to-image
  const handleCaptureImage = async () => {
    if (!docRef.current) return;
    setIsCapturingImage(true);
    setToastMessage('📸 Đang tạo ảnh phiếu chứng từ...');
    try {
      const dataUrl = await toPng(docRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        fontEmbedCSS: '',
        skipFonts: true,
      });

      const link = document.createElement('a');
      const docName =
        docType === 'delivery'
          ? `Phieu_Giao_Hang_${currentOrder?.id || 'DN'}`
          : docType === 'vat-batch'
          ? `Bang_Ke_VAT_${activeBatch.replace(/\s+/g, '_')}`
          : docType === 'quotation'
          ? `Bang_Bao_Gia_${currentOrder?.id || 'DN'}`
          : `Phieu_Thu_Coc_${currentOrder?.id || 'DN'}`;

      link.download = `${docName}_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải ảnh chứng từ về máy! Bạn có thể gửi ảnh này qua Zalo.');
      setTimeout(() => setToastMessage(''), 4500);
    } catch (err) {
      console.error('Lỗi chụp ảnh chứng từ:', err);
      setToastMessage('❌ Không thể tạo ảnh chứng từ. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturingImage(false);
    }
  };

  // Copy Zalo summary text for documents
  const handleCopyZaloMessage = async () => {
    let message = '';
    if (docType === 'delivery' && currentOrder) {
      message = `📦 PHIẾU GIAO HÀNG & XUẤT KHO - ĐƠN ${currentOrder.id}
Khách hàng: ${currentOrder.customerName}
Sản phẩm: ${currentOrder.productName} (${currentOrder.material}, ${currentOrder.color}, Size ${currentOrder.size})
Số lượng giao: ${formatNumber(currentOrder.deliveredQty || currentOrder.orderQty)} cái
Đơn giá: ${formatVND(currentOrder.unitPrice)}
Thành tiền: ${formatVND(currentOrder.actualTotal || currentOrder.estimatedTotal)}
Tổng (+VAT): ${formatVND(currentOrder.totalWithVat)}
Đã cọc: -${formatVND(currentOrder.deposit)}
👉 CÒN LẠI CẦN THANH TOÁN: ${formatVND(currentOrder.remainingDebt)}`;
    } else if (docType === 'vat-batch') {
      const totalRevenue = currentBatchOrders.reduce((sum, o) => sum + (o.actualTotal || 0), 0);
      const totalVat = currentBatchOrders.reduce((sum, o) => sum + (o.vatAmount || 0), 0);
      const totalWithVat = currentBatchOrders.reduce((sum, o) => sum + (o.totalWithVat || 0), 0);
      message = `📊 BẢNG KÊ HÓA ĐƠN VAT - ${activeBatch}
Khách hàng: ${currentBatchOrders[0]?.customerName || 'Khách'}
Số lượng đơn: ${currentBatchOrders.length} đơn
Tổng doanh thu trước thuế: ${formatVND(totalRevenue)}
Tiền thuế VAT: ${formatVND(totalVat)}
👉 TỔNG THANH TOÁN (CÓ VAT): ${formatVND(totalWithVat)}`;
    } else if (docType === 'deposit' && currentOrder) {
      message = `💰 PHIẾU XÁC NHẬN THU CỌC 50% - ĐƠN ${currentOrder.id}
Khách hàng: ${currentOrder.customerName}
Sản phẩm: ${currentOrder.productName} (${formatNumber(currentOrder.orderQty)} cái)
Tổng giá trị dự kiến: ${formatVND(currentOrder.estimatedTotal)}
👉 SỐ TIỀN CỌC 50% ĐÃ THU: ${formatVND(currentOrder.deposit)}
Còn lại thanh toán khi giao: ${formatVND(currentOrder.estimatedTotal - currentOrder.deposit)}`;
    } else if (docType === 'quotation' && currentOrder) {
      message = `📝 BẢNG BÁO GIÁ ĐƠN HÀNG - ĐƠN ${currentOrder.id}
Khách hàng: ${currentOrder.customerName}
Sản phẩm: ${currentOrder.productName}
Số lượng: ${formatNumber(currentOrder.orderQty)} cái
Đơn giá: ${formatVND(currentOrder.unitPrice)}
👉 TỔNG GIÁ TRỊ DỰ KIẾN (+VAT ${((currentOrder.vatRate ?? 0.08) * 100).toFixed(0)}%): ${formatVND(currentOrder.estimatedTotalWithVat ?? currentOrder.totalWithVat)}`;
    }

    let success = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(message);
        success = true;
      } catch {
        success = false;
      }
    }

    if (!success) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = message;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        success = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      setToastMessage('📋 Đã sao chép thông tin phiếu! Dán (Ctrl+V) gửi qua Zalo.');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4500);
    } else {
      setToastMessage('⚠️ Không thể tự động sao chép.');
      setTimeout(() => setToastMessage(''), 3000);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Toast Alert Banner */}
      {toastMessage && (
        <div className="bg-emerald-600 text-white text-xs py-2.5 px-4 rounded-xl text-center font-medium shadow-md animate-in fade-in no-print flex items-center justify-center gap-2">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Control Bar (hidden during printing) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToOrders}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại sổ đơn</span>
          </button>

          {/* Doc Type Selector */}
          <div className="flex items-center bg-slate-100 p-1 rounded-lg text-xs font-medium">
            <button
              onClick={() => setDocType('delivery')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                docType === 'delivery' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Phiếu Giao Hàng
            </button>
            <button
              onClick={() => setDocType('quotation')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                docType === 'quotation' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bảng Báo Giá
            </button>
            <button
              onClick={() => setDocType('vat-batch')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                docType === 'vat-batch' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bảng Kê HĐ VAT
            </button>
            <button
              onClick={() => setDocType('deposit')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                docType === 'deposit' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Phiếu Thu Cọc
            </button>
            <button
              onClick={() => setDocType('shipping-label')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                docType === 'shipping-label' ? 'bg-amber-500 text-white shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              📦 Nhãn Thùng Hàng A5
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Context Selector depending on docType */}
          {docType !== 'vat-batch' ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Chọn đơn:</span>
              <select
                value={activeOrderId}
                onChange={(e) => setActiveOrderId(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white font-mono"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} - {o.customerName} ({o.productName})
                  </option>
                ))}
              </select>
              {docType === 'quotation' && onOpenQuotationEditor && (
                <button
                  type="button"
                  onClick={() => onOpenQuotationEditor(currentOrder)}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                  title="Mở trình soạn thảo bảng báo giá chi tiết, thêm nhiều mẫu mã hoặc nhập khách mới"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Soạn / Thêm Đơn Báo Giá</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Chọn đợt VAT:</span>
              <select
                value={activeBatch}
                onChange={(e) => setActiveBatch(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white font-medium"
              >
                {batches.map((b) => (
                  <option key={b} value={b}>
                    {b} ({orders.filter((o) => o.vatBatch === b).length} đơn)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Screenshot Action Button */}
          <button
            onClick={handleCaptureImage}
            disabled={isCapturingImage}
            className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs disabled:opacity-50"
            title="Chụp & tải về file ảnh PNG của phiếu để gửi cho khách hàng"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{isCapturingImage ? 'Đang chụp...' : 'Chụp / Tải ảnh Phiếu'}</span>
          </button>

          {/* Copy Zalo Action Button */}
          <button
            onClick={handleCopyZaloMessage}
            className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs"
            title="Sao chép tóm tắt phiếu để dán vào Zalo"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Đã chép!' : 'Chép tin Zalo'}</span>
          </button>

          {/* Export PDF Button */}
          <button
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            title="Xuất trực tiếp thành file tài liệu PDF"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{isExportingPdf ? 'Đang tạo PDF...' : 'Xuất file PDF'}</span>
          </button>

          {/* Trigger Print Button */}
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
            title="In tài liệu (hoặc tự động tải PDF nếu trình duyệt chặn hộp thoại in)"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In tài liệu (Ctrl + P)</span>
          </button>
        </div>
      </div>

      {/* Printable Paper Canvas (A4 standard preview) */}
      <div ref={docRef} className="bg-white p-8 sm:p-12 rounded-xl border border-slate-200 shadow-md print-container min-h-[842px] text-slate-900">
        {/* Header of the workshop */}
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4 mb-6">
          <div>
            <h1 className="text-lg font-bold uppercase tracking-wider text-slate-900">
              {WORKSHOP_INFO.name}
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Địa chỉ: {WORKSHOP_INFO.address}
            </p>
            <p className="text-xs text-slate-600">
              Hotline xưởng / Zalo: {WORKSHOP_INFO.phone} · MST: {WORKSHOP_INFO.taxCode}
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs uppercase font-mono tracking-wider text-slate-500 block">Mã chứng từ</span>
            <span className="text-base font-bold font-mono text-slate-900">
              {docType === 'delivery'
                ? `PXK-${currentOrder.id}`
                : docType === 'vat-batch'
                ? `BK-VAT-${activeBatch.replace(/\s+/g, '')}`
                : `PTC-${currentOrder.id}`}
            </span>
            <span className="text-xs text-slate-500 block mt-1">
              Ngày lập: {new Date().toLocaleDateString('vi-VN')}
            </span>
          </div>
        </div>

        {/* DOCUMENT 1: PHIẾU GIAO HÀNG & XUẤT KHO */}
        {docType === 'delivery' && (
          <div className="space-y-6">
            <div className="text-center my-4">
              <h2 className="text-xl font-bold uppercase tracking-wide text-slate-900">
                Phiếu Giao Hàng & Xuất Kho
              </h2>
              <p className="text-xs text-slate-500 italic mt-0.5">
                (Kèm theo đơn hàng sản xuất số {currentOrder.id})
              </p>
            </div>

            {/* Recipient Details */}
            <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
              <div className="space-y-1">
                <p>
                  Khách hàng nhận: <strong className="text-slate-900">{currentOrder.customerName}</strong>
                </p>
                <p>
                  Mã khách hàng: <span className="font-mono">{currentOrder.customerCode}</span>
                </p>
                <p>
                  Ngày bắt đầu sản xuất: <span className="font-mono">{currentOrder.startDate}</span>
                </p>
              </div>
              <div className="space-y-1 text-right">
                <p>
                  Hạn bàn giao hợp đồng: <span className="font-mono font-semibold">{currentOrder.deadline}</span>
                </p>
                <p>
                  Đợt xuất gộp: <span className="font-medium">{currentOrder.vatBatch}</span>
                </p>
                <p>
                  Trạng thái đơn: <strong className="text-emerald-700">{currentOrder.autoStatus}</strong>
                </p>
              </div>
            </div>

            {/* Items Table */}
            <table className="w-full text-xs border border-slate-300 border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-semibold text-[11px] uppercase border-b border-slate-300">
                  <th className="py-2.5 px-3 border-r border-slate-300 text-center w-12">STT</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-left">Tên sản phẩm</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-left">Chất liệu</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-center">Màu / Size</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-right">SL Đặt</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-right">SL Giao Thực Tế</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-right">Đơn giá</th>
                  <th className="py-2.5 px-3 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="py-3 px-3 border-r border-slate-300 text-center font-mono">1</td>
                  <td className="py-3 px-3 border-r border-slate-300 font-semibold">{currentOrder.productName}</td>
                  <td className="py-3 px-3 border-r border-slate-300">{currentOrder.material}</td>
                  <td className="py-3 px-3 border-r border-slate-300 text-center">
                    {currentOrder.color} / Size {currentOrder.size}
                  </td>
                  <td className="py-3 px-3 border-r border-slate-300 text-right font-mono tabular-nums">
                    {formatNumber(currentOrder.orderQty)}
                  </td>
                  <td className="py-3 px-3 border-r border-slate-300 text-right font-mono tabular-nums font-bold text-emerald-800">
                    {formatNumber(currentOrder.deliveredQty || currentOrder.orderQty)}
                  </td>
                  <td className="py-3 px-3 border-r border-slate-300 text-right font-mono tabular-nums">
                    {formatVND(currentOrder.unitPrice)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-bold">
                    {formatVND(currentOrder.actualTotal || currentOrder.estimatedTotal)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-300 text-xs font-semibold">
                  <td colSpan={5} className="py-2 px-3 text-right">
                    Cộng tiền hàng:
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-emerald-800">
                    {formatNumber(currentOrder.deliveredQty || currentOrder.orderQty)}
                  </td>
                  <td className="py-2 px-3 text-right"></td>
                  <td className="py-2 px-3 text-right font-mono">
                    {formatVND(currentOrder.actualTotal || currentOrder.estimatedTotal)}
                  </td>
                </tr>
                <tr className="bg-slate-50 text-xs">
                  <td colSpan={7} className="py-1.5 px-3 text-right font-medium">
                    Thuế suất VAT ({((currentOrder?.vatRate || 0) * 100).toFixed(0)}%):
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono">
                    {formatVND(currentOrder?.vatAmount || 0)}
                  </td>
                </tr>
                <tr className="bg-slate-100 font-bold text-xs border-t border-slate-300">
                  <td colSpan={7} className="py-2.5 px-3 text-right uppercase tracking-wider text-blue-900">
                    Tổng tiền thanh toán (+VAT):
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-blue-900 text-sm">
                    {formatVND(currentOrder?.totalWithVat || 0)}
                  </td>
                </tr>
                <tr className="text-xs">
                  <td colSpan={7} className="py-1.5 px-3 text-right text-slate-600">
                    Tiền cọc đã thu trước (50%):
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono text-slate-800">
                    {formatVND(currentOrder.deposit)}
                  </td>
                </tr>
                <tr className="text-xs font-semibold text-slate-900">
                  <td colSpan={7} className="py-1.5 px-3 text-right">
                    Số tiền cần thanh toán còn lại khi giao:
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono">
                    {formatVND(currentOrder.remainingDebt)}
                  </td>
                </tr>
              </tfoot>
            </table>

            {currentOrder.notes && (
              <p className="text-xs text-slate-600 italic">
                * Ghi chú đơn: {currentOrder.notes}
              </p>
            )}

            {/* Signature Box */}
            <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Người lập phiếu</p>
                <p className="text-slate-400 italic">(Ký, họ tên)</p>
              </div>
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Thủ kho xuất hàng</p>
                <p className="text-slate-400 italic">(Ký, họ tên)</p>
              </div>
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Đại diện khách hàng nhận</p>
                <p className="text-slate-400 italic">(Ký, ghi rõ họ tên)</p>
              </div>
            </div>
          </div>
        )}

        {/* DOCUMENT 2: BẢNG KÊ HÓA ĐƠN VAT XUẤT GỘP */}
        {docType === 'vat-batch' && (
          <div className="space-y-6">
            <div className="text-center my-4">
              <h2 className="text-xl font-bold uppercase tracking-wide text-slate-900">
                Bảng Kê Chi Tiết Đơn Hàng Xuất Hóa Đơn VAT
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Đợt xuất gộp: <strong className="font-semibold text-slate-900">{activeBatch}</strong> · Khách hàng: <strong className="text-slate-900">{currentBatchOrders[0]?.customerName}</strong>
              </p>
            </div>

            <table className="w-full text-xs border border-slate-300 border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-semibold text-[11px] uppercase border-b border-slate-300">
                  <th className="py-2.5 px-2 border-r border-slate-300 text-center w-10">STT</th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-center">Mã đơn</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-left">Tên sản phẩm</th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-center">Chất liệu</th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-right">SL giao</th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-right">Đơn giá</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-right">Doanh thu trước thuế</th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-center">Thuế %</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 text-right">Tiền thuế VAT</th>
                  <th className="py-2.5 px-3 text-right">Tổng thanh toán</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {currentBatchOrders.map((o, idx) => (
                  <tr key={o.id}>
                    <td className="py-2 px-2 border-r border-slate-300 text-center font-mono">{idx + 1}</td>
                    <td className="py-2 px-2 border-r border-slate-300 text-center font-mono font-medium text-blue-700">{o.id}</td>
                    <td className="py-2 px-3 border-r border-slate-300 font-medium">{o.productName}</td>
                    <td className="py-2 px-2 border-r border-slate-300 text-center">{o.material}</td>
                    <td className="py-2 px-2 border-r border-slate-300 text-right font-mono tabular-nums font-semibold">{formatNumber(o.deliveredQty)}</td>
                    <td className="py-2 px-2 border-r border-slate-300 text-right font-mono tabular-nums">{formatVND(o.unitPrice)}</td>
                    <td className="py-2 px-3 border-r border-slate-300 text-right font-mono tabular-nums">{formatVND(o.actualTotal)}</td>
                    <td className="py-2 px-2 border-r border-slate-300 text-center font-mono">{(o.vatRate * 100).toFixed(0)}%</td>
                    <td className="py-2 px-3 border-r border-slate-300 text-right font-mono tabular-nums">{formatVND(o.vatAmount)}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-800">{formatVND(o.totalWithVat)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                  <td colSpan={4} className="py-2.5 px-3 text-right uppercase tracking-wider">
                    Tổng cộng ({currentBatchOrders.length} đơn):
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-800">
                    {formatNumber(currentBatchOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0))}
                  </td>
                  <td className="py-2.5 px-2 border-r border-slate-300"></td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatVND(currentBatchOrders.reduce((sum, o) => sum + (o.actualTotal || 0), 0))}
                  </td>
                  <td className="py-2.5 px-2 border-r border-slate-300"></td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatVND(currentBatchOrders.reduce((sum, o) => sum + (o.vatAmount || 0), 0))}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-900 text-sm">
                    {formatVND(currentBatchOrders.reduce((sum, o) => sum + (o.totalWithVat || 0), 0))}
                  </td>
                </tr>
              </tfoot>
            </table>

            {/* Signature Box */}
            <div className="grid grid-cols-2 gap-8 pt-12 text-center text-xs">
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Kế toán phụ trách hóa đơn</p>
                <p className="text-slate-400 italic">(Ký, họ tên)</p>
              </div>
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Giám đốc xưởng / Chủ cơ sở</p>
                <p className="text-slate-400 italic">(Ký, đóng dấu)</p>
              </div>
            </div>
          </div>
        )}

        {/* DOCUMENT QUOTATION: BẢNG BÁO GIÁ SẢN XUẤT MAY MẶC CHUẨN DOANH NGHIỆP */}
        {docType === 'quotation' && (
          <div className="space-y-6">
            <div className="text-center my-4 space-y-1">
              <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-slate-900">
                BẢNG BÁO GIÁ SẢN XUẤT MAY MẶC
              </h2>
              <p className="text-xs uppercase font-mono text-slate-400 tracking-widest font-semibold">
                GARMENT MANUFACTURING QUOTATION · {WORKSHOP_INFO.name}
              </p>
            </div>

            {/* Recipient Details */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                  Kính gửi / Bên nhận báo giá (Khách hàng):
                </span>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {currentOrder.customerName}
                </h3>
                <p className="text-slate-700">
                  Mã khách hàng: <strong className="font-mono">{currentOrder.customerCode || 'KH'}</strong>
                </p>
                <p className="text-slate-700">
                  Phân loại: <span className="font-semibold">{currentOrder.customerType || 'Khách Sỉ'}</span>
                </p>
              </div>
              <div className="space-y-1.5 sm:text-right">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                  Thông tin Báo Giá & Đơn Hàng:
                </span>
                <p className="text-slate-700">
                  Mã tham chiếu đơn: <strong className="font-mono text-blue-700">{currentOrder.id}</strong>
                </p>
                <p className="text-slate-700">
                  Ngày báo giá: <strong>{new Date().toLocaleDateString('vi-VN')}</strong>
                </p>
                <p className="text-slate-700">
                  Hiệu lực báo giá: <span className="text-amber-800 font-semibold">15 ngày kể từ ngày lập</span>
                </p>
              </div>
            </div>

            {/* Garment Items Table */}
            {(() => {
              // Group all orders for this customer if user wants, or show active order
              const sameCustomerOrders = orders.filter((o) => o.customerName === currentOrder.customerName);
              const displayList = sameCustomerOrders.length > 1 ? sameCustomerOrders : [currentOrder];
              const totalQty = displayList.reduce((sum, o) => sum + (o.orderQty || 0), 0);
              const subtotal = displayList.reduce((sum, o) => sum + (o.estimatedTotal || (o.orderQty * o.unitPrice)), 0);
              const vatRate = currentOrder.vatRate ?? 0.08;
              const vatAmount = Math.round(subtotal * vatRate);
              const grandTotal = subtotal + vatAmount;
              const depositAmount = Math.round(grandTotal * 0.5);

              return (
                <div className="space-y-2">
                  <table className="w-full text-xs border border-slate-300 border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 font-bold text-[11px] uppercase border-b border-slate-300">
                        <th className="py-2.5 px-2 border-r border-slate-300 text-center w-8">STT</th>
                        <th className="py-2.5 px-3 border-r border-slate-300 text-left">Tên sản phẩm & Quy cách may</th>
                        <th className="py-2.5 px-2 border-r border-slate-300 text-center">Chất liệu</th>
                        <th className="py-2.5 px-2 border-r border-slate-300 text-center">Màu / Size</th>
                        <th className="py-2.5 px-2 border-r border-slate-300 text-center w-12">ĐVT</th>
                        <th className="py-2.5 px-2 border-r border-slate-300 text-right w-16">SL đặt</th>
                        <th className="py-2.5 px-3 border-r border-slate-300 text-right w-24">Đơn giá (VNĐ)</th>
                        <th className="py-2.5 px-3 text-right w-28">Thành tiền (VNĐ)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayList.map((o, idx) => (
                        <tr key={o.id} className="text-slate-800">
                          <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono font-medium">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-300">
                            <span className="font-bold text-slate-900 block">{o.productName}</span>
                            {o.notes && (
                              <span className="text-[11px] text-slate-500 italic block mt-0.5">
                                * {o.notes}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 border-r border-slate-300 text-center font-medium">
                            {o.material || '-'}
                          </td>
                          <td className="py-2.5 px-2 border-r border-slate-300 text-center text-slate-600">
                            {o.color} / Sz {o.size}
                          </td>
                          <td className="py-2.5 px-2 border-r border-slate-300 text-center">
                            Cái
                          </td>
                          <td className="py-2.5 px-2 border-r border-slate-300 text-right font-mono font-bold">
                            {formatNumber(o.orderQty)}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono tabular-nums">
                            {formatVND(o.unitPrice)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatVND(o.estimatedTotal || (o.orderQty * o.unitPrice))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 font-bold text-xs border-t-2 border-slate-300">
                        <td colSpan={5} className="py-2 px-3 text-right uppercase tracking-wider text-slate-700">
                          Cộng tiền hàng ({totalQty} cái):
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-800">
                          {formatNumber(totalQty)}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-300"></td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {formatVND(subtotal)}
                        </td>
                      </tr>
                      <tr className="bg-slate-50 text-xs">
                        <td colSpan={7} className="py-1.5 px-3 text-right font-medium text-slate-700">
                          Thuế suất giá trị gia tăng VAT ({(vatRate * 100).toFixed(0)}%):
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono">
                          {formatVND(vatAmount)}
                        </td>
                      </tr>
                      <tr className="bg-slate-100 font-extrabold text-xs border-t-2 border-slate-300">
                        <td colSpan={7} className="py-2.5 px-3 text-right uppercase tracking-wider text-blue-900 text-xs sm:text-sm">
                          TỔNG GIÁ TRỊ THANH TOÁN (+VAT):
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-900 text-sm sm:text-base">
                          {formatVND(grandTotal)}
                        </td>
                      </tr>
                      <tr className="bg-white text-xs italic">
                        <td colSpan={8} className="py-2 px-3 text-right text-slate-600 border-t border-slate-200">
                          * Số tiền viết bằng chữ: <strong className="text-slate-900 font-semibold not-italic">{numberToVietnameseWords(grandTotal)}</strong>
                        </td>
                      </tr>
                      <tr className="bg-blue-50/70 text-xs font-semibold text-blue-900 border-t border-blue-200">
                        <td colSpan={7} className="py-2 px-3 text-right">
                          Số tiền đặt cọc tạm ứng đề nghị (50%):
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-blue-900">
                          {formatVND(depositAmount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })()}

            {/* Commercial Terms & Workshop Commitments */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2">
              <h4 className="font-bold uppercase tracking-wider text-slate-800 text-[11px]">
                ĐIỀU KHOẢN THƯƠNG MẠI & SẢN XUẤT:
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-slate-700 text-[11px] leading-relaxed">
                <li>
                  <strong>Thời gian giao hàng:</strong> May mẫu từ 3 - 5 ngày làm việc. Sản xuất hàng loạt từ 7 - 12 ngày sau khi duyệt mẫu và nhận cọc.
                </li>
                <li>
                  <strong>Chất lượng & Bảo hành:</strong> Đảm bảo đúng chất liệu vải, đúng form dáng mẫu duyệt. Đổi mới 100% đối với sản phẩm lỗi kỹ thuật từ xưởng.
                </li>
                <li>
                  <strong>Giao nhận & Vận chuyển:</strong> Miễn phí giao hàng nội thành TP.HCM hoặc giao ra Chành xe / Bến xe theo chỉ định của Quý khách.
                </li>
                <li>
                  <strong>Thanh toán:</strong> Tạm ứng / Đặt cọc 50% khi xác nhận đặt may. Thanh toán 50% còn lại khi nhận hàng và nghiệm thu.
                </li>
              </ul>

              {/* Bank Account Info for Deposit */}
              <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    THÔNG TIN TÀI KHOẢN NGÂN HÀNG NHẬN CỌC:
                  </span>
                  <p className="text-xs font-bold text-slate-900 mt-0.5">
                    Ngân hàng: {WORKSHOP_INFO.bankName} ({WORKSHOP_INFO.bankCode}) · STK: <span className="font-mono text-blue-700 text-sm">{WORKSHOP_INFO.accNo}</span>
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Chủ tài khoản: <strong>{WORKSHOP_INFO.accHolder}</strong>
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block font-mono">Cú pháp chuyển khoản:</span>
                  <span className="text-xs font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                    Coc BG {currentOrder.id} {currentOrder.customerName}
                  </span>
                </div>
              </div>
            </div>

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-8 text-center text-xs">
              <div className="space-y-20">
                <div>
                  <p className="font-bold text-slate-900 uppercase tracking-wider">
                    ĐẠI DIỆN KHÁCH HÀNG
                  </p>
                  <p className="text-slate-400 italic text-[11px]">(Ký, ghi rõ họ tên)</p>
                </div>
                <p className="text-slate-400 font-medium">
                  {currentOrder.customerName}
                </p>
              </div>

              <div className="space-y-20">
                <div>
                  <p className="font-bold text-slate-900 uppercase tracking-wider">
                    ĐẠI DIỆN XƯỞNG MAY THIÊN ÂN
                  </p>
                  <p className="text-slate-400 italic text-[11px]">(Ký, đóng dấu)</p>
                </div>
                <p className="text-slate-900 font-bold">
                  {WORKSHOP_INFO.rep} ({WORKSHOP_INFO.position})
                </p>
              </div>
            </div>
          </div>
        )}

        {/* DOCUMENT 3: PHIẾU THU CỌC 50% */}
        {docType === 'deposit' && (
          <div className="space-y-6">
            <div className="text-center my-4">
              <h2 className="text-xl font-bold uppercase tracking-wide text-slate-900">
                Phiếu Xác Nhận Đơn Hàng & Thu Cọc 50%
              </h2>
              <p className="text-xs text-slate-500 italic mt-0.5">
                (Mã đặt hàng: {currentOrder.id})
              </p>
            </div>

            <div className="bg-slate-50 p-5 rounded-lg border border-slate-200 text-xs space-y-3">
              <p>Hôm nay, ngày {new Date().toLocaleDateString('vi-VN')}, chúng tôi xác nhận đã nhận tiền cọc cho đơn hàng may mặc:</p>
              <div className="grid grid-cols-2 gap-3 pl-4 border-l-2 border-blue-500 py-1">
                <div>
                  <p>Khách hàng: <strong className="text-slate-900">{currentOrder.customerName}</strong> ({currentOrder.customerCode})</p>
                  <p>Sản phẩm: <strong>{currentOrder.productName}</strong></p>
                  <p>Chất liệu: {currentOrder.material} · Màu: {currentOrder.color} · Size: {currentOrder.size}</p>
                </div>
                <div>
                  <p>Số lượng đặt may: <strong className="font-mono">{formatNumber(currentOrder.orderQty)} cái</strong></p>
                  <p>Đơn giá may: <strong className="font-mono">{formatVND(currentOrder.unitPrice)} / cái</strong></p>
                  <p>Hạn bàn giao dự kiến: <strong className="font-mono text-blue-700">{currentOrder.deadline}</strong></p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between font-semibold text-sm">
                <span>Tổng giá trị đơn hàng dự kiến:</span>
                <span className="font-mono text-slate-900">{formatVND(currentOrder.estimatedTotal)}</span>
              </div>
              <div className="flex items-center justify-between font-bold text-base text-blue-700">
                <span>Số tiền đặt cọc 50% đã thu:</span>
                <span className="font-mono">{formatVND(currentOrder.deposit)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Số tiền còn lại cần thanh toán khi nhận hàng:</span>
                <span className="font-mono font-semibold">{formatVND(currentOrder.estimatedTotal - currentOrder.deposit)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-8 pt-12 text-center text-xs">
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Người thu tiền (Bên xưởng may)</p>
                <p className="text-slate-400 italic">(Ký, họ tên)</p>
              </div>
              <div className="space-y-16">
                <p className="font-semibold text-slate-800 uppercase tracking-wider">Người đặt cọc (Khách hàng)</p>
                <p className="text-slate-400 italic">(Ký, họ tên)</p>
              </div>
            </div>
          </div>
        )}

        {/* DOCUMENT 4: NHÃN THÙNG HÀNG & CHÀNH XE A5 */}
        {docType === 'shipping-label' && (
          <div className="border-4 border-slate-900 p-6 rounded-2xl bg-white space-y-4 max-w-2xl mx-auto shadow-lg">
            {/* Label Header */}
            <div className="border-b-4 border-slate-900 pb-3 flex items-center justify-between">
              <div>
                <span className="bg-slate-900 text-white px-3 py-1 font-mono font-bold text-xs rounded uppercase">
                  {WORKSHOP_INFO.brandName}
                </span>
                <p className="text-[11px] text-slate-600 mt-1 font-medium">
                  SĐT Hotline / Zalo Xưởng: <strong>{WORKSHOP_INFO.phone}</strong>
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                  {currentOrder.id}
                </span>
              </div>
            </div>

            {/* Recipient Section (ULTRA PROMINENT FOR CHÀNH XE & SHIPPER) */}
            <div className="bg-slate-100 p-4 rounded-xl border-2 border-slate-900 space-y-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                🔴 BÊN NHẬN HÀNG (KÝ NHẬN / BẾN XE CHÀNH XE):
              </span>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {currentOrder.customerName}
              </h2>
              <p className="text-sm text-slate-800 font-bold flex items-center gap-2">
                <span>📍 Địa chỉ / Bến xe / Chành:</span>
                <span className="underline decoration-2">{currentOrder.notes || 'Bến xe / Chành xe theo thỏa thuận'}</span>
              </p>
            </div>

            {/* Goods Specifications */}
            <div className="grid grid-cols-2 gap-3 text-xs pt-1">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Tên Mẫu Sản Phẩm</span>
                <strong className="text-sm text-slate-900 block font-bold mt-0.5">{currentOrder.productName}</strong>
                <span className="text-[11px] text-slate-600 block mt-1">
                  Quy cách: {currentOrder.material} · Màu {currentOrder.color} · Sz {currentOrder.size}
                </span>
              </div>

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Tổng Số Lượng Hàng</span>
                  <strong className="text-xl font-extrabold font-mono text-emerald-700">
                    {formatNumber(currentOrder.deliveredQty || currentOrder.orderQty)} CÁI
                  </strong>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500">Nguồn vải:</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                    currentOrder.fabricSource === 'Vải Khách'
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-blue-100 text-blue-900 border border-blue-300'
                  }`}>
                    {currentOrder.fabricSource || 'Vải Khách'}
                  </span>
                </div>
              </div>
            </div>

            {/* Box Count & Notes */}
            <div className="pt-2 border-t-2 border-dashed border-slate-300 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Đánh số thùng:</span>
                <input
                  type="text"
                  value={boxCountText}
                  onChange={(e) => setBoxCountText(e.target.value)}
                  className="px-2.5 py-1 bg-slate-100 border border-slate-300 rounded font-mono font-bold text-slate-900 w-28 text-center text-xs"
                />
              </div>

              <div className="text-right">
                <span className="text-[11px] font-bold text-slate-500 block">Ngày giao: {latestDelivery ? formatDateDDMMYYYY(latestDelivery.deliveryDate) : 'Chưa lập phiếu giao'}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
