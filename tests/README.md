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
Trace rules từ ca thiếu quyền khóa nằm ở `.tmp/qa-denied-lock-rule-coverage.txt` (nội dung HTML).

## Các trường hợp kiểm tra

- Cọc 7.500.000 đ, giao 120 áo đơn giá 150.000 đ (VAT 0), thu 10.500.000 đ: hai phiếu thu, nợ đơn và nợ phiếu giao bằng 0.
- Ngày nhập 18/12/2026 được giữ nguyên từ ô nhập, payload tới bản ghi giao hàng.
- Lỗi quyền đọc khóa và lỗi quyền ghi phiếu thu không để lại tiền, công nợ, khoản trả trước hay khóa dở dang.
- Thử lại cùng khóa hoặc hai yêu cầu đồng thời chỉ tạo một phiếu thu.
- Dữ liệu cũ không ghi đè số dư mới trên máy chủ.
- Biểu mẫu báo đơn đã lưu/cọc chưa ghi nhận và thử lại cọc mà không tạo lại đơn.
- Nút “In phiếu thu” gọi in; nội dung không bị giới hạn chiều cao của modal khi xuất PDF.

## Deploying Firestore rules

In Firebase Console, select the database configured by the application. Compare the deployed rules and update the `match /payment_idempotency/{idempotencyKey}` block from `firestore.rules` alongside the application changes.

The new block permits individual lock reads and completed locks created with the corresponding receipt or delivery in the same transaction. Lock updates, deletion, listing, and standalone processing locks are denied.

Compare other collection rules before replacing the entire deployed rules file. Verify permissions and reconcile existing records before recording real payments.

Firebase documentation: [transactions](https://firebase.google.com/docs/firestore/manage-data/transactions), [rules testing](https://firebase.google.com/docs/firestore/security/test-rules-emulator).