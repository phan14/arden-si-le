# Kiểm thử thu tiền và giao hàng

Các kiểm thử chỉ dùng Firestore Emulator, dự án `demo-arden-qa`. Không chạy ghi thử vào production thật.

## Chạy lại

1. Chạy Firestore Emulator với Java 21 và Firebase CLI:
   `firebase emulators:start --only firestore --project demo-arden-qa --config tests/firebase-emulator.json`
2. Trong PowerShell, đặt `$env:VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085'`, rồi chạy
   `npm run dev -- --port 3001 --host 127.0.0.1 --strictPort --bypass-lock`.
   Biến này chỉ có tác dụng trong development và tự chuyển sang dự án demo.
3. Mở Chrome với hồ sơ thử riêng, `--headless=new --remote-debugging-port=9334 --user-data-dir=<thư mục thử>`.
4. Cài `playwright-core` ở thư mục công cụ riêng; đặt biến `PLAYWRIGHT_MODULE` trỏ tới `index.mjs` của gói.
   Nếu bỏ qua biến này, runner dùng `.tmp/playwright-core/package/index.mjs`.
5. Chạy `node tests/run-financial-workflow.mjs` từ thư mục gốc dự án.

Runner xóa dữ liệu dự án **demo** giữa các ca, chặn truy cập Firebase thật từ trình duyệt thử,
và khôi phục rules local sau khi kết thúc. PDF mẫu nằm ở `.tmp/qa-receipt.pdf`.

## Các trường hợp kiểm tra

- Cọc 7.500.000 đ, giao 120 áo đơn giá 150.000 đ (VAT 0), thu 10.500.000 đ: hai phiếu thu, nợ đơn và nợ phiếu giao bằng 0.
- Ngày nhập 18/12/2026 được giữ nguyên từ ô nhập, payload tới bản ghi giao hàng.
- Thử lại cùng khóa hoặc hai yêu cầu đồng thời chỉ tạo một phiếu thu.
- Dữ liệu cũ không ghi đè số dư mới trên máy chủ.
- Biểu mẫu báo đơn đã lưu/cọc chưa ghi nhận và thử lại cọc mà không tạo lại đơn.
- Nút “In phiếu thu” gọi in; nội dung không bị giới hạn chiều cao của modal khi xuất PDF.

## VAT at dispatch

Order estimates and deposits exclude VAT. Both dispatch forms default to no invoice request; selecting an invoice request applies the chosen rate to that dispatch only. Receipt and bill views use the saved dispatch tax instead of a print-time tax switch. `Order.deliveryVatAmount` preserves the accumulated tax across dispatches with different rates; older orders without this field retain their existing calculation until a dispatch is recorded.

The emulator suite covers no invoice request (even for an old order with an 8% default), explicit 0/8/10% rates, deposit offsets and full settlement, both dispatch forms, receipt and bill rate labels, mixed-rate partial deliveries, adjustments, voids and returns.

## Lock-free financial writes

Payments and deliveries no longer read or write `payment_idempotency`. No deployment of lock rules is required. The regression test denies lock access and verifies the full deposit, delivery and settlement workflow without creating locks. Receipt and balance writes remain atomic; concurrent stale writes are rejected. Existing local receipt checks still avoid resubmitting an already cached payment.
