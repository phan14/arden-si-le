export interface Order {
  id: string; // Mã đơn, e.g. "DN1", "DN56"
  customerCode: string; // e.g. "KH001", "KH002"
  customerName: string; // e.g. "Ngọc Việt", "Nhã viên"
  customerType?: 'Khách Sỉ' | 'Khách Lẻ'; // Phân loại: Khách Sỉ hay Khách Lẻ
  orderDate: string; // YYYY-MM-DD
  startDate: string; // YYYY-MM-DD
  durationDays: number; // Số ngày hoàn thành không tính CN, default 14
  deadline: string; // Hạn bàn giao (tự động tính trừ Chủ Nhật)
  remainingDays?: number; // Số ngày còn lại (không CN)
  delayDays?: number; // Số ngày trễ
  deadlineWarning?: 'Đã giao' | 'Đúng hạn' | 'Sắp tới hạn' | 'Trễ hạn';
  isConfirmed: boolean; // Chốt (✓)
  productName: string; // Tên sản phẩm
  vatBatch: string; // Đợt xuất gộp VAT, e.g. "Đợt 1", "Đợt 2"
  material: string; // Chất liệu e.g. "KATE", "JEAN", "OXY FORD", "TÂY", "KAKI", "LINEN"
  category: string; // Loại/Thể loại e.g. "Áo", "Quần", "Váy/Đầm", "Áo khoác", "Đồng phục", "Sét bộ"...
  color: string; // Màu sắc e.g. "Đen ,trắng", "Xanh"
  size: string; // Size e.g. "1,2", "s,l"
  orderQty: number; // Số lượng đặt
  deliveredQty: number; // SL giao thực tế
  unitPrice: number; // Đơn giá
  newPrice?: string; // Giá mới / Ghi chú giá
  estimatedTotal: number; // Thành tiền (dự kiến) = orderQty * unitPrice
  actualTotal: number; // Thành tiền (thực tế) = deliveredQty * unitPrice (hoặc newPrice)
  vatRate: number; // 0.08 (8%) hoặc 0.13 (13%)
  vatAmount: number; // Tiền thuế VAT
  totalWithVat: number; // Tổng tiền (+Thuế)
  notes?: string; // Ghi chú
  inputStatus: 'Hoàn thành' | 'Đang SX' | 'Đã hủy'; // Trạng thái (nhập)
  autoStatus: 'Đã giao' | 'Đang SX' | 'Chờ giao'; // Trạng thái (auto)
  deposit: number; // Tiền cọc (50%)
  remainingDebt: number; // Công nợ còn lại
  year: number; // Năm
  month: number; // Tháng
  vatInvoiceStatus: 'Chờ xuất gộp' | 'Đã xuất gộp' | 'Chưa xuất'; // Trạng thái HĐ VAT
  fabricSource?: 'Vải Khách' | 'Vải Xưởng'; // Nguồn vải: Vải khách cấp hay Vải xưởng mua
  productionStage?: ProductionStage; // Công đoạn may: Cắt vải, Lên chuyền may, KCS & Là ủi, Đóng gói, Đã xuất xưởng
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerProduct {
  id?: string;
  name: string; // Tên sản phẩm, ví dụ: "Áo sơ mi kate"
  category: string; // Loại/Thể loại sản phẩm
  material: string; // KATE, JEAN, OXY FORD, TÂY, KAKI, LINEN...
  unitPrice: number; // Đơn giá mặc định / thường dùng
  newPrice?: string;
  defaultColor?: string;
  defaultSize?: string;
  fabricSource?: 'Vải Khách' | 'Vải Xưởng';
  orderCount?: number;
  lastOrderedDate?: string;
}

export interface Customer {
  id: string; // Mã KH, e.g. "KH001", "KH002"
  name: string; // Tên KH
  phone?: string;
  address?: string;
  email?: string;
  contactPerson?: string;
  customerType?: 'Khách Sỉ' | 'Khách Lẻ'; // Phân loại: Khách Sỉ hay Khách Lẻ
  notes?: string;
  customProducts?: CustomerProduct[];
  createdAt?: string;
}

export interface WorkshopBankInfo {
  bankName: string; // e.g. "Vietcombank", "MBBank", "Techcombank", "ACB"
  accountNumber: string;
  accountHolder: string;
}

export type ProductionStage =
  | 'Chưa cọc'
  | 'Chưa may'
  | 'Đang may'
  | 'May xong'
  | 'Giao hàng';

export type ActiveTab = 'dashboard' | 'orders' | 'production' | 'customers' | 'contracts' | 'vat-batches' | 'print-docs';

export interface ContractItem {
  orderId: string;
  productName: string;
  material: string;
  color: string;
  size: string;
  orderQty: number;
  unitPrice: number;
  totalAmount: number;
  deliveryDeadline?: string;
}

export interface Contract {
  id: string; // e.g. "HD-02-2026-01" or "HD-03-2026-01"
  contractType?: 'HD-02' | 'HD-03'; // HD-02: May gia công, HD-03: Sản xuất trọn gói
  contractNumber: string; // e.g. "01/2026/GC" or "01/2026/TG"
  signingDate: string; // YYYY-MM-DD
  signingLocation?: string; // e.g. "TP. Hồ Chí Minh"
  customerCode: string; // KH02
  customerName: string;
  companyName?: string;
  representative?: string;
  position?: string;
  address?: string;
  phone?: string;
  email?: string;
  taxCode?: string;
  bankAccount?: string;
  bankName?: string;

  // Workshop side (Bên B)
  workshopName: string;
  workshopRep: string;
  workshopPosition?: string;
  workshopAddress: string;
  workshopPhone: string;
  workshopEmail?: string;
  workshopTaxCode: string;
  workshopBankName: string;
  workshopAccNo: string;
  workshopAccHolder: string;

  // Items & Values
  items: ContractItem[];
  subtotal: number;
  vatRate: number; // 0, 0.08, 0.10
  vatAmount: number;
  grandTotal: number;
  depositAmount: number;
  remainingAmount: number;
  depositPercent: number;

  // Specific clause fields for HD-02 & HD-03
  materialCheckDays?: string; // Điều 3 HD-02: Trong vòng ... ngày
  unitPriceSummaryText?: string; // Điều 5 HD-02: Đơn giá gia công ... đồng/sản phẩm
  vatInclusiveText?: 'chưa gồm thuế GTGT' | 'đã gồm thuế GTGT';
  paymentScheduleText?: string; // Điều 5 HD-02: Lịch thanh toán
  inspectionDays?: string; // Điều 6 HD-02: Bên A kiểm tra trong ... ngày
  stage1Percent?: number; // Điều 4 HD-03: tạm ứng ...% khi xác nhận đơn hàng
  stage2Percent?: number; // Điều 4 HD-03: đợt ...% khi hoàn tất mua vật tư/mẫu
  stage3Percent?: number; // Điều 4 HD-03: đợt ...% khi hoàn thành sản xuất
  stage4Percent?: number; // Điều 4 HD-03: còn lại ...% sau nghiệm thu/giao hàng
  paymentAfterDeliveryDays?: string; // Điều 4 HD-03: trong ... ngày
  productionDaysText?: string; // Điều 5 HD-03: dự kiến ... ngày làm việc
  deliveryLocationText?: string; // Điều 7 HD-03: Giao tại ...
  expectedDeliveryDateText?: string; // Điều 7 HD-03: thời gian dự kiến ...
  shippingPayerText?: string; // Điều 7 HD-03: chi phí vận chuyển do ... chịu
  warrantyClaimDays?: string; // Điều 8 HD-03: là ... ngày kể từ ngày giao
  disputeResolutionLocation?: string; // Điều 10 HD-03: giải quyết tại ...
  showAppendixTable?: boolean; // Hiển thị Phụ lục / Đơn đặt hàng đính kèm

  termsNotes?: string;
  status: 'Dự thảo' | 'Đã ký' | 'Hoàn thành' | 'Đã hủy';
  createdAt?: string;
  updatedAt?: string;
}

export interface OrderFilterOptions {
  searchQuery: string;
  customerName: string;
  customerType?: string; // 'all' | 'Khách Sỉ' | 'Khách Lẻ'
  status: string; // 'all' | 'Đang SX' | 'Đã giao'
  deadlineWarning: string;
  vatBatch: string;
  category: string;
  month: string;
  year: string;
  vatInvoiceStatus: string;
  sortOrder?: 'desc' | 'asc'; // 'desc': Mới nhất (DN65 -> DN1), 'asc': Cũ nhất (DN1 -> DN65)
}
