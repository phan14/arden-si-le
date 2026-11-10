# Kế hoạch Triển khai: Hệ thống Quản lý Đơn hàng & Sản xuất May mặc (Garment Order Management System)

Chuyển đổi toàn diện file Google Sheet quản lý 57 đơn hàng may mặc thành ứng dụng web chuyên nghiệp, hiện đại, hỗ trợ quản lý tiến độ sản xuất, công nợ, đợt xuất gộp VAT, in ấn phiếu xuất kho và đồng bộ đám mây Firebase.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> **Các lựa chọn đã xác nhận qua tương tác:**
> 1. **Lưu trữ & Đồng bộ**: Đồng bộ cơ sở dữ liệu đám mây Firebase Firestore cho phép nhiều máy tính/điện thoại truy cập đồng thời, kèm tính năng Xuất/Nhập Excel (XLSX/CSV) dự phòng an toàn.
> 2. **Bố cục chính**: Bảng đơn hàng thông minh (Smart High-Density Data Grid) kết hợp Dashboard KPI số liệu tài chính & sản xuất.
> 3. **Tính năng bổ sung**: Tích hợp module Quản lý đợt xuất gộp hóa đơn VAT và In ấn chuyên nghiệp (Phiếu giao hàng / xuất kho, Phiếu nhận cọc, Bảng kê VAT gộp chuẩn A4).

---

### 1. Tổng quan & Giá trị Cốt lõi (Overview & Core Concept)

- **Mục tiêu**: Giải quyết sự cồng kềnh, dễ nhầm lẫn công thức và khó cộng tác trên Google Sheet khi quy mô đơn hàng tăng, mang lại giao diện quản lý đơn hàng xưởng may tinh gọn, bảo mật và chuẩn hóa quy trình.
- **Đối tượng sử dụng**: Chủ xưởng may, quản lý sản xuất, kế toán kho - công nợ và bộ phận bán hàng/chăm sóc khách hàng (như khách hàng Ngọc Việt, Nhã Viên...).
- **Giá trị cốt lõi**:
  - Tự động hóa các công thức tính toán: Hạn bàn giao trừ ngày Chủ Nhật, cảnh báo đơn sắp đến hạn/trễ hạn, tính thành tiền dự kiến vs thực tế khi phát sinh chênh lệch số lượng giao, tự động tính thuế VAT (8%, 13%), tiền cọc 50% và công nợ.
  - Quản lý theo "Đợt xuất gộp VAT" (Đợt 1, Đợt 2... Đợt 7) đặc thù của xưởng may khi xuất hóa đơn đỏ cho các công ty lớn.
  - Khởi tạo đầy đủ 57 đơn hàng thực tế sẵn có từ Google Sheet để người dùng có thể tiếp tục công việc ngay mà không bị gián đoạn.

---

### 2. Trải nghiệm Người dùng & Thiết kế Giao diện (User Experience & Visual Design)

- **Bố cục Không gian (Spatial Layout)**:
  - Thiết kế theo chuẩn SaaS & Dashboard chuyên nghiệp: Cột điều hướng bên trái (Sidebar) $240\text{px}$ có thể thu gọn, Thanh công cụ trên (Top Bar) hiển thị breadcrumb, tìm kiếm toàn cục, nút Thêm đơn hàng mới và trạng thái kết nối.
  - Không gian làm việc chính chia thành 4 tab/màn hình chức năng:
    1. **Tổng quan (Dashboard & Analytics)**: 6 thẻ KPI tài chính chính xác (Tổng đơn, Tổng SL đặt, Tổng SL giao, Doanh thu TT, Tổng thanh toán, Tiền cọc đã thu, Công nợ tồn), biểu đồ tiến độ sản xuất và cơ cấu chất liệu vải (Jean, Kate, Oxy Ford, Kaki, Linen...).
    2. **Đơn hàng (Orders Grid)**: Bảng dữ liệu mật độ cao (38px row height), thanh công cụ lọc đa chiều (Khách hàng, Trạng thái: Đang SX / Đã giao, Cảnh báo hạn: Đúng hạn / Trễ hạn, Đợt VAT: Đợt 1 - 7, Tháng/Năm). Hỗ trợ xem chi tiết đơn, sửa nhanh (Inline edit), và xóa/nhân bản.
    3. **Đợt xuất gộp VAT (VAT Batching)**: Gom đơn hàng theo từng đợt xuất hóa đơn, hiển thị tổng tiền hàng, thuế suất (8%, 13%), trạng thái xuất (Chờ xuất gộp, Đã xuất gộp, Chưa xuất) và thao tác đổi trạng thái hàng loạt.
    4. **In ấn & Chứng từ (Print & Export)**: Xem trước và in Phiếu giao hàng / xuất kho giao cho khách hàng có chữ ký nhận, Bảng kê chi tiết đơn hàng xuất hóa đơn VAT, hỗ trợ xuất file Excel đầy đủ.
- **Bộ màu & Typography (Frontend Design Compliance)**:
  - Gam màu chủ đạo: Nền trắng sạch (`#F8FAFC` / `#FFFFFF`), viền mảnh tinh tế (`border-slate-200`), màu nhấn Navy Slate (`#0F172A`) tạo cảm giác tin cậy, chuyên nghiệp cho doanh nghiệp sản xuất.
  - Màu ngữ nghĩa dữ liệu:
    - Xanh lục (`#16A34A`): Hoàn thành, Đã giao, Đã xuất gộp.
    - Xanh dương (`#2563EB`): Đang sản xuất, Đúng hạn.
    - Hổ phách/Vàng (`#D97706`): Sắp đến hạn, Chờ xuất gộp.
    - Đỏ Crimson (`#DC2626`): Quá hạn / Trễ hạn, nợ tồn.
  - Phông chữ: `Plus Jakarta Sans` cho tiêu đề và giao diện, kết hợp `JetBrains Mono` / `tabular-nums` cho toàn bộ số liệu tiền tệ, số lượng và ngày tháng để căn thẳng hàng tuyệt đối.
  - Tuyệt đối tuân thủ quy tắc Zero-Pill: Không dùng pill badge lộn xộn; trạng thái hiển thị bằng typography rõ ràng kèm ký hiệu màu chuẩn mực.

---

### 3. Quyết định Sản phẩm & Kiến trúc Kỹ thuật (Key Product Decisions)

- **Quyết định 1: Cơ chế tính ngày hoàn thành trừ Chủ Nhật**:
  - *Phương pháp*: Cài đặt thuật toán tính `addWorkingDays(startDate, days, excludeSundays = true)` chuẩn xác theo đúng công thức của file Google Sheet hiện tại để ngày bàn giao tự động luôn trùng khớp 100% với thực tế vận hành xưởng.
- **Quyết định 2: Tách biệt SL Đặt vs SL Giao thực tế**:
  - *Phương pháp*: Ngành may mặc thường có tỷ lệ hao hụt hoặc dư vải (ví dụ đặt 100 cái nhưng may thực tế 112 cái hoặc 120 cái). Hệ thống tự động tính:
    - `Thành tiền dự kiến = SL đặt * Đơn giá`
    - `Thành tiền thực tế = SL giao thực tế * (Đơn giá mới || Đơn giá)`
    - `Thuế VAT = Thành tiền thực tế * Thuế suất`
    - `Tổng thanh toán = Thành tiền thực tế + VAT`
    - `Tiền cọc = 50% * Thành tiền dự kiến` (trừ trường hợp vải khách ghi chú không cọc)
    - `Công nợ = Tổng thanh toán - Tiền cọc` (được cập nhật khi khách tất toán).
- **Quyết định 3: Lưu trữ Firebase Firestore kết hợp Local Fallback**:
  - *Phương pháp*: Thiết lập Firebase Firestore để dữ liệu tự động lưu trên mây. Nếu người dùng mở app lúc offline hoặc chưa đăng nhập, hệ thống duy trì cơ chế Offline-first lưu trên LocalStorage với toàn bộ 57 đơn mẫu ban đầu, giúp xưởng không bao giờ bị gián đoạn công việc.

---

### 4. Kiến trúc Hệ thống & Dữ liệu (Technical Architecture)

```
┌────────────────────────────────────────────────────────────────────────┐
│                        GARMENT ORDER WEB APP                           │
├────────────────────────────────────────────────────────────────────────┤
│  Top Bar: Breadcrumbs | Global Search | Thêm đơn mới | Xuất/Nhập Excel │
├───────────────────┬────────────────────────────────────────────────────┤
│  Sidebar          │  Main Content Viewport                             │
│  - Tổng quan KPI  │  ┌──────────────────────────────────────────────┐  │
│  - Sổ đơn hàng    │  │ [Dashboard / Orders Grid / VAT / In ấn]      │  │
│  - Đợt gộp VAT    │  │ - Bộ lọc nâng cao (KH, Trạng thái, Đợt, Ngày)│  │
│  - Phiếu & In ấn  │  │ - Bảng dữ liệu mật độ cao (Virtual Scroll)   │  │
│  - Cấu hình xưởng │  │ - Modal tạo/sửa đơn với tự động tính toán    │  │
│                   │  └──────────────────────────────────────────────┘  │
├───────────────────┴────────────────────────────────────────────────────┤
│  State & Sync Engine                                                   │
│  - Firebase Firestore (Cloud Database & Real-time onSnapshot)          │
│  - Local Cache & Seed Engine (Nạp sẵn 57 đơn hàng từ Google Sheet)     │
│  - XLSX Exporter & Formatter (Đọc/Ghi file Excel tương thích GG Sheet) │
└────────────────────────────────────────────────────────────────────────┘
```

#### Mô hình Thực thể Dữ liệu (Data Model)
- **Order (Đơn hàng)**:
  - `id`: Mã đơn (DN1 -> DN57)
  - `customerCode`: Mã KH (KH001, KH002)
  - `customerName`: Tên KH (Ngọc Việt, Nhã Viên...)
  - `orderDate`: Ngày đặt (YYYY-MM-DD)
  - `startDate`: Ngày bắt đầu (YYYY-MM-DD)
  - `durationDays`: Số ngày hoàn thành (mặc định 14 ngày)
  - `deadline`: Hạn bàn giao tự động (trừ Chủ Nhật)
  - `isConfirmed`: Đã chốt (boolean)
  - `productName`: Tên sản phẩm (Áo sơ mi kate, Quần short...)
  - `category`: Loại (Áo / Quần)
  - `material`: Chất liệu (JEAN, KATE, OXY FORD, TÂY, KAKI, LINEN)
  - `color`: Màu sắc
  - `size`: Size (1, 2 hoặc S, M, L)
  - `orderQty`: Số lượng đặt
  - `deliveredQty`: Số lượng giao thực tế
  - `unitPrice`: Đơn giá (VND)
  - `newPrice`: Đơn giá mới (nếu có điều chỉnh)
  - `vatRate`: Thuế suất (0.08 hoặc 0.13)
  - `vatBatch`: Đợt xuất gộp VAT (Đợt 1, Đợt 2,...)
  - `vatStatus`: Trạng thái HĐ VAT (Chờ xuất gộp, Đã xuất gộp, Chưa xuất)
  - `deposit`: Tiền cọc (mặc định 50%)
  - `remainingDebt`: Công nợ còn lại
  - `status`: Trạng thái (Đang SX, Hoàn thành, Đã giao)
  - `notes`: Ghi chú riêng

---

### 5. Các bước Triển khai Chi tiết (Implementation Phases)

1. **Khởi tạo Dữ liệu & Công thức (Data & Math Core)**:
   - Chuyển đổi chính xác 57 dòng CSV đã cung cấp thành cấu trúc dữ liệu JSON sạch.
   - Viết các hàm logic tính ngày bàn giao (loại trừ Chủ Nhật), cảnh báo hạn bàn giao, và tính toán tài chính (tổng tiền, VAT, tiền cọc, công nợ).
2. **Cấu hình Firebase Firestore**:
   - Gọi công cụ thiết lập `set_up_firebase` / `show_aistudio_ui` để kích hoạt Firestore lưu trữ đám mây.
   - Tạo `firebase-blueprint.json` và cấu hình bảo mật `firestore.rules`.
3. **Phát triển Giao diện Dashboard & Thống kê**:
   - 6 thẻ KPI tổng quan hàng đầu đồng bộ số liệu chính xác từ bảng dữ liệu.
   - Biểu đồ phân tích sản xuất theo chất liệu, loại sản phẩm và tiến độ hoàn thành.
4. **Phát triển Bảng Quản lý Đơn hàng Thông minh**:
   - Bảng phân trang/lọc đa tiêu chí, tìm kiếm tức thì theo mã đơn, tên sản phẩm, khách hàng.
   - Modal Thêm mới / Chỉnh sửa đơn hàng với tính toán tự động realtime khi nhập số lượng và giá.
   - Hộp thoại xác nhận thay đổi và đánh dấu đã giao hàng.
5. **Phát triển Module Quản lý Đợt xuất gộp VAT & In ấn**:
   - Bảng tổng hợp theo từng Đợt (Đợt 1, Đợt 2... Đợt 7) hiển thị tổng tiền, số lượng và nút chuyển trạng thái "Đã xuất gộp".
   - Mẫu in Phiếu xuất kho / Giao hàng chuẩn văn phòng có thể in trực tiếp hoặc lưu file PDF.
   - Bộ công cụ Xuất file Excel (.xlsx / .csv) tải về máy bất cứ lúc nào.
6. **Kiểm thử & Tối ưu**:
   - Kiểm tra đối chiếu số liệu tổng kết (Tổng thanh toán `961.726.650 ₫`, Tổng SL giao `5.387`, Tiền cọc `378.475.000 ₫`) đảm bảo chính xác 100% so với Google Sheet ban đầu.
   - Biên dịch và kiểm tra hiển thị mượt mà trên cả máy tính lẫn thiết bị di động.
