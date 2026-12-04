import React, { useState, useMemo, useRef } from 'react';
import { toPng } from 'html-to-image';
import {
  X,
  Printer,
  Copy,
  Check,
  Building2,
  Receipt,
  Share2,
  Calendar,
  Camera,
  Search,
  Filter,
  CheckSquare,
  Square,
  ListFilter,
  FileCheck2,
  FileDown,
  Banknote,
} from 'lucide-react';
import { Order, DeliveryRecord } from '../types/order';
import { formatVND, formatNumber } from '../utils/orderCalculations';
import { exportElementToPdf, printElementSafely } from '../utils/printPdfUtils';
import {
  getSavedBankInfo,
  saveBankInfo,
  subscribeBankInfo,
} from '../services/googleSheetsService';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { PaginationBar, paginateItems } from './PaginationBar';

interface SimpleBillModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  deliveries?: DeliveryRecord[];
  initialSelectedOrder?: Order | null;
  customerName?: string;
  onQuickConfirmPayment?: (ordersToSettle: Order[]) => void;
}

const POPULAR_BANKS = [
  { code: 'MB', name: 'MBBank (NHTM CP Quân Đội)' },
  { code: 'VCB', name: 'Vietcombank (VCB)' },
  { code: 'TCB', name: 'Techcombank (TCB)' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'CTG', name: 'VietinBank' },
  { code: 'VBA', name: 'Agribank' },
  { code: 'TPB', name: 'TPBank' },
  { code: 'VPB', name: 'VPBank' },
  { code: 'ACB', name: 'ACB' },
  { code: 'STB', name: 'Sacombank' },
  { code: 'HDB', name: 'HDBank' },
  { code: 'VIB', name: 'VIB' },
  { code: 'LPB', name: 'LPBank' },
  { code: 'MSB', name: 'MSB' },
  { code: 'OCB', name: 'OCB' },
  { code: 'SHB', name: 'SHB' },
  { code: 'SEAB', name: 'SeABank' },
];

export const SimpleBillModal: React.FC<SimpleBillModalProps> = ({
  isOpen,
  onClose,
  orders,
  deliveries = [],
  initialSelectedOrder,
  customerName,
  onQuickConfirmPayment,
}) => {
  const billRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Customer Filter in Modal
  const [filterCustomer, setFilterCustomer] = useState<string>(customerName || 'ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Initial order IDs selection - select ALL orders for customer by default
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>(() => {
    if (initialSelectedOrder) return [initialSelectedOrder.id];
    if (customerName) {
      const custOrders = orders.filter((o) => o.customerName === customerName);
      return custOrders.map((o) => o.id);
    }
    return orders.length > 0 ? [orders[orders.length - 1].id] : [];
  });

  const includeVat = true; // Receipt follows the saved dispatch, never changes tax itself.
  const [bankInfo, setBankInfo] = useState<{
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    qrImageUrl?: string;
  }>(() => getSavedBankInfo());

  const [isEditingBank, setIsEditingBank] = useState(() => bankInfo.accountNumber === '0988889999');
  const [copied, setCopied] = useState(false);
  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPageSize, setOrdersPageSize] = useState<number>(10);

  React.useEffect(() => {
    setOrdersPage(1);
  }, [filterCustomer, searchQuery]);

  // Subscribe to cloud real-time bank settings
  React.useEffect(() => {
    const unsubscribe = subscribeBankInfo((cloudBank) => {
      setBankInfo(cloudBank);
    });
    return () => unsubscribe();
  }, []);

  // Sync when initial order or customerName changes
  React.useEffect(() => {
    if (initialSelectedOrder) {
      setSelectedOrderIds([initialSelectedOrder.id]);
      if (initialSelectedOrder.customerName) {
        setFilterCustomer(initialSelectedOrder.customerName);
      }
    } else if (customerName) {
      const custOrders = orders.filter((o) => o.customerName === customerName);
      if (custOrders.length > 0) {
        setSelectedOrderIds(custOrders.map((o) => o.id));
      }
      setFilterCustomer(customerName);
    }
  }, [initialSelectedOrder, customerName, orders]);

  // Unique customers list
  const uniqueCustomers = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.customerName) set.add(o.customerName);
    });
    return Array.from(set);
  }, [orders]);

  // Filtered orders available for selection
  const availableOrdersForSelection = useMemo(() => {
    return orders.filter((o) => {
      const q = searchQuery.trim().toLowerCase();
      const matchQ =
        !q ||
        o.id.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.material && o.material.toLowerCase().includes(q));

      // If user enters a search query (e.g. "DN56"), bypass customer filter so the order is NEVER hidden!
      const matchCust = q ? true : (filterCustomer === 'ALL' || o.customerName === filterCustomer);
      return matchCust && matchQ;
    });
  }, [orders, filterCustomer, searchQuery]);

  // Selected orders list ordered by order code number
  const selectedOrders = useMemo(() => {
    const list = orders.filter((o) => selectedOrderIds.includes(o.id));
    return list.sort((a, b) => {
      const numA = parseInt(a.id.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.id.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });
  }, [orders, selectedOrderIds]);

  const primaryCustomer = selectedOrders[0]?.customerName || (filterCustomer !== 'ALL' ? filterCustomer : 'Khách hàng');

  // Multi-select actions
  const handleSelectAllFiltered = () => {
    const filteredIds = availableOrdersForSelection.map((o) => o.id);
    const combined = Array.from(new Set([...selectedOrderIds, ...filteredIds]));
    setSelectedOrderIds(combined);
  };

  const handleDeselectAllFiltered = () => {
    const filteredIds = new Set(availableOrdersForSelection.map((o) => o.id));
    setSelectedOrderIds(selectedOrderIds.filter((id) => !filteredIds.has(id)));
  };

  const handleSelectUnpaidOnly = () => {
    const unpaidIds = availableOrdersForSelection
      .filter((o) => {
        const remaining = o.remainingDebt ?? 0;
        return remaining > 0 || o.inputStatus !== 'Hoàn thành';
      })
      .map((o) => o.id);
    setSelectedOrderIds(unpaidIds.length > 0 ? unpaidIds : availableOrdersForSelection.map((o) => o.id));
  };

  // Calculate bill totals
  const billSummary = useMemo(() => {
    let totalQty = 0;
    let subtotal = 0;
    let totalVat = 0;
    let deposit = 0;

    selectedOrders.forEach((o) => {
      const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
      totalQty += qty;
      const amount = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
      subtotal += amount;
      const orderVat =
        o.deliveredQty > 0
          ? o.vatAmount || 0
          : 0;
      totalVat += orderVat;
      deposit += Number(o.paidAmount ?? o.deposit ?? 0);
    });

    const vatAmount = includeVat ? totalVat : 0;
    const grandTotal = subtotal + vatAmount;
    const amountToPay = Math.max(0, grandTotal - deposit);

    return {
      totalQty,
      subtotal,
      vatAmount,
      grandTotal,
      deposit,
      amountToPay,
    };
  }, [selectedOrders, includeVat]);

  const receiptVatRates = Array.from(new Set(selectedOrders.flatMap((order) => {
    if (!order.deliveredQty || !order.vatAmount) return [];
    const lines = deliveries.filter((delivery) => !delivery.isVoided).flatMap((delivery) => delivery.items)
      .filter((item) => item.orderId === order.id && item.vatRate > 0);
    return lines.length ? lines.map((item) => `${Number((item.vatRate * 100).toFixed(2))}%`)
      : order.deliveryVatAmount === undefined ? [`${Number((order.vatRate * 100).toFixed(2))}%`] : ['theo phiếu giao'];
  }))).join(', ');

  if (!isOpen) return null;

  const handleSaveBankInfo = () => {
    saveBankInfo(bankInfo);
    setIsEditingBank(false);
    setToastMessage('✅ Đã lưu và đồng bộ STK ngân hàng thành công trên toàn xưởng!');
    setTimeout(() => setToastMessage(''), 3500);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const result = evt.target?.result as string;
        if (result) {
          const updated = { ...bankInfo, qrImageUrl: result };
          setBankInfo(updated);
          saveBankInfo(updated);
          setToastMessage('✅ Đã tải lên ảnh QR ngân hàng riêng của xưởng thành công!');
          setTimeout(() => setToastMessage(''), 3500);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePrint = async () => {
    const cleanCustomer = primaryCustomer.replace(/[^a-zA-Z0-9]/g, '_');
    const codes = selectedOrders.map((o) => o.id).slice(0, 3).join('_');
    await printElementSafely(
      billRef.current,
      `PhieuThu_${cleanCustomer}_${codes}_${new Date().toISOString().slice(0, 10)}.pdf`,
      (msg) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(''), 4000);
      }
    );
  };

  // Export bill directly as standard PDF document
  const handleExportPdf = async () => {
    if (!billRef.current) return;
    setIsExportingPdf(true);
    setToastMessage('📄 Đang tạo file PDF phiếu thu thanh toán...');
    try {
      const cleanCustomer = primaryCustomer.replace(/[^a-zA-Z0-9]/g, '_');
      const codes = selectedOrders.map((o) => o.id).slice(0, 3).join('_');
      const fileName = `PhieuThu_${cleanCustomer}_${codes}_${new Date().toISOString().slice(0, 10)}.pdf`;
      const ok = await exportElementToPdf(billRef.current, fileName);
      if (ok) {
        setToastMessage('✅ Đã tải file PDF phiếu thanh toán về máy!');
        setTimeout(() => setToastMessage(''), 4500);
      } else {
        setToastMessage('❌ Không thể tạo file PDF. Vui lòng thử lại.');
        setTimeout(() => setToastMessage(''), 3000);
      }
    } catch (err) {
      console.error('Lỗi xuất PDF phiếu thu:', err);
      setToastMessage('❌ Lỗi khi xuất PDF.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Capture bill preview element as image PNG
  const handleCaptureImage = async () => {
    if (!billRef.current) return;
    setIsCapturingImage(true);
    setToastMessage('📸 Đang tạo ảnh phiếu thu...');
    try {
      const dataUrl = await toPng(billRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        fontEmbedCSS: '',
        skipFonts: true,
      });

      const link = document.createElement('a');
      const cleanCustomer = primaryCustomer.replace(/[^a-zA-Z0-9]/g, '_');
      const codes = selectedOrders.map((o) => o.id).slice(0, 3).join('_');
      link.download = `PhieuThu_${cleanCustomer}_${codes}_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải ảnh phiếu thu về máy! Bạn có thể gửi ngay qua Zalo.');
      setTimeout(() => setToastMessage(''), 4500);
    } catch (err) {
      console.error('Lỗi chụp ảnh phiếu thu:', err);
      setToastMessage('❌ Không thể tạo ảnh phiếu thu. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturingImage(false);
    }
  };

  // Generate clean text message for Zalo / SMS
  const generateZaloMessage = () => {
    const orderCodes = selectedOrders.map((o) => o.id).join(', ');
    const itemsText = selectedOrders
      .map((o, idx) => {
        const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
        const total = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
        return `${idx + 1}. [Mã ${o.id}] ${o.productName} (${o.material}, ${o.color}, sz ${o.size}) - SL: ${formatNumber(
          qty
        )} cái x ${formatVND(o.unitPrice)} = ${formatVND(total)}`;
      })
      .join('\n');

    return `🧾 BILL THANH TOÁN TỔNG HỢP (${selectedOrders.length} ĐƠN HÀNG)
Kính gửi Quý khách: ${primaryCustomer}
Danh sách mã đơn: ${orderCodes}
Ngày lập bill: ${new Date().toLocaleDateString('vi-VN')}
------------------------------------------
Chi tiết các đơn hàng:
${itemsText}
------------------------------------------
Cộng tiền hàng (${selectedOrders.length} đơn): ${formatVND(billSummary.subtotal)}${
      includeVat ? `\nThuế VAT ${receiptVatRates ? `(${receiptVatRates})` : '(không cộng)'}: ${formatVND(billSummary.vatAmount)}` : ''
    }
Tổng cộng: ${formatVND(billSummary.grandTotal)}
${billSummary.deposit > 0 ? `Đã cọc trước: -${formatVND(billSummary.deposit)}\n` : ''}👉 CÒN LẠI CẦN THANH TOÁN: ${formatVND(billSummary.amountToPay)}
------------------------------------------
Thông tin chuyển khoản xưởng:
- Ngân hàng: ${bankInfo.bankName}
- Số tài khoản: ${bankInfo.accountNumber}
- Chủ tài khoản: ${bankInfo.accountHolder}
- Nội dung CK: THANH TOAN ${orderCodes}

Xưởng May Thời Trang Thiên Ân xin chân thành cảm ơn Quý khách!`;
  };

  const handleCopyZalo = async () => {
    const text = generateZaloMessage();
    let success = false;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        success = true;
      } catch {
        success = false;
      }
    }

    if (!success) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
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
      setToastMessage('📋 Đã sao chép nội dung bill! Bạn có thể dán (Ctrl+V) gửi qua Zalo.');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4500);
    } else {
      setToastMessage('⚠️ Không thể tự động sao chép. Vui lòng kiểm tra lại quyền bộ nhớ tạm.');
      setTimeout(() => setToastMessage(''), 4000);
    }
  };

  // Format VietQR transfer notes safely (max 45 chars for VietQR API)
  const formatVietQrInfo = (orderIds: string[]): string => {
    if (orderIds.length === 0) return 'THANH TOAN DON HANG';
    const joint = orderIds.join(' ');
    const fullStr = `THANH TOAN ${joint}`;
    if (fullStr.length <= 45) return fullStr;
    return `TT ${orderIds.length} DON ${orderIds.slice(0, 3).join(' ')}...`;
  };

  const getVietQrBankCode = (inputBank: string): string => {
    if (!inputBank) return 'MB';
    const clean = inputBank.trim().toUpperCase();
    if (clean.includes('MB')) return 'MB';
    if (clean.includes('VIETCOMBANK') || clean.includes('VCB')) return 'VCB';
    if (clean.includes('TECHCOMBANK') || clean.includes('TCB')) return 'TCB';
    if (clean.includes('BIDV')) return 'BIDV';
    if (clean.includes('VIETIN') || clean.includes('CTG')) return 'CTG';
    if (clean.includes('AGRI') || clean.includes('VBA')) return 'VBA';
    if (clean.includes('TPB')) return 'TPB';
    if (clean.includes('VPB')) return 'VPB';
    if (clean.includes('ACB')) return 'ACB';
    if (clean.includes('SACOM') || clean.includes('STB')) return 'STB';
    if (clean.includes('HDB')) return 'HDB';
    if (clean.includes('VIB')) return 'VIB';
    if (clean.includes('LPB') || clean.includes('LIENVIET')) return 'LPB';
    if (clean.includes('MSB')) return 'MSB';
    if (clean.includes('OCB')) return 'OCB';
    if (clean.includes('SHB')) return 'SHB';
    if (clean.includes('SEAB')) return 'SEAB';
    return clean.replace(/[^A-Z0-9]/g, '') || 'MB';
  };

  const cleanBankCode = getVietQrBankCode(bankInfo.bankName);
  const cleanAccNo = (bankInfo.accountNumber || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  const qrTransferMemo = formatVietQrInfo(selectedOrders.map((o) => o.id));
  const vietQrUrl = `https://img.vietqr.io/image/${cleanBankCode}-${cleanAccNo}-compact.png?amount=${billSummary.amountToPay}&addInfo=${encodeURIComponent(
    qrTransferMemo
  )}&accountName=${encodeURIComponent(bankInfo.accountHolder || 'CTY TNHH THOI TRANG THIEN AN')}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Toast Alert Banner */}
        {toastMessage && (
          <div className="bg-emerald-600 text-white text-xs py-2 px-4 text-center font-medium shadow-inner animate-in fade-in shrink-0 no-print flex items-center justify-center gap-2">
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Top Control Bar (Fixed Header - No Print) */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0 flex-wrap gap-2 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-blue-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Xuất Bill Thanh Toán Đơn Hàng
                <span className="bg-blue-600 text-white text-[10px] px-2 py-0.5 rounded-full font-mono">
                  Gộp {selectedOrders.length} đơn
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">Gửi trực tiếp cho khách hàng qua Zalo, gửi hình ảnh hoặc in phiếu thu</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleCaptureImage}
              disabled={isCapturingImage || selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium transition-colors shadow-xs disabled:opacity-50"
              title="Chụp và tải về file ảnh PNG của phiếu thu để gửi cho khách"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{isCapturingImage ? 'Đang chụp...' : 'Chụp ảnh Bill'}</span>
            </button>

            <button
              onClick={handleCopyZalo}
              disabled={selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition-colors shadow-xs disabled:opacity-50"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Đã chép!' : 'Chép tin Zalo'}</span>
            </button>

            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf || selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-medium transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
              title="Xuất phiếu thu trực tiếp ra file PDF"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'Đang tạo PDF...' : 'Xuất PDF'}</span>
            </button>

            <button
              onClick={handlePrint}
              disabled={selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
              title="In trực tiếp phiếu thu (Ctrl + P)"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In bill</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Warning STK Banner (No Print) */}
        {bankInfo.accountNumber === '0988889999' && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between text-xs text-amber-900 shrink-0 no-print flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded text-[10px] uppercase shrink-0">Lưu ý mã VietQR</span>
              <span className="text-[11px]">Mã QR mẫu đang dùng STK thử nghiệm (0988889999). Đổi sang STK ngân hàng THẬT để nhận tiền trực tiếp!</span>
            </div>
            <button
              onClick={() => setIsEditingBank(true)}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded text-[11px] transition-colors shrink-0 shadow-xs"
            >
              Nhập STK thật
            </button>
          </div>
        )}

        {/* Scrollable Main Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 no-print-scroll">
          {/* SECTION 1: PROMINENT ORDER SELECTION CARD */}
          <div className="bg-gradient-to-br from-blue-50/70 via-indigo-50/30 to-white rounded-2xl border-2 border-blue-200 p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-600 text-white rounded-lg font-bold text-xs">
                  1
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
                    📋 Bảng Chọn Mã Đơn Hàng Xuất Bill
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Tick chọn hoặc bỏ chọn từng đơn hàng lẻ bên dưới để đưa vào phiếu thanh toán
                  </p>
                </div>
              </div>

              <div className="text-xs font-bold text-slate-800 bg-blue-100/90 text-blue-900 px-3 py-1 rounded-full border border-blue-200 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-blue-700" />
                <span>Đã chọn <strong className="text-blue-700 font-mono text-sm">{selectedOrders.length}</strong> / {orders.length} đơn</span>
              </div>
            </div>

            {/* Filter Controls Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {/* Filter by Customer */}
              <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
                <select
                  value={filterCustomer}
                  onChange={(e) => {
                    const newCust = e.target.value;
                    setFilterCustomer(newCust);
                    if (newCust !== 'ALL') {
                      const custOrders = orders.filter((o) => o.customerName === newCust);
                      setSelectedOrderIds(custOrders.map((o) => o.id));
                    }
                  }}
                  className="w-full bg-transparent font-semibold text-slate-800 focus:outline-none text-xs"
                >
                  <option value="ALL">-- Tất cả khách hàng ({uniqueCustomers.length}) --</option>
                  {uniqueCustomers.map((c) => (
                    <option key={c} value={c}>
                      {c} ({orders.filter((o) => o.customerName === c).length} đơn)
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick Search */}
              <div className="relative bg-white rounded-xl border border-slate-200">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Tìm mã đơn (DN...), sản phẩm..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 bg-transparent text-xs focus:outline-none font-medium"
                />
              </div>

              {/* VAT Checkbox & Config STK */}
              <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
                <span className="text-xs text-slate-600">VAT theo yêu cầu đã chọn lúc giao hàng. Đặt hàng / thu cọc chưa cộng VAT.</span>

                <button
                  type="button"
                  onClick={() => setIsEditingBank(!isEditingBank)}
                  className="text-blue-600 hover:text-blue-800 font-bold text-[11px] flex items-center gap-1"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Sửa STK</span>
                </button>
              </div>
            </div>

            {/* Quick Multi-Select Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 shadow-2xs transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Chọn tất cả ({availableOrdersForSelection.length} đơn)</span>
                </button>

                <button
                  type="button"
                  onClick={handleSelectUnpaidOnly}
                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 shadow-2xs transition-colors"
                  title="Chỉ tick chọn các đơn còn công nợ chưa thu tiền"
                >
                  <ListFilter className="w-3.5 h-3.5" />
                  <span>Chọn đơn chưa thanh toán</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeselectAllFiltered}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg font-semibold text-[11px] flex items-center gap-1 transition-colors"
                >
                  <Square className="w-3.5 h-3.5 text-slate-400" />
                  <span>Bỏ chọn hết</span>
                </button>
              </div>
            </div>

            {/* Individual Checkbox Grid for Every Order */}
            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between text-[11px] text-slate-600 px-0.5">
                <span className="font-semibold text-slate-700">
                  Danh sách đơn hàng (Bấm tick để chọn/bỏ chọn từng đơn):
                </span>
                {selectedOrderIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDeselectAllFiltered}
                    className="text-rose-600 hover:underline text-[11px] font-bold"
                  >
                    Bỏ chọn tất cả
                  </button>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-300 shadow-inner overflow-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-2">
                  {availableOrdersForSelection.length === 0 ? (
                    <p className="col-span-2 text-[11px] text-slate-400 italic py-4 text-center">
                      Không tìm thấy đơn hàng nào phù hợp với từ khóa hoặc bộ lọc khách hàng.
                    </p>
                  ) : (
                    paginateItems(availableOrdersForSelection, ordersPage, ordersPageSize).pagedItems.map((o) => {
                      const isChecked = selectedOrderIds.includes(o.id);
                      const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
                      const total = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;

                      return (
                        <label
                          key={o.id}
                          className={`flex items-start gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition-all select-none ${
                            isChecked
                              ? 'bg-blue-50/90 border-blue-500 shadow-2xs ring-2 ring-blue-500/20'
                              : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              if (isChecked) {
                                setSelectedOrderIds(selectedOrderIds.filter((id) => id !== o.id));
                              } else {
                                setSelectedOrderIds([...selectedOrderIds, o.id]);
                              }
                            }}
                            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0 cursor-pointer w-4 h-4"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-bold text-blue-700 text-[11px] bg-blue-100/90 px-1.5 py-0.2 rounded border border-blue-200">
                                {o.id}
                              </span>
                              <span className="font-mono font-bold text-slate-900 text-[11px]">
                                {formatVND(total)}
                              </span>
                            </div>
                            <p className="font-bold text-slate-800 text-[11px] truncate mt-0.5">
                              {o.productName}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5">
                              <span className="truncate max-w-[110px] font-semibold text-slate-700">{o.customerName}</span>
                              <span>SL: {formatNumber(qty)} cái</span>
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
                {availableOrdersForSelection.length > 10 && (
                  <PaginationBar
                    compact
                    totalItems={availableOrdersForSelection.length}
                    currentPage={paginateItems(availableOrdersForSelection, ordersPage, ordersPageSize).validPage}
                    pageSize={ordersPageSize}
                    onPageChange={setOrdersPage}
                    onPageSizeChange={(size) => {
                      setOrdersPageSize(size);
                      setOrdersPage(1);
                    }}
                    itemLabel="đơn hàng"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Bank Edit Accordion (No Print) */}
          {isEditingBank && (
            <div className="p-4 bg-blue-50/90 border border-blue-200 rounded-2xl space-y-3 text-xs no-print animate-in fade-in">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                    1. Ngân hàng nhận tiền
                  </label>
                  <select
                    value={bankInfo.bankName}
                    onChange={(e) => setBankInfo({ ...bankInfo, bankName: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
                  >
                    {POPULAR_BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.name}
                      </option>
                    ))}
                    {!POPULAR_BANKS.some((b) => b.code === bankInfo.bankName) && (
                      <option value={bankInfo.bankName}>{bankInfo.bankName}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                    2. Số tài khoản THẬT nhận tiền
                  </label>
                  <input
                    type="text"
                    value={bankInfo.accountNumber}
                    onChange={(e) => setBankInfo({ ...bankInfo, accountNumber: e.target.value.trim() })}
                    placeholder="Nhập STK thật của xưởng..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-mono font-bold text-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                    3. Tên chủ tài khoản
                  </label>
                  <input
                    type="text"
                    value={bankInfo.accountHolder}
                    onChange={(e) => setBankInfo({ ...bankInfo, accountHolder: e.target.value.toUpperCase() })}
                    placeholder="NGUYEN VAN A"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs font-semibold uppercase"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-blue-200/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileUpload}
                    accept="image/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 bg-white border border-blue-300 hover:bg-blue-100 text-blue-800 rounded-lg font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
                  >
                    <Camera className="w-3.5 h-3.5 text-blue-600" />
                    <span>{bankInfo.qrImageUrl ? '📷 Đã tải ảnh QR riêng (Bấm để đổi)' : '📷 Hoặc tải lên file ảnh mã QR riêng'}</span>
                  </button>

                  {bankInfo.qrImageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...bankInfo, qrImageUrl: undefined };
                        setBankInfo(updated);
                        saveBankInfo(updated);
                      }}
                      className="text-rose-600 hover:underline text-[11px] font-medium"
                    >
                      Xóa ảnh tải lên (Dùng VietQR)
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSaveBankInfo}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs text-xs transition-colors"
                >
                  Lưu & Đồng Bộ STK
                </button>
              </div>
            </div>
          )}

          {/* SECTION 2: PRINTABLE BILL PREVIEW CONTAINER */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 px-0.5">
              <span className="flex items-center gap-1.5 uppercase tracking-wide">
                🧾 2. Xem Trước Phiếu Thu / Bill In ({selectedOrders.length} đơn)
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                Nội dung hiển thị bên dưới sẽ được in hoặc lưu thành ảnh gửi Zalo
              </span>
            </div>

            <div
              ref={billRef}
              className="p-5 sm:p-7 bg-white rounded-2xl border border-slate-300 shadow-sm print-container space-y-4 text-slate-900"
            >
              {/* Bill Top Header */}
              <div className="text-center border-b border-dashed border-slate-300 pb-3.5">
                <h2 className="text-lg font-bold tracking-tight uppercase text-slate-900">
                  {WORKSHOP_INFO.brandName}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Chuyên may gia công thời trang · Đ/c: {WORKSHOP_INFO.address} · Hotline / Zalo: {WORKSHOP_INFO.phone}
                </p>
                <div className="inline-block mt-2 px-3 py-1 bg-slate-100 rounded-full font-bold text-xs uppercase tracking-wider text-slate-800">
                  PHIẾU TÍNH TIỀN & THANH TOÁN GỘP
                </div>
              </div>

              {/* Customer & Bill Metadata */}
              <div className="flex justify-between items-start text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 gap-3">
                <div className="space-y-1 min-w-0">
                  <p>
                    Khách hàng: <strong className="text-slate-900 text-sm">{primaryCustomer}</strong>
                  </p>
                  <p className="leading-relaxed">
                    Mã các đơn hàng ({selectedOrders.length} đơn):{' '}
                    <strong className="font-mono text-blue-700 break-words font-bold">
                      {selectedOrders.map((o) => o.id).join(', ')}
                    </strong>
                  </p>
                </div>
                <div className="space-y-1 text-right shrink-0">
                  <p className="flex items-center justify-end gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>Ngày lập: {new Date().toLocaleDateString('vi-VN')}</span>
                  </p>
                  <p>
                    Số lượng đơn: <strong className="font-mono font-bold text-slate-900">{selectedOrders.length}</strong> đơn
                  </p>
                </div>
              </div>

              {/* Table displaying multiple orders */}
              {selectedOrders.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs italic border border-dashed rounded-xl">
                  Chưa chọn đơn hàng nào. Vui lòng tick chọn ít nhất 1 mã đơn ở Bảng Chọn phía trên.
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-slate-800 font-bold text-[11px] uppercase bg-slate-50">
                      <th className="py-2 px-2 text-center w-16">Mã đơn</th>
                      <th className="py-2 text-left">Sản phẩm / Quy cách</th>
                      <th className="py-2 text-right px-2">SL</th>
                      <th className="py-2 text-right px-2">Đơn giá</th>
                      <th className="py-2 text-right pr-2">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedOrders.map((o) => {
                      const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
                      const total = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
                      return (
                        <tr key={o.id} className="py-2 hover:bg-slate-50/50 transition-colors">
                          <td className="py-2 px-2 text-center font-mono font-bold text-blue-700 bg-blue-50/40 rounded-md">
                            {o.id}
                          </td>
                          <td className="py-2 pl-2 pr-2">
                            <div className="font-bold text-slate-900">{o.productName}</div>
                            <div className="text-[10px] text-slate-500 flex flex-wrap gap-x-2 mt-0.5">
                              <span>{o.material || 'Vải KATE'}</span>
                              <span>• Màu {o.color || 'Đen'}</span>
                              <span>• Size {o.size || '1,2'}</span>
                              {o.deliveredQty > 0 && o.deliveredQty !== o.orderQty && (
                                <span className="text-amber-700 font-semibold">(Giao thực tế {o.deliveredQty}/{o.orderQty})</span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-slate-800">
                            {formatNumber(qty)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                            {formatVND(o.unitPrice)}
                          </td>
                          <td className="py-2 text-right pr-2 font-mono tabular-nums font-bold text-slate-900">
                            {formatVND(total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    {/* Financial Calculation summary */}
                    <tr className="border-t border-slate-300 text-xs">
                      <td colSpan={2} className="pt-2.5 text-slate-600 font-medium">
                        Tổng số lượng sản phẩm ({selectedOrders.length} đơn):
                      </td>
                      <td colSpan={3} className="pt-2.5 text-right font-mono font-bold text-slate-900 pr-2">
                        {formatNumber(billSummary.totalQty)} cái
                      </td>
                    </tr>
                    <tr className="text-xs">
                      <td colSpan={2} className="py-0.5 text-slate-600 font-medium">
                        Cộng tiền hàng:
                      </td>
                      <td colSpan={3} className="py-0.5 text-right font-mono text-slate-800 pr-2">
                        {formatVND(billSummary.subtotal)}
                      </td>
                    </tr>
                    {includeVat && (
                      <tr className="text-xs">
                        <td colSpan={2} className="py-0.5 text-slate-600 font-medium">
                          Thuế VAT {receiptVatRates ? `(${receiptVatRates})` : '(không cộng)'}:
                        </td>
                        <td colSpan={3} className="py-0.5 text-right font-mono text-slate-700 pr-2">
                          {formatVND(billSummary.vatAmount)}
                        </td>
                      </tr>
                    )}
                    {billSummary.deposit > 0 && (
                      <tr className="text-xs text-slate-600">
                        <td colSpan={2} className="py-0.5 font-medium">
                          Đã thanh toán trước đó:
                        </td>
                        <td colSpan={3} className="py-0.5 text-right font-mono font-semibold text-emerald-700 pr-2">
                          - {formatVND(billSummary.deposit)}
                        </td>
                      </tr>
                    )}
                    {/* Grand Highlight Amount to Pay */}
                    <tr className="border-t-2 border-slate-900 text-sm font-bold bg-blue-50/30">
                      <td colSpan={2} className="py-2.5 uppercase text-slate-900 tracking-wide pl-2">
                        SỐ TIỀN CẦN THANH TOÁN TỔNG:
                      </td>
                      <td colSpan={3} className="py-2.5 text-right font-mono text-lg text-blue-700 pr-2">
                        {formatVND(billSummary.amountToPay)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}

              {/* Payment & Bank Transfer Section */}
              <div className="mt-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/80">
                <div className="space-y-1 text-xs text-left w-full">
                  <div className="flex items-center gap-1.5 text-slate-900 font-bold text-xs uppercase">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>Thông tin Chuyển khoản xưởng:</span>
                  </div>
                  <p>
                    Ngân hàng: <strong className="text-slate-900">{bankInfo.bankName}</strong>
                  </p>
                  <p>
                    Số tài khoản: <strong className="font-mono text-blue-700 text-sm select-all">{bankInfo.accountNumber}</strong>
                  </p>
                  <p>
                    Chủ tài khoản: <strong className="uppercase text-slate-900">{bankInfo.accountHolder}</strong>
                  </p>
                  <p className="text-[11px] text-slate-600 pt-0.5">
                    Nội dung chuyển khoản chuẩn: <span className="font-mono font-bold text-slate-900 bg-amber-100/80 px-1.5 py-0.5 rounded">{qrTransferMemo}</span>
                  </p>
                </div>
              </div>

              {/* Footer Thank You */}
              <div className="text-center pt-1 text-[11px] text-slate-500 italic">
                Cảm ơn Quý khách đã luôn tin tưởng và hợp tác cùng Thời Trang Thiên Ân!
              </div>
            </div>
          </div>
        </div>

        {/* Modal Bottom Fixed Actions (Fixed Footer - No Print) */}
        <div className="p-3.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0 no-print">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureImage}
              disabled={isCapturingImage || selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors shadow-2xs disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>{isCapturingImage ? 'Đang tạo ảnh...' : '📸 Chụp / Tải ảnh Bill'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf || selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg hover:bg-rose-100 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
              title="Xuất phiếu thu ra file PDF"
            >
              <FileDown className="w-4 h-4 text-rose-600" />
              <span>{isExportingPdf ? 'Đang tạo PDF...' : '📄 Xuất file PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyZalo}
              disabled={selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Sao chép tin Zalo</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onQuickConfirmPayment && billSummary.amountToPay > 0 && selectedOrders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const unpaidList = selectedOrders.filter((o) => (o.remainingDebt || 0) > 0);
                  onQuickConfirmPayment(unpaidList.length > 0 ? unpaidList : selectedOrders);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm cursor-pointer"
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Xác nhận thu tiền ({formatVND(billSummary.amountToPay)})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-200 transition-colors font-semibold"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={selectedOrders.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In Bill này ({selectedOrders.length} đơn)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
