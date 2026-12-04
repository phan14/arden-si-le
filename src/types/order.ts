export type PaymentStatus = 'Chưa thanh toán' | 'Thanh toán một phần' | 'Đã thanh toán đủ';
export type DeliveryStatus = 'Chưa giao' | 'Giao một phần' | 'Đã giao đủ';
export type DebtStatus = 'Không nợ' | 'Còn nợ';
export type PaymentMethod = 'Tiền mặt' | 'Chuyển khoản';
export type UserRole = 'ADMIN' | 'MANAGER' | 'STAFF';

export interface OperatorSession {
  name: string;
  role: UserRole;
}

export type PaymentAllocationMode = 'FIFO' | 'MANUAL' | 'ADVANCE_OFFSET';

export interface OrderLineItem {
  id: string; // Mã dòng mặt hàng trong đơn, e.g. "DN9-1"
  productCode?: string;
  productName: string;
  productImage?: string;
  category: string;
  material: string;
  color: string;
  size: string;
  orderQty: number; // Số lượng đặt
  producedQty: number; // Tổng số lượng đã sản xuất ra (bao gồm đạt + lỗi)
  defectQty?: number; // Số lượng hàng lỗi KCS hiện tại (chưa sửa/loại)
  scrappedQty?: number; // Số lượng lỗi hỏng bỏ không thể sửa (cần sản xuất bù)
  passedQty?: number; // Số lượng hàng đạt chuẩn = max(0, producedQty - defectQty)
  shortageQty?: number; // Số lượng cần sản xuất bổ sung đạt chuẩn = max(0, orderQty - passedQty)
  overProducedQty?: number; // Số lượng sản xuất đạt chuẩn vượt SL đặt (hàng dư kho, không tính công nợ)
  deliveredQty: number; // Số lượng đã giao lũy kế
  unitPrice: number;
  notes?: string;
}

export interface OrderChangeLogEntry {
  id: string;
  at: string;
  action: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
  note?: string;
  changedBy?: string;
}

export interface Order {
  id: string; // Mã đơn, e.g. "DN1", "DN56"
  customerCode: string; // e.g. "KH001", "KH002"
  customerName: string; // e.g. "Thời Trang An Phát"
  customerType?: 'Khách Sỉ' | 'Khách Lẻ'; // Phân loại: Khách Sỉ hay Khách Lẻ
  orderDate: string; // YYYY-MM-DD (Ngày tạo đơn)
  startDate: string; // YYYY-MM-DD
  durationDays: number; // Số ngày hoàn thành không tính CN, default 14
  deadline: string; // Hạn bàn giao (tự động tính trừ Chủ Nhật)
  dueDate?: string; // Hạn thanh toán công nợ (dành cho khách sỉ thanh toán sau)
  remainingDays?: number; // Số ngày còn lại (không CN)
  delayDays?: number; // Số ngày trễ
  deadlineWarning?: 'Đã giao' | 'Đúng hạn' | 'Sắp tới hạn' | 'Trễ hạn';
  isConfirmed: boolean; // Chốt (✓)
  productCode?: string; // Mã định danh riêng của sản phẩm thuộc khách hàng
  productName: string; // Tên sản phẩm (hoặc tóm tắt nhiều mặt hàng nếu items.length > 1)
  productImage?: string; // Hình ảnh đại diện mẫu sản phẩm
  items?: OrderLineItem[]; // Hỗ trợ 1 đơn có nhiều mặt hàng (VD: 100 Áo thun + 200 Set bộ + 300 Quần)
  vatBatch: string; // Đợt xuất gộp VAT, e.g. "Đợt 1", "Đợt 2"
  vatInvoiceId?: string; // ID hóa đơn VAT đã gộp (nếu đã lập HĐ VAT)
  vatInvoiceNumber?: string; // Số hóa đơn VAT đã xuất
  material: string; // Chất liệu e.g. "KATE", "JEAN", "OXY FORD", "TÂY", "KAKI", "LINEN"
  category: string; // Loại/Thể loại e.g. "Áo", "Quần", "Váy/Đầm", "Áo khoác", "Đồng phục", "Sét bộ"...
  color: string; // Màu sắc e.g. "Đen ,trắng", "Xanh"
  size: string; // Size e.g. "1,2", "s,l"
  orderQty: number; // Tổng số lượng đặt
  producedQty?: number; // Tổng SL đã sản xuất ra (bao gồm đạt + lỗi)
  defectQty?: number; // Tổng SL hàng lỗi KCS hiện tại
  scrappedQty?: number; // Tổng SL lỗi hỏng bỏ phải làm bù
  passedQty?: number; // Tổng SL hàng đạt chuẩn = max(0, producedQty - defectQty)
  shortageQty?: number; // Tổng SL cần sản xuất bổ sung = max(0, orderQty - passedQty)
  overProducedQty?: number; // Tổng SL sản xuất đạt chuẩn vượt SL đặt (hàng dư lưu kho, không tự tăng SL đặt & không tính công nợ)
  returnedQty?: number; // Tổng SL khách đã trả lại
  productionNote?: string; // Ghi chú chuyền may / lỗi kỹ thuật
  deliveredQty: number; // Tổng SL đã giao thực tế (sau trừ hàng trả)
  remainingDeliveryQty?: number; // SL còn phải giao = max(0, orderQty - deliveredQty)
  unitPrice: number; // Đơn giá (hoặc đơn giá bình quân nếu nhiều mặt hàng)
  newPrice?: string; // Giá mới / Ghi chú giá
  estimatedTotal: number; // Tổng giá trị đặt trước thuế = sum(orderQty * unitPrice)
  estimatedTotalWithVat?: number; // Tổng giá trị đặt (+Thuế VAT)
  actualTotal: number; // Thành tiền (thực giao) trước thuế = sum(deliveredQty * unitPrice)
  adjustmentAmount?: number; // Tổng điều chỉnh tăng (+) / giảm (-) công nợ sau giao hàng
  deliveredTotalWithVat?: number; // Giá trị phải thu trên hàng thực giao (+Thuế VAT + Điều chỉnh)
  deliveryVatAmount?: number; // Accumulated VAT from actual deliveries, preserving each dispatch's choice.
  vatRate: number; // 0, 0.08 (8%), 0.10 (10%), 0.13 (13%)
  vatAmount: number; // Tiền thuế VAT (chỉ tính trên hàng thực giao nếu đã giao > 0, ngược lại = 0)
  totalWithVat: number; // Tổng tiền phải thu thực tế (+Thuế + Điều chỉnh)
  notes?: string; // Ghi chú đơn hàng
  inputStatus: 'Hoàn thành' | 'Đang SX' | 'Đã hủy'; // Trạng thái đơn nhập
  autoStatus: 'Đã giao' | 'Đang SX' | 'Chờ giao'; // Trạng thái giao tự động (legacy compat)
  deliveryStatus?: DeliveryStatus; // Chuẩn hóa: Chưa giao | Giao một phần | Đã giao đủ
  deposit: number; // Tổng tiền đã thu thực tế (đồng bộ với paidAmount để tương thích Sheets)
  paidAmount?: number; // Tổng số tiền đã thu từ các giao dịch PaymentTransaction
  remainingDebt: number; // Công nợ thực tế còn lại = max(0, deliveredTotalWithVat - paidAmount)
  advanceAmount?: number; // Số tiền khách trả trước / đặt cọc vượt phần đã giao = max(0, paidAmount - deliveredTotalWithVat)
  paymentStatus?: PaymentStatus; // Chuẩn hóa: Chưa thanh toán | Thanh toán một phần | Đã thanh toán đủ
  debtStatus?: DebtStatus; // Không nợ | Còn nợ
  paymentMethod?: PaymentMethod; // Phương thức thanh toán gần nhất
  lastPaidAt?: string; // Ngày giờ nhận tiền thực tế gần nhất (ISO)
  paymentNote?: string; // Ghi chú điều khoản/lịch thanh toán
  paymentTermDays?: number; // Số ngày hạn thanh toán thỏa thuận (vd 15, 30)
  paymentDueBase?: 'delivery_date' | 'vat_invoice_date' | 'order_date'; // Mốc bắt đầu tính hạn
  year: number; // Năm
  month: number; // Tháng
  vatInvoiceStatus: 'Chờ xuất gộp' | 'Đã xuất gộp' | 'Chưa xuất'; // Trạng thái HĐ VAT
  fabricSource?: 'Vải Khách' | 'Vải Xưởng'; // Nguồn vải
  productionStage?: ProductionStage; // Công đoạn may
  version?: number; // Phiên bản chống ghi đè đồng thời (optimistic concurrency)
  changeHistory?: OrderChangeLogEntry[]; // Nhật ký thay đổi đơn hàng (giá, SL, mẫu, VAT...)
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerProduct {
  id?: string;
  productCode?: string; // Mã mẫu định danh riêng theo khách hàng (vd: SP-KH02-01)
  customerId?: string; // Mã khách hàng sở hữu mẫu này
  name: string; // Tên sản phẩm
  category: string; // Loại/Thể loại sản phẩm
  material: string; // KATE, JEAN, OXY FORD, TÂY, KAKI, LINEN...
  unitPrice: number; // Đơn giá chuẩn
  wholesalePrice?: number; // Giá áp dụng khách sỉ
  retailPrice?: number; // Giá áp dụng khách lẻ
  newPrice?: string;
  defaultColor?: string;
  defaultSize?: string;
  sizeTable?: string; // Bảng thông số size / tỷ lệ size
  specs?: string; // Thông số kỹ thuật may, rập, chi tiết
  notes?: string; // Ghi chú riêng mẫu
  imageUrl?: string; // Hình ảnh đại diện (base64 compressed or URL)
  images?: string[]; // Nhiều hình ảnh chi tiết của mẫu
  fabricSource?: 'Vải Khách' | 'Vải Xưởng';
  orderCount?: number;
  lastOrderedDate?: string;
}

export interface Customer {
  id: string; // Mã KH, e.g. "KH02", "KH002"
  name: string; // Tên KH
  phone?: string;
  address?: string;
  email?: string;
  contactPerson?: string;
  companyName?: string; // Tên pháp lý / công ty xuất VAT
  taxCode?: string; // Mã số thuế xuất hóa đơn VAT
  customerType?: 'Khách Sỉ' | 'Khách Lẻ'; // Phân loại rõ ràng: Khách Sỉ hay Khách Lẻ
  creditLimit?: number; // Hạn mức công nợ cho khách sỉ
  paymentTermDays?: number; // Số ngày công nợ thỏa thuận (vd: 7, 15, 30)
  notes?: string;
  customProducts?: CustomerProduct[];
  createdAt?: string;
  updatedAt?: string;
}

export interface DeliveryLineItem {
  orderId: string;
  orderItemId?: string;
  productCode?: string;
  productName: string;
  color?: string;
  size?: string;
  material?: string;
  orderedQty: number;
  deliveredPreviouslyQty: number;
  deliveredQty: number; // Số lượng thực giao trong lần này
  remainingQtyAfter: number;
  unitPrice: number;
  vatRate: number;
  lineSubtotal: number;
  lineTotalWithVat: number;
}

export interface DeliveryRecord {
  id: string; // e.g. "DEL-20260328-001"
  deliveryNumber: string; // Số phiếu giao hàng e.g. "GH-20260328-001"
  customerCode: string;
  customerName: string;
  customerType: 'Khách Sỉ' | 'Khách Lẻ';
  orderIds: string[]; // Danh sách mã đơn hàng trong phiếu giao này
  deliveryDate: string; // YYYY-MM-DD
  deliveredAt: string; // ISO datetime
  driverName?: string; // Người giao hàng
  confirmedBy: string; // Người xác nhận giao / nhận
  note?: string;
  items: DeliveryLineItem[];
  totalQty: number;
  subtotal: number; // Thành tiền hàng thực giao trước thuế
  vatRate: number;
  vatAmount: number;
  invoiceRequested?: boolean;
  totalAmount: number; // Tổng giá trị phải thu của lần giao hàng này (+VAT + điều chỉnh)
  originalTotalAmount?: number; // Giá trị giao hàng ban đầu trước trả hàng/điều chỉnh
  adjustmentAmount?: number; // Điều chỉnh tăng/giảm giá trị phiếu giao
  paidAmount: number; // Số tiền đã được phân bổ thanh toán cho lần giao này
  remainingDebt: number; // Công nợ còn lại của riêng lần giao này = max(0, totalAmount - paidAmount)
  paymentStatus: PaymentStatus;
  paymentTermDays?: number; // Thời hạn thanh toán riêng cho đợt giao này (ngày)
  paymentDueBase?: 'delivery_date' | 'vat_invoice_date' | 'order_date'; // Mốc tính hạn: ngày giao hàng hoặc ngày xuất HĐ VAT
  vatInvoiceDate?: string; // Ngày xuất hóa đơn VAT nếu tính hạn theo ngày xuất HĐ
  dueDate?: string; // Ngày đến hạn thanh toán của riêng phiếu giao này (YYYY-MM-DD)
  returnedQty?: number; // Số lượng hàng trả lại thuộc phiếu này
  idempotencyKey?: string; // Chống lập trùng phiếu khi bấm nhiều lần
  isVoided?: boolean; // Phiếu giao đã hủy do hủy đơn hoặc hủy nhầm phiếu
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PaymentAllocation {
  id: string; // e.g. "ALLOC-..."
  paymentId: string; // ID PaymentTransaction hoặc CustomerAdvance khi ADVANCE_OFFSET
  customerCode: string;
  customerName: string;
  deliveryId?: string; // ID DeliveryRecord được phân bổ
  deliveryNumber?: string; // Số phiếu giao e.g. "GH-20260328-001"
  orderId: string; // ID đơn hàng liên quan
  allocatedAmount: number; // Số tiền phân bổ cho lần giao/đơn này
  targetDebtBefore: number;
  targetDebtAfter: number;
  allocationMode: PaymentAllocationMode;
  allocatedAt: string; // ISO
  createdBy: string;
  note?: string;
  createdAt: string;
}

export interface CustomerAdvance {
  id: string; // e.g. "ADV-..."
  paymentId: string; // Giao dịch PaymentTransaction tạo ra khoản trả trước này
  customerCode: string;
  customerName: string;
  originalAmount: number;
  usedAmount: number;
  remainingAmount: number;
  sourceType: 'overpayment' | 'order_deposit';
  orderId?: string; // Nếu là tiền cọc gắn với đơn cụ thể chưa giao
  status: 'Còn dư' | 'Đã cấn trừ hết';
  receivedAt: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PaymentTransaction {
  id: string; // e.g. "PAY-20260401-001"
  orderId: string; // Mã đơn hàng hoặc chuỗi gộp "DN1, DN2"
  orderIds?: string[]; // Danh sách mã đơn hàng liên quan
  deliveryIds?: string[]; // Danh sách ID lần giao hàng được phân bổ
  customerCode: string;
  customerName: string;
  customerType: 'Khách Sỉ' | 'Khách Lẻ';
  amount: number; // Tổng số tiền thực nhận trong giao dịch này
  allocatedAmount?: number; // Tổng tiền đã phân bổ vào các lần giao hàng / công nợ
  unallocatedAmount?: number; // Tiền trả dư / chưa phân bổ -> ghi vào CustomerAdvance
  allocationMode?: 'FIFO' | 'MANUAL' | 'ADVANCE';
  orderTotalSnapshot?: number; // Tổng công nợ/giá trị tại thời điểm thu
  remainingDebtAfter?: number; // Tổng nợ còn lại của đối tượng sau giao dịch
  method: PaymentMethod; // Tiền mặt | Chuyển khoản
  paidAt: string; // Ngày giờ thực tế nhận tiền (ISO YYYY-MM-DDTHH:mm:ss)
  confirmedBy: string; // Tên người xác nhận giao dịch
  role: UserRole; // Vai trò người xác nhận
  note?: string; // Ghi chú giao dịch / Số bút toán chuyển khoản
  kind: 'payment' | 'deposit' | 'adjustment';
  idempotencyKey?: string; // Chống ghi nhận 2 lần khi double-click hoặc gửi lại
  isReversed?: boolean; // Giao dịch đã bị hủy / điều chỉnh hoàn trả
  reversedAt?: string;
  reversedBy?: string;
  reverseReason?: string;
  createdAt: string;
}

export interface ValueAdjustmentRecord {
  id: string;
  orderId: string;
  deliveryId?: string;
  deliveryNumber?: string;
  customerCode: string;
  customerName: string;
  amountDelta: number; // Âm (-) = giảm trừ / chiết khấu; Dương (+) = phụ thu tăng
  reason: string;
  adjustedAt: string;
  confirmedBy: string;
  previousTotalWithVat: number;
  newTotalWithVat: number;
  surplusAdvanceCreated: number;
  createdAt: string;
}

export interface SalesReturnRecord {
  id: string;
  orderId: string;
  deliveryId?: string;
  deliveryNumber?: string;
  customerCode: string;
  customerName: string;
  returnedAt: string;
  confirmedBy: string;
  reason: string;
  totalReturnedQty: number;
  returnedValueWithVat: number;
  debtReduced: number;
  advanceCreatedAmount: number;
  items: Array<{
    orderItemId?: string;
    productName: string;
    returnQty: number;
    unitPrice: number;
    lineValueWithVat: number;
  }>;
  createdAt: string;
}

export interface VatInvoiceHistoryEntry {
  action: string;
  by: string;
  role?: UserRole;
  at: string;
  note?: string;
}

export interface VatInvoice {
  id: string; // e.g. "VAT-20260401-001"
  invoiceNumber: string; // Số hóa đơn VAT e.g. "0000124" or "HDVAT-2026-001"
  issuedAt: string; // Ngày xuất hóa đơn (YYYY-MM-DD)
  customerCode: string;
  customerName: string;
  customerCompanyName?: string;
  customerTaxCode?: string;
  customerAddress?: string;
  orderIds: string[]; // Danh sách mã đơn gộp trong hóa đơn này
  vatBatchName?: string; // Tên đợt VAT tương ứng (nếu có)
  subtotal: number; // Tổng tiền hàng trước thuế
  vatRate: number; // Thuế suất áp dụng (vd: 0.08 hoặc 0.10)
  vatAmount: number; // Tiền thuế VAT
  totalWithVat: number; // Tổng cộng thanh toán trên hóa đơn VAT
  status: 'Nháp' | 'Đã xuất VAT' | 'Đã hủy';
  createdBy: string;
  notes?: string;
  history: VatInvoiceHistoryEntry[];
  createdAt: string;
  updatedAt?: string;
}

export interface WorkshopBankInfo {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

export type ProductionStage =
  | 'Chưa cọc'
  | 'Chưa may'
  | 'Đang may'
  | 'May xong'
  | 'Giao hàng';

export type ActiveTab =
  | 'dashboard'
  | 'orders'
  | 'production'
  | 'customers'
  | 'payments-history'
  | 'vat-batches'
  | 'print-docs'
  | 'sync-manager';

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
  id: string;
  contractType?: 'HD-02' | 'HD-03';
  contractNumber: string;
  signingDate: string;
  signingLocation?: string;
  customerCode: string;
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
  items: ContractItem[];
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
  depositAmount: number;
  remainingAmount: number;
  depositPercent: number;
  materialCheckDays?: string;
  unitPriceSummaryText?: string;
  vatInclusiveText?: 'chưa gồm thuế GTGT' | 'đã gồm thuế GTGT';
  paymentScheduleText?: string;
  inspectionDays?: string;
  stage1Percent?: number;
  stage2Percent?: number;
  stage3Percent?: number;
  stage4Percent?: number;
  paymentAfterDeliveryDays?: string;
  productionDaysText?: string;
  deliveryLocationText?: string;
  expectedDeliveryDateText?: string;
  shippingPayerText?: string;
  warrantyClaimDays?: string;
  disputeResolutionLocation?: string;
  showAppendixTable?: boolean;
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
  paymentStatus?: string; // 'all' | PaymentStatus
  deadlineWarning: string;
  vatBatch: string;
  category: string;
  month: string;
  year: string;
  vatInvoiceStatus: string;
  sortOrder?: 'desc' | 'asc';
}
