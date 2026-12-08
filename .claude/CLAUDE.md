# Tavo: quản lý nhà xe

Xem README.md (lệnh, vai trò, quy tắc nghiệp vụ). Trả lời và viết commit bằng tiếng Việt.

- Kiến trúc server giống Tomova: `routes/` chỉ parse bằng Zod và gọi service; `services/` chứa nghiệp vụ, transaction, `audit()`; `lib/` là hàm thuần (giờ VN, sơ đồ ghế, trùng lịch, lãi lỗ, VietQR). Mọi truy vấn lọc theo `orgId` của người đăng nhập.
- Giờ Việt Nam: dùng `lib/time.ts` (cột `@db.Date` là nửa đêm UTC của ngày đó). Tiền là số nguyên VND.
- Web: `features/<tính năng>/`, hook trong `hooks.ts`; màu chỉ dùng class trong `index.css` (brand cam #E2572B, ok cho trạng thái tốt, accent cho cảnh báo, slate; nền tối dùng `.brand-surface`), không viết mã màu trong component. Kiểm tra ở 390px.
- Database dev `tavo` (cổng 5436), test `tavo_test`, e2e `tavo_e2e`. `npm run db:seed` xóa sạch database dev.
- Không dùng dữ liệu người thật trong dữ liệu mẫu.
