# Tavo: quản lý nhà xe

Tavo là phần mềm cho nhà xe khách tuyến cố định: đội xe và tài xế, tuyến và lịch chạy, điều xe, bán vé (quầy, điện thoại, online), app tài xế, chi phí và lãi lỗ.

Monorepo npm workspaces: `server/` (Node 20+, Express 5, Prisma, PostgreSQL, Zod) và `web/` (React 18, Vite, Tailwind 4, TanStack Query).

## Chạy thử

```
npm install
npm run db:up          # Postgres trong Docker, cổng 5436
cp server/.env.example server/.env
npm run db:migrate
npm run db:seed        # XÓA SẠCH database dev rồi tạo nhà xe mẫu
npm run dev            # API :4100, web :5180
```

Tài khoản mẫu (mật khẩu `123456`): chủ xe 0900000001, văn phòng 0900000003 và 0900000004, tài xế 0900000011…0900000016 (0900000015 kiêm văn phòng), phụ xe 0900000021 và 0900000022 (chưa có GPLX), cộng tác viên 0900000031. Trang đặt vé của khách: http://localhost:5180/book/thao-chi

## Kiểm tra

```
npm run lint
npm run typecheck
npm test               # server dùng database tavo_test
npm run test:e2e       # Playwright, database tavo_e2e, cổng 4300 / 5300
```

## Vai trò

Một người có thể giữ nhiều vai trò (nhà xe nhỏ thường kiêm nhiệm), quyền là hợp quyền các vai trò. Chủ nhà xe chỉ ghép thêm tài xế, phụ xe. Tài xế và phụ xe chung một vai trò, lái hay phụ chọn ở từng chuyến (xếp người chưa có GPLX lái thì có cảnh báo). Người vừa có vai trò quản lý vừa là tài xế, phụ xe dùng được cả trang quản lý và app tài xế, chuyển qua lại bằng nút trên menu.

| Vai trò | Làm được |
|---|---|
| Chủ nhà xe | mọi thứ: xe, sơ đồ ghế, tuyến, lịch chạy, điều xe, bán vé, chi phí, lãi lỗ, nhân viên, cài đặt |
| Văn phòng | phòng vé kiêm kế toán: bán, thu tiền, đổi, hủy vé, chi phí, lãi lỗ, cộng tác viên |
| Tài xế, phụ xe | app tài xế `/driver`: chuyến của mình, khách theo điểm đón, lên xe, thu tiền mặt, ghi chi phí dọc đường |
| Cộng tác viên | app `/ctv` (nếu được cấp tài khoản): xem ghế trống, đặt vé cho khách, xem vé và hoa hồng của mình |

## Quy tắc chính

- Lịch chạy (giờ, ngày trong tuần, xe và tài xế mặc định) tự sinh chuyến từ hôm nay tới 60 ngày tới. Sửa lịch thì chuyến sắp tới chưa bán vé được tạo lại; chuyến đã có vé giữ nguyên.
- Mỗi ghế trên một chuyến chỉ có một vé còn hiệu lực (index riêng trong database), nên hai người bán cùng lúc thì một người bị từ chối.
- Khách đặt online được giữ chỗ trong `holdMinutes` phút (mặc định 15). Quá hạn mà chưa xác nhận thì ghế tự nhả. Khi xe xuất bến, giữ chỗ chưa xác nhận bị hủy.
- Đổi xe khác sơ đồ chỉ được khi mọi ghế đã bán có trên xe mới. Chuyến còn vé thì không hủy được: phải chuyển khách sang chuyến khác trước.
- Điều xe cảnh báo: chưa có xe hoặc tài xế, xe trùng giờ (tính 30 phút quay đầu), tài xế trùng giờ, giấy tờ xe hết hạn, GPLX hết hạn, xe đang bảo dưỡng.
- Cộng tác viên ăn hoa hồng cố định mỗi vé (phòng vé sửa được khi bán). Nhà xe thu hết tiền vé; hoa hồng chỉ tính cho ghế còn hiệu lực của lượt đặt đã thu tiền. Còn nợ CTV = hoa hồng đã tính − các lần đã trả. Phòng vé bán hộ (kênh "Qua cộng tác viên") hoặc CTV tự đặt ở `/ctv`; vé CTV tự đặt là đã đặt, chưa thu.
- Lãi lỗ: doanh thu là tiền vé đã thu trừ tiền đã hoàn, tính theo ngày chạy. Chi phí gồm các khoản ghi cho chuyến, cho xe, chi chung, tiền công tài xế, phụ xe của chuyến đã chạy, và hoa hồng cộng tác viên.
