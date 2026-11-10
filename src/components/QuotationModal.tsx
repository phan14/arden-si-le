import React, { useState, useRef, useEffect } from 'react';
import { toPng } from 'html-to-image';
import {
  X,
  Printer,
  Camera,
  Copy,
  Check,
  CheckCircle2,
  Plus,
  Trash2,
  Eye,
  Edit3,
  FileText,
  Building2,
  User,
  Phone,
  MapPin,
  Mail,
  Calendar,
  Sparkles,
  Scissors,
  Share2,
  Percent,
  Download,
  FileDown,
} from 'lucide-react';
import { Order, Customer } from '../types/order';
import {
  formatVND,
  formatNumber,
  numberToVietnameseWords,
  formatDateDDMMYYYY,
} from '../utils/orderCalculations';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { exportElementToPdf, printElementSafely } from '../utils/printPdfUtils';

export interface QuotationItem {
  id: string;
  productName: string;
  material: string;
  color: string;
  size: string;
  unit: string;
  qty: number;
  unitPrice: number;
  notes?: string;
}

export interface QuotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (quoteData: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    customerEmail?: string;
    items: QuotationItem[];
    total: number;
    vatRate: number;
    discountPercent: number;
    depositAmount: number;
    notes?: string;
  }) => void;
  orders?: Order[];
  customers?: Customer[];
  initialOrder?: Order | null;
  initialCustomerName?: string;
}

const COMMON_GARMENTS = [
  { name: 'Áo sơ mi nam công sở', material: 'KATE MỸ', color: 'Trắng', size: 'M, L, XL', unit: 'Cái', price: 165000 },
  { name: 'Quần tây nam âu 2 ly', material: 'TÂY CAO CẤP', color: 'Đen', size: '29, 30, 31, 32', unit: 'Cái', price: 185000 },
  { name: 'Áo thun Polo đồng phục', material: 'CÁ SẤU 4 CHIỀU', color: 'Xanh Navy', size: 'S, M, L, XL', unit: 'Cái', price: 125000 },
  { name: 'Đầm công sở dáng chữ A', material: 'LINEN LẠNH', color: 'Be / Pastel', size: 'S, M, L', unit: 'Cái', price: 220000 },
  { name: 'Quần Jean ống suông', material: 'JEAN COTTON', color: 'Xanh nhạt', size: '28, 29, 30', unit: 'Cái', price: 195000 },
];

export const QuotationModal: React.FC<QuotationModalProps> = ({
  isOpen,
  onClose,
  onSave,
  orders = [],
  customers = [],
  initialOrder,
  initialCustomerName,
}) => {
  const printableDocRef = useRef<HTMLDivElement>(null);

  // Active view tab in modal: 'editor' (Soạn thảo) vs 'preview' (Xem bản in A4)
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');

  // Quotation metadata
  const [quoteNumber, setQuoteNumber] = useState<string>('');
  const [quoteDate, setQuoteDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [validDays, setValidDays] = useState<number>(15);

  // Customer info
  const [customerName, setCustomerName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerType, setCustomerType] = useState<'Khách Sỉ' | 'Khách Lẻ' | 'Đại Lý'>('Khách Sỉ');

  // Items
  const [items, setItems] = useState<QuotationItem[]>([]);

  // Financials
  const [vatRate, setVatRate] = useState<number>(0.08); // 0, 0.08, 0.1
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [depositPercent, setDepositPercent] = useState<number>(50);

  // Commercial terms
  const [productionDaysText, setProductionDaysText] = useState(
    'May mẫu: 3 - 5 ngày làm việc. Sản xuất hàng loạt: 7 - 12 ngày sau khi duyệt mẫu và nhận cọc.'
  );
  const [warrantyText, setWarrantyText] = useState(
    'Bảo hành đường may, phom dáng theo mẫu duyệt. Đổi mới 100% đối với sản phẩm lỗi kỹ thuật từ xưởng.'
  );
  const [deliveryText, setDeliveryText] = useState(
    'Miễn phí giao hàng nội thành TP.HCM hoặc giao ra Chành xe / Bến xe theo chỉ định của Quý khách.'
  );
  const [paymentTermsText, setPaymentTermsText] = useState(
    'Tạm ứng / Đặt cọc 50% khi xác nhận đơn. Thanh toán 50% còn lại khi nhận đủ hàng và nghiệm thu.'
  );
  const [generalNotes, setGeneralNotes] = useState(
    'Giá trên đã bao gồm chi phí cắt may, phụ liệu tiêu chuẩn (chỉ, nút, dây kéo) và đóng gói túi kiếng từng cái.'
  );

  // UI status
  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  // Auto-initialize or reset when opened
  useEffect(() => {
    if (!isOpen) return;

    const randomSuffix = Math.floor(100 + Math.random() * 900);
    const dateCode = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const newQuoteNum = `BG-${dateCode}-${randomSuffix}`;
    setQuoteNumber(newQuoteNum);
    setQuoteDate(new Date().toISOString().slice(0, 10));

    if (initialOrder) {
      setCustomerName(initialOrder.customerName || '');
      setCustomerType((initialOrder.customerType as any) || 'Khách Sỉ');
      setVatRate(initialOrder.vatRate ?? 0.08);

      // Find matching customer details if available
      const matchedCust = customers.find(
        (c) => c.name.toLowerCase() === initialOrder.customerName?.toLowerCase() || c.id === initialOrder.customerCode
      );
      if (matchedCust) {
        setCustomerPhone(matchedCust.phone || '');
        setCustomerAddress(matchedCust.address || '');
      }

      setItems([
        {
          id: `item-${Date.now()}-1`,
          productName: initialOrder.productName || 'Sản phẩm may mặc',
          material: initialOrder.material || 'Vải chất lượng cao',
          color: initialOrder.color || 'Theo mẫu duyệt',
          size: initialOrder.size || 'Freesize',
          unit: 'Cái',
          qty: initialOrder.orderQty || 100,
          unitPrice: initialOrder.unitPrice || 150000,
          notes: initialOrder.notes || 'Quy cách chuẩn xưởng',
        },
      ]);
      // If opened from a specific order, directly show preview tab!
      setActiveTab('preview');
    } else if (initialCustomerName) {
      setCustomerName(initialCustomerName);
      const matchedCust = customers.find((c) => c.name.toLowerCase() === initialCustomerName.toLowerCase());
      if (matchedCust) {
        setCustomerPhone(matchedCust.phone || '');
        setCustomerAddress(matchedCust.address || '');
      }
      setItems([
        {
          id: `item-${Date.now()}-1`,
          productName: 'Áo sơ mi nam công sở',
          material: 'KATE MỸ',
          color: 'Trắng',
          size: 'M, L, XL',
          unit: 'Cái',
          qty: 100,
          unitPrice: 165000,
          notes: 'Thêu logo ngực trái',
        },
      ]);
      setActiveTab('editor');
    } else {
      // Blank new quote
      setCustomerName('');
      setContactPerson('');
      setCustomerPhone('');
      setCustomerAddress('');
      setCustomerEmail('');
      setItems([
        {
          id: `item-${Date.now()}-1`,
          productName: 'Áo sơ mi nam công sở cao cấp',
          material: 'KATE MỸ',
          color: 'Trắng',
          size: 'M, L, XL',
          unit: 'Cái',
          qty: 100,
          unitPrice: 165000,
          notes: 'Thêu logo ngực trái',
        },
      ]);
      setActiveTab('editor');
    }
  }, [isOpen, initialOrder, initialCustomerName]);

  if (!isOpen) return null;

  // Calculation helpers
  const subtotal = items.reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.unitPrice) || 0), 0);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const vatAmount = Math.round(afterDiscount * vatRate);
  const grandTotal = afterDiscount + vatAmount;
  const depositAmount = Math.round((grandTotal * depositPercent) / 100);
  const remainingAmount = Math.max(0, grandTotal - depositAmount);
  const totalQty = items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

  // Calculate validity end date
  const getValidityDate = () => {
    try {
      const d = new Date(quoteDate);
      d.setDate(d.getDate() + validDays);
      return formatDateDDMMYYYY(d.toISOString().slice(0, 10));
    } catch {
      return '';
    }
  };

  // Add Item
  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length + 1}`,
        productName: '',
        material: 'KATE',
        color: 'Theo yêu cầu',
        size: 'S, M, L',
        unit: 'Cái',
        qty: 100,
        unitPrice: 150000,
        notes: '',
      },
    ]);
  };

  // Add Common Garment Item
  const handleAddCommonGarment = (template: typeof COMMON_GARMENTS[0]) => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length + 1}`,
        productName: template.name,
        material: template.material,
        color: template.color,
        size: template.size,
        unit: template.unit,
        qty: 100,
        unitPrice: template.price,
        notes: '',
      },
    ]);
  };

  // Remove Item
  const handleRemoveItem = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // Update item field
  const handleUpdateItem = (idx: number, field: keyof QuotationItem, value: any) => {
    setItems((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  };

  // Populate from existing customer
  const handleSelectExistingCustomer = (custName: string) => {
    if (!custName) return;
    const found = customers.find((c) => c.name === custName);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone || '');
      setCustomerAddress(found.address || '');
      setCustomerType(found.customerType || 'Khách Sỉ');
    }
  };

  // Populate items from customer's existing orders
  const handleLoadOrdersForCustomer = () => {
    if (!customerName) return;
    const custOrders = orders.filter((o) => o.customerName.toLowerCase() === customerName.toLowerCase());
    if (custOrders.length === 0) {
      setToastMessage(`Khách hàng "${customerName}" chưa có đơn hàng nào trong sổ.`);
      setTimeout(() => setToastMessage(''), 3000);
      return;
    }

    const newItems: QuotationItem[] = custOrders.map((o, idx) => ({
      id: `item-order-${o.id}-${idx}`,
      productName: o.productName,
      material: o.material || 'Vải chuẩn',
      color: o.color || 'Đen',
      size: o.size || '1,2',
      unit: 'Cái',
      qty: o.orderQty || 100,
      unitPrice: o.unitPrice || 150000,
      notes: o.notes || '',
    }));

    setItems(newItems);
    setToastMessage(`✓ Đã nạp ${newItems.length} mẫu sản phẩm của ${customerName} vào bảng báo giá!`);
    setTimeout(() => setToastMessage(''), 3500);
  };

  // Export PDF Action
  const handleExportPdf = async () => {
    if (!printableDocRef.current) return;
    setIsExportingPdf(true);
    setToastMessage('⏳ Đang tạo file PDF chất lượng cao...');
    const safeCustomer = (customerName || 'KhachHang').trim().replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
    const fileName = `Bang_Bao_Gia_${quoteNumber}_${safeCustomer}.pdf`;
    const success = await exportElementToPdf(printableDocRef.current, {
      fileName,
      documentTitle: `BẢNG BÁO GIÁ - ${WORKSHOP_INFO.name}`,
    });
    setIsExportingPdf(false);
    if (success) {
      setToastMessage('✓ Đã xuất và tải file PDF báo giá thành công!');
      setTimeout(() => setToastMessage(''), 3000);
    } else {
      setToastMessage('❌ Không thể xuất file PDF. Vui lòng thử lại!');
      setTimeout(() => setToastMessage(''), 4000);
    }
  };

  // Safe Print Action with automatic PDF fallback if iframe blocks window.print
  const handlePrint = () => {
    const safeCustomer = (customerName || 'KhachHang').trim().replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
    const fileName = `Bang_Bao_Gia_${quoteNumber}_${safeCustomer}.pdf`;
    printElementSafely(printableDocRef.current, {
      fileName,
      documentTitle: `BẢNG BÁO GIÁ - ${WORKSHOP_INFO.name}`,
      onFallbackToPdf: () => {
        setToastMessage('Lệnh in trực tiếp bị trình duyệt hạn chế, tự động tải bản PDF chuẩn cho bạn...');
        setTimeout(() => setToastMessage(''), 4000);
      },
    });
  };

  // Capture Image Action (PNG)
  const handleCaptureImage = async () => {
    if (!printableDocRef.current) return;
    setIsCapturingImage(true);
    setToastMessage('📸 Đang tạo ảnh chất lượng cao để gửi Zalo...');
    try {
      const dataUrl = await toPng(printableDocRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        fontEmbedCSS: '',
        skipFonts: true,
      });

      const link = document.createElement('a');
      link.download = `Bang_Bao_Gia_${customerName.replace(/\s+/g, '_') || 'Khach_Hang'}_${quoteNumber}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải file ảnh Báo Giá về máy! Bạn có thể dán hoặc gửi qua Zalo.');
      setTimeout(() => setToastMessage(''), 4500);
    } catch (err) {
      console.error('Lỗi xuất ảnh báo giá:', err);
      setToastMessage('❌ Không thể tạo ảnh báo giá. Vui lòng thử lại hoặc dùng chức năng In.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturingImage(false);
    }
  };

  // Copy Zalo Message Action
  const handleCopyZaloMessage = async () => {
    let msg = `📋 BẢNG BÁO GIÁ MAY MẶC - ${WORKSHOP_INFO.brandName.toUpperCase()}
Mã báo giá: ${quoteNumber} (Ngày: ${formatDateDDMMYYYY(quoteDate)})
Kính gửi: ${customerName || 'Quý khách hàng'}
SĐT: ${customerPhone || '-'}
Địa chỉ: ${customerAddress || '-'}

DANH SÁCH SẢN PHẨM:
${items
  .map(
    (it, i) =>
      `${i + 1}. ${it.productName} (${it.material}, ${it.color}, Sz ${it.size})
   - Số lượng: ${formatNumber(it.qty)} ${it.unit} x ${formatVND(it.unitPrice)}
   - Thành tiền: ${formatVND(it.qty * it.unitPrice)}`
  )
  .join('\n')}

---------------------------
Cộng tiền hàng: ${formatVND(subtotal)}
${discountPercent > 0 ? `Chiết khấu (${discountPercent}%): -${formatVND(discountAmount)}\n` : ''}Thuế VAT (${(vatRate * 100).toFixed(0)}%): ${formatVND(vatAmount)}
👉 TỔNG CỘNG THANH TOÁN: ${formatVND(grandTotal)}
(Bằng chữ: ${numberToVietnameseWords(grandTotal)})
Tạm ứng cọc (${depositPercent}%): ${formatVND(depositAmount)}

THÔNG TIN CHUYỂN KHOẢN CỌC:
- Ngân hàng: ${WORKSHOP_INFO.bankName}
- STK: ${WORKSHOP_INFO.accNo}
- Chủ TK: ${WORKSHOP_INFO.accHolder}
- Cú pháp CK: Coc ${quoteNumber} ${customerName}

Hotline xưởng / Zalo: ${WORKSHOP_INFO.phone}`;

    let success = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(msg);
        success = true;
      } catch {
        success = false;
      }
    }

    if (!success) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = msg;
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
      setToastMessage('📋 Đã sao chép nội dung báo giá! Hãy mở Zalo và dán (Ctrl + V) để gửi khách.');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4500);
    } else {
      setToastMessage('⚠️ Không thể tự động chép, bạn có thể in hoặc chụp ảnh.');
      setTimeout(() => setToastMessage(''), 3000);
    }
  };

  // Convert Quote into real Orders in the system
  const handleSaveAsOrder = () => {
    if (!customerName.trim()) {
      setToastMessage('⚠️ Vui lòng nhập Tên khách hàng trước khi tạo đơn hàng.');
      setActiveTab('editor');
      setTimeout(() => setToastMessage(''), 3000);
      return;
    }

    if (items.length === 0 || items.some((it) => !it.productName.trim())) {
      setToastMessage('⚠️ Vui lòng nhập đầy đủ tên cho các mặt hàng sản phẩm.');
      setActiveTab('editor');
      setTimeout(() => setToastMessage(''), 3000);
      return;
    }

    onSave({
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerAddress: customerAddress.trim(),
      customerEmail: customerEmail.trim(),
      items,
      total: grandTotal,
      vatRate,
      discountPercent,
      depositAmount,
      notes: generalNotes,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-70 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      {/* Toast Alert Banner */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-80 bg-slate-900 text-white text-xs py-2.5 px-4 rounded-xl font-medium shadow-2xl border border-slate-700 animate-in fade-in flex items-center gap-2">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main Modal Window */}
      <div className="bg-white rounded-2xl w-full max-w-5xl shadow-2xl flex flex-col max-h-[94vh] border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header with Mode Switcher (Editor vs A4 Preview) */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold shadow-xs">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-white">
                  Bảng Báo Giá Sản Xuất May Mặc
                </h3>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  {quoteNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {WORKSHOP_INFO.name} · Báo giá chuyên nghiệp & In A4 chuẩn
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* View Mode Toggle: Soạn Thảo vs Xem Bản In */}
            <div className="flex items-center bg-slate-800 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  activeTab === 'editor'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Soạn thảo & Nhập hàng</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Xem Bản In A4</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title="Đóng cửa sổ"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/70">
          {/* ========================================================= */}
          {/* TAB 1: SOẠN THẢO & NHẬP ĐƠN BÁO GIÁ MỚI */}
          {/* ========================================================= */}
          {activeTab === 'editor' && (
            <div className="space-y-5 max-w-4xl mx-auto">
              {/* Quick Customer Load Toolbar */}
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <User className="w-4 h-4 text-blue-600" />
                    <span>Thông tin Khách Hàng & Nguồn dữ liệu</span>
                  </span>

                  {customers.length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500 font-medium">Chọn nhanh khách có sẵn:</span>
                      <select
                        onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                        defaultValue=""
                        className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value="">-- Chọn khách hàng lưu trong máy --</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name} {c.phone ? `(${c.phone})` : ''}
                          </option>
                        ))}
                      </select>
                      {customerName && (
                        <button
                          type="button"
                          onClick={handleLoadOrdersForCustomer}
                          className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          title="Tự động nạp các mẫu đơn khách này đang đặt vào báo giá"
                        >
                          + Nạp mẫu đang đặt
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tên Khách Hàng / Công ty <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Ví dụ: Shop An Nhiên, Cty Hoàng Mai..."
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-xs font-semibold text-slate-900 placeholder:text-slate-400"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Người liên hệ / Đại diện
                    </label>
                    <input
                      type="text"
                      placeholder="Anh / Chị đại diện..."
                      value={contactPerson}
                      onChange={(e) => setContactPerson(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Số điện thoại / Zalo
                    </label>
                    <input
                      type="text"
                      placeholder="09xx..."
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-xs font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Phân loại khách hàng
                    </label>
                    <select
                      value={customerType}
                      onChange={(e) => setCustomerType(e.target.value as any)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-xs font-medium text-slate-900"
                    >
                      <option value="Khách Sỉ">🏢 Khách Sỉ (May số lượng lớn)</option>
                      <option value="Đại Lý">🏬 Đại Lý Phân Phối</option>
                      <option value="Khách Lẻ">👤 Khách Lẻ / May đo</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Địa chỉ nhận hàng / Chành xe / Bến xe
                    </label>
                    <input
                      type="text"
                      placeholder="Số nhà, đường, quận huyện hoặc tên chành xe gửi hàng..."
                      value={customerAddress}
                      onChange={(e) => setCustomerAddress(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Mã Báo Giá
                    </label>
                    <input
                      type="text"
                      value={quoteNumber}
                      onChange={(e) => setQuoteNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-blue-700 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ngày lập & Hiệu lực
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={quoteDate}
                        onChange={(e) => setQuoteDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-slate-800"
                      />
                      <select
                        value={validDays}
                        onChange={(e) => setValidDays(Number(e.target.value))}
                        className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800"
                      >
                        <option value={7}>7 ngày</option>
                        <option value={15}>15 ngày</option>
                        <option value={30}>30 ngày</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Garment Line Items Editor (Multi-item dynamic table) */}
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                      <Scissors className="w-4 h-4 text-blue-600" />
                      <span>Danh Sách Mẫu Sản Phẩm May Mặc ({items.length} mẫu)</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Nhập chi tiết từng mã hàng, chất liệu vải, màu, size, số lượng và đơn giá thỏa thuận
                    </p>
                  </div>

                  {/* Quick Add Common Garments */}
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-[11px] text-slate-400 font-medium mr-1">Thêm mẫu nhanh:</span>
                    {COMMON_GARMENTS.slice(0, 3).map((g) => (
                      <button
                        key={g.name}
                        type="button"
                        onClick={() => handleAddCommonGarment(g)}
                        className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        + {g.name.split(' ')[0]} {g.name.split(' ')[1]}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm Dòng Mới</span>
                    </button>
                  </div>
                </div>

                {/* Items Table Container */}
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 font-semibold text-[11px] uppercase border-b border-slate-200">
                        <th className="py-2.5 px-2 text-center w-8">#</th>
                        <th className="py-2.5 px-3 text-left min-w-[170px]">Tên sản phẩm *</th>
                        <th className="py-2.5 px-2 text-left min-w-[110px]">Chất liệu vải</th>
                        <th className="py-2.5 px-2 text-left min-w-[90px]">Màu sắc</th>
                        <th className="py-2.5 px-2 text-left min-w-[80px]">Size</th>
                        <th className="py-2.5 px-2 text-center w-14">ĐVT</th>
                        <th className="py-2.5 px-2 text-right w-20">Số lượng *</th>
                        <th className="py-2.5 px-2 text-right w-28">Đơn giá (VNĐ) *</th>
                        <th className="py-2.5 px-3 text-right w-28">Thành tiền</th>
                        <th className="py-2.5 px-2 text-left min-w-[120px]">Quy cách / Ghi chú</th>
                        <th className="py-2.5 px-1 text-center w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {items.map((item, idx) => {
                        const lineTotal = (Number(item.qty) || 0) * (Number(item.unitPrice) || 0);
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2 px-2 text-center font-mono font-bold text-slate-400">
                              {idx + 1}
                            </td>

                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                placeholder="Tên sản phẩm..."
                                value={item.productName}
                                onChange={(e) => handleUpdateItem(idx, 'productName', e.target.value)}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold text-slate-900"
                              />
                            </td>

                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                placeholder="Kate, Kaki..."
                                value={item.material}
                                onChange={(e) => handleUpdateItem(idx, 'material', e.target.value)}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700"
                              />
                            </td>

                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                placeholder="Trắng, đen..."
                                value={item.color}
                                onChange={(e) => handleUpdateItem(idx, 'color', e.target.value)}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700"
                              />
                            </td>

                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                placeholder="S, M, L..."
                                value={item.size}
                                onChange={(e) => handleUpdateItem(idx, 'size', e.target.value)}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700"
                              />
                            </td>

                            <td className="py-1.5 px-2 text-center">
                              <select
                                value={item.unit}
                                onChange={(e) => handleUpdateItem(idx, 'unit', e.target.value)}
                                className="px-1.5 py-1 bg-slate-50 border border-slate-200 rounded text-center text-xs font-medium text-slate-800"
                              >
                                <option value="Cái">Cái</option>
                                <option value="Bộ">Bộ</option>
                                <option value="Chiếc">Chiếc</option>
                                <option value="Áo">Áo</option>
                                <option value="Quần">Quần</option>
                              </select>
                            </td>

                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min={1}
                                value={item.qty}
                                onChange={(e) => handleUpdateItem(idx, 'qty', Math.max(1, Number(e.target.value) || 0))}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono font-bold text-right text-slate-900"
                              />
                            </td>

                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                step={1000}
                                min={0}
                                value={item.unitPrice}
                                onChange={(e) => handleUpdateItem(idx, 'unitPrice', Math.max(0, Number(e.target.value) || 0))}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono font-semibold text-right text-slate-900"
                              />
                            </td>

                            <td className="py-2 px-3 text-right font-mono font-bold text-blue-700 whitespace-nowrap">
                              {formatVND(lineTotal)}
                            </td>

                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                placeholder="Ghi chú in thêu, vải..."
                                value={item.notes || ''}
                                onChange={(e) => handleUpdateItem(idx, 'notes', e.target.value)}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-600 text-[11px]"
                              />
                            </td>

                            <td className="py-1.5 px-1 text-center">
                              {items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(idx)}
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                  title="Xóa mẫu này"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                        <td colSpan={6} className="py-2.5 px-3 text-right uppercase tracking-wider text-slate-700">
                          Tổng số lượng hàng:
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-800 text-sm">
                          {formatNumber(totalQty)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 font-medium">
                          Cộng tiền hàng:
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-900 text-sm">
                          {formatVND(subtotal)}
                        </td>
                        <td colSpan={2}></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Financial Calculation & Terms Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Financial Adjustments */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <Percent className="w-4 h-4 text-emerald-600" />
                    <span>Chiết Khấu & Thuế Suất VAT</span>
                  </h4>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Chiết khấu thương mại (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={discountPercent}
                        onChange={(e) => setDiscountPercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Thuế suất VAT
                      </label>
                      <select
                        value={vatRate}
                        onChange={(e) => setVatRate(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value={0}>Không tính VAT (0%)</option>
                        <option value={0.08}>VAT 8% (Chuẩn may mặc)</option>
                        <option value={0.1}>VAT 10% (Hóa đơn thông thường)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Mức đặt cọc đề nghị (%)
                      </label>
                      <select
                        value={depositPercent}
                        onChange={(e) => setDepositPercent(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value={30}>Tạm ứng 30%</option>
                        <option value={40}>Tạm ứng 40%</option>
                        <option value={50}>Tạm ứng 50% (Tiêu chuẩn)</option>
                        <option value={70}>Tạm ứng 70%</option>
                        <option value={100}>Thanh toán 100%</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Số tiền cọc tính ra
                      </label>
                      <div className="px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg font-mono font-bold text-blue-800 text-xs">
                        {formatVND(depositAmount)}
                      </div>
                    </div>
                  </div>

                  {/* Summary Box */}
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Cộng tiền hàng:</span>
                      <span className="font-mono">{formatVND(subtotal)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>Chiết khấu ({discountPercent}%):</span>
                        <span className="font-mono">-{formatVND(discountAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600">
                      <span>Tiền thuế VAT ({(vatRate * 100).toFixed(0)}%):</span>
                      <span className="font-mono">{formatVND(vatAmount)}</span>
                    </div>
                    <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                      <span className="font-bold text-slate-900 uppercase">TỔNG CỘNG (+VAT):</span>
                      <strong className="font-mono text-base text-blue-700">{formatVND(grandTotal)}</strong>
                    </div>
                    <p className="text-[11px] text-slate-500 italic pt-1">
                      * Bằng chữ: {numberToVietnameseWords(grandTotal)}
                    </p>
                  </div>
                </div>

                {/* Terms of Service & Workshop Info */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>Điều Khoản Sản Xuất & Cam Kết Xưởng</span>
                  </h4>

                  <div className="space-y-2 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Thời gian may mẫu & giao hàng
                      </label>
                      <input
                        type="text"
                        value={productionDaysText}
                        onChange={(e) => setProductionDaysText(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Chính sách bảo hành & Đổi trả
                      </label>
                      <input
                        type="text"
                        value={warrantyText}
                        onChange={(e) => setWarrantyText(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Điều kiện giao hàng & Vận chuyển
                      </label>
                      <input
                        type="text"
                        value={deliveryText}
                        onChange={(e) => setDeliveryText(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Ghi chú kỹ thuật chung
                      </label>
                      <input
                        type="text"
                        value={generalNotes}
                        onChange={(e) => setGeneralNotes(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 2: XEM TRƯỚC BẢN IN A4 CHUẨN DOANH NGHIỆP */}
          {/* ========================================================= */}
          {activeTab === 'preview' && (
            <div className="space-y-4">
              {/* Top Action Ribbon for Preview Mode */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 no-print max-w-4xl mx-auto">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('editor')}
                    className="flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Quay lại sửa thông tin</span>
                  </button>
                  <span className="text-slate-300">|</span>
                  <span className="text-xs text-slate-500 font-medium">
                    Bản in A4 tiêu chuẩn chuẩn hóa cho khách hàng
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Capture Image PNG Button */}
                  <button
                    type="button"
                    onClick={handleCaptureImage}
                    disabled={isCapturingImage}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
                    title="Chụp ảnh rõ nét gửi qua Zalo"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{isCapturingImage ? 'Đang tạo ảnh...' : 'Chụp Ảnh Gửi Zalo'}</span>
                  </button>

                  {/* Copy Zalo Message Button */}
                  <button
                    type="button"
                    onClick={handleCopyZaloMessage}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                    title="Sao chép tóm tắt để dán vào Zalo"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Đã chép Zalo!' : 'Chép Tin Zalo'}</span>
                  </button>

                  {/* Export PDF Button */}
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    disabled={isExportingPdf}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
                    title="Tải bảng báo giá dạng tài liệu PDF"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{isExportingPdf ? 'Đang xuất PDF...' : 'Xuất File PDF'}</span>
                  </button>

                  {/* Print Button */}
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                    title="Mở hộp thoại in trình duyệt (Ctrl+P)"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>In A4 (Ctrl+P)</span>
                  </button>
                </div>
              </div>

              {/* The Printable A4 Sheet Container */}
              <div
                ref={printableDocRef}
                className="bg-white p-8 sm:p-12 rounded-xl border border-slate-300 shadow-lg print-container max-w-4xl mx-auto text-slate-900 min-h-[1050px] space-y-6"
              >
                {/* 1. Header: Workshop Legal Identity */}
                <div className="flex items-start justify-between border-b-2 border-slate-900 pb-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded bg-slate-900 text-white flex items-center justify-center font-bold">
                        <Scissors className="w-4 h-4" />
                      </div>
                      <h1 className="text-base sm:text-lg font-extrabold uppercase tracking-wide text-slate-900">
                        {WORKSHOP_INFO.name}
                      </h1>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Địa chỉ xưởng: {WORKSHOP_INFO.address}
                    </p>
                    <p className="text-xs text-slate-600">
                      Hotline / Zalo: <strong className="text-slate-900">{WORKSHOP_INFO.phone}</strong> · MST: <strong className="font-mono">{WORKSHOP_INFO.taxCode}</strong>
                    </p>
                    <p className="text-xs text-slate-600">
                      Email: {WORKSHOP_INFO.email || 'thienan.garment@gmail.com'}
                    </p>
                  </div>

                  <div className="text-right space-y-1 shrink-0">
                    <span className="text-[10px] uppercase font-mono font-bold text-slate-400 block tracking-wider">
                      MÃ BÁO GIÁ SẢN XUẤT
                    </span>
                    <span className="text-sm sm:text-base font-extrabold font-mono text-blue-700 block">
                      {quoteNumber}
                    </span>
                    <span className="text-xs text-slate-500 block">
                      Ngày lập: {formatDateDDMMYYYY(quoteDate)}
                    </span>
                    <span className="text-[11px] text-amber-800 font-medium bg-amber-50 px-2 py-0.5 rounded border border-amber-200 inline-block">
                      Hiệu lực đến: {getValidityDate()}
                    </span>
                  </div>
                </div>

                {/* 2. Document Title */}
                <div className="text-center space-y-1 py-2">
                  <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-slate-900">
                    BẢNG BÁO GIÁ SẢN XUẤT MAY MẶC
                  </h2>
                  <p className="text-xs uppercase font-mono text-slate-400 tracking-widest font-semibold">
                    GARMENT MANUFACTURING QUOTATION
                  </p>
                </div>

                {/* 3. Recipient Information Box */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                      Kính gửi / Bên nhận báo giá (Khách hàng):
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {customerName || 'Quý Khách Hàng / Quý Đối Tác'}
                    </h3>
                    {contactPerson && (
                      <p className="text-slate-700">
                        Người đại diện: <strong className="text-slate-900">{contactPerson}</strong>
                      </p>
                    )}
                    <p className="text-slate-700">
                      Phân loại khách: <span className="font-semibold">{customerType}</span>
                    </p>
                  </div>

                  <div className="space-y-1.5 sm:text-right">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                      Thông tin liên hệ & Giao hàng:
                    </span>
                    <p className="text-slate-700">
                      Số điện thoại / Zalo: <strong className="font-mono text-slate-900">{customerPhone || 'Chưa cập nhật'}</strong>
                    </p>
                    <p className="text-slate-700">
                      Địa điểm giao hàng: <strong>{customerAddress || 'Giao theo thỏa thuận / Chành xe'}</strong>
                    </p>
                    {customerEmail && (
                      <p className="text-slate-700">
                        Email: <span className="font-mono">{customerEmail}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* 4. Garment Line Items Table */}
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
                      {items.map((item, idx) => {
                        const lineTotal = (Number(item.qty) || 0) * (Number(item.unitPrice) || 0);
                        return (
                          <tr key={item.id} className="text-slate-800">
                            <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono font-medium">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-300">
                              <span className="font-bold text-slate-900 block">{item.productName || 'Mẫu may'}</span>
                              {item.notes && (
                                <span className="text-[11px] text-slate-500 italic block mt-0.5">
                                  * {item.notes}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 border-r border-slate-300 text-center font-medium">
                              {item.material || '-'}
                            </td>
                            <td className="py-2.5 px-2 border-r border-slate-300 text-center text-slate-600">
                              {item.color} / Sz {item.size}
                            </td>
                            <td className="py-2.5 px-2 border-r border-slate-300 text-center">
                              {item.unit || 'Cái'}
                            </td>
                            <td className="py-2.5 px-2 border-r border-slate-300 text-right font-mono font-bold">
                              {formatNumber(item.qty)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono tabular-nums">
                              {formatVND(item.unitPrice)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                              {formatVND(lineTotal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      {/* Subtotal */}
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

                      {/* Discount if applicable */}
                      {discountAmount > 0 && (
                        <tr className="bg-slate-50 text-xs">
                          <td colSpan={7} className="py-1.5 px-3 text-right text-emerald-700 font-semibold">
                            Chiết khấu thương mại ({discountPercent}%):
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono text-emerald-700 font-semibold">
                            -{formatVND(discountAmount)}
                          </td>
                        </tr>
                      )}

                      {/* VAT */}
                      <tr className="bg-slate-50 text-xs">
                        <td colSpan={7} className="py-1.5 px-3 text-right font-medium text-slate-700">
                          Thuế suất giá trị gia tăng VAT ({(vatRate * 100).toFixed(0)}%):
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono">
                          {formatVND(vatAmount)}
                        </td>
                      </tr>

                      {/* Grand Total */}
                      <tr className="bg-slate-100 font-extrabold text-xs border-t-2 border-slate-300">
                        <td colSpan={7} className="py-2.5 px-3 text-right uppercase tracking-wider text-blue-900 text-xs sm:text-sm">
                          TỔNG GIÁ TRỊ THANH TOÁN (+VAT):
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-900 text-sm sm:text-base">
                          {formatVND(grandTotal)}
                        </td>
                      </tr>

                      {/* In Words */}
                      <tr className="bg-white text-xs italic">
                        <td colSpan={8} className="py-2 px-3 text-right text-slate-600 border-t border-slate-200">
                          * Số tiền viết bằng chữ: <strong className="text-slate-900 font-semibold not-italic">{numberToVietnameseWords(grandTotal)}</strong>
                        </td>
                      </tr>

                      {/* Deposit row */}
                      <tr className="bg-blue-50/70 text-xs font-semibold text-blue-900 border-t border-blue-200">
                        <td colSpan={7} className="py-2 px-3 text-right">
                          Số tiền đặt cọc tạm ứng đề nghị ({depositPercent}%):
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-blue-900">
                          {formatVND(depositAmount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* 5. Commercial Terms & Warranty */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2">
                  <h4 className="font-bold uppercase tracking-wider text-slate-800 text-[11px]">
                    ĐIỀU KHOẢN THƯƠNG MẠI & SẢN XUẤT:
                  </h4>
                  <ul className="list-disc pl-5 space-y-1 text-slate-700 text-[11px] leading-relaxed">
                    <li>
                      <strong>Thời gian giao hàng:</strong> {productionDaysText}
                    </li>
                    <li>
                      <strong>Tiêu chuẩn & Chất lượng:</strong> {warrantyText}
                    </li>
                    <li>
                      <strong>Vận chuyển & Giao nhận:</strong> {deliveryText}
                    </li>
                    <li>
                      <strong>Phương thức thanh toán:</strong> {paymentTermsText}
                    </li>
                    {generalNotes && (
                      <li>
                        <strong>Ghi chú:</strong> {generalNotes}
                      </li>
                    )}
                  </ul>

                  {/* Bank Account Details for Deposit */}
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
                      <span className="text-[10px] text-slate-400 block font-mono">Nội dung chuyển khoản:</span>
                      <span className="text-xs font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                        Coc {quoteNumber} {customerName || 'KH'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 6. Signatures */}
                <div className="grid grid-cols-2 gap-8 pt-8 text-center text-xs">
                  <div className="space-y-20">
                    <div>
                      <p className="font-bold text-slate-900 uppercase tracking-wider">
                        ĐẠI DIỆN KHÁCH HÀNG
                      </p>
                      <p className="text-slate-400 italic text-[11px]">(Ký, ghi rõ họ tên)</p>
                    </div>
                    <p className="text-slate-400 font-medium">
                      {contactPerson || customerName || '...........................................'}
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
            </div>
          )}
        </div>

        {/* Footer Buttons Bar */}
        <div className="p-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2">
            {activeTab === 'editor' ? (
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Xem Trước Bản In A4</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Chỉnh Sửa Dữ Liệu</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Đóng
            </button>

            {/* Export PDF Button */}
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
              title="Tải bảng báo giá PDF về máy"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'Đang xuất PDF...' : 'Xuất File PDF'}</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In Phiếu A4</span>
            </button>

            {/* Convert Quote into Real Production Orders */}
            <button
              type="button"
              onClick={handleSaveAsOrder}
              className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md hover:shadow-lg cursor-pointer"
              title="Khách chốt báo giá? Bấm để tạo ngay các đơn hàng vào sổ đơn"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Chốt Báo Giá & Tạo Đơn Hàng Mới</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
