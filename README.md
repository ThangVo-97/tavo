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

Tài khoản mẫu (mật khẩu `123456`): chủ xe 0900000001, văn phòng 0900000003 và 0900000004, tài xế 0900000011…0900000016, phụ xe 0900000021 và 0900000022 (chưa có GPLX), cộng tác viên 0900000031. Trang giới thiệu, đặt vé của nhà xe (ảnh xe thật ở đầu trang, tải lên ở Cài đặt > Ảnh xe; lướt xuống có thanh "Đặt vé ngay" bám theo): http://localhost:5180/book/thao-chi. Dữ liệu mẫu không có ảnh xe.

## Kiểm tra

```
npm run lint
npm run typecheck
npm test               # server dùng database tavo_test
npm run test:e2e       # Playwright, database tavo_e2e, cổng 4300 / 5300
```

## Vai trò

Mỗi người một vai trò. Tài xế, phụ xe không dùng máy tính nên chỉ có app tài xế trên điện thoại, không kiêm chủ nhà xe hay văn phòng. Tài xế và phụ xe chung một vai trò, lái hay phụ chọn ở từng chuyến (xếp người chưa có GPLX lái thì có cảnh báo). Văn phòng dùng điện thoại dọc thì vào thẳng app bán vé `/m`; xoay ngang (hoặc iPad, máy tính) thì tự sang bản đầy đủ, xoay dọc lại thì về `/m`, không có nút chọn. iPad dùng bản đầy đủ: iPad dọc có thanh menu hẹp bên trái, bán vé chia hai cột (danh sách chuyến, sơ đồ ghế). App tài xế trên iPad: danh sách chuyến xếp lưới; trong chuyến, iPad ngang chia cột trái (trạng thái, thao tác, chi phí) và cột phải (khách theo điểm đón, hai thẻ một hàng).

| Vai trò | Làm được |
|---|---|
| Chủ nhà xe | mọi thứ: xe, sơ đồ ghế, tuyến, lịch chạy, điều xe, bán vé, chi phí, lãi lỗ, nhân viên, cài đặt |
| Văn phòng | phòng vé kiêm kế toán: bán, thu tiền, đổi, hủy vé, chi phí, lãi lỗ, cộng tác viên |
| Tài xế, phụ xe | chỉ app tài xế `/driver` trên điện thoại, chỉ việc trên xe: chuyến của mình, khách theo điểm đón, lên xe (từng người hoặc cả điểm đón một lần), khách không đi, đổi ghế, thu tiền mặt, bán cho khách vẫy dọc đường, hàng gửi (lên xe, giao, thu cước, nhận hàng dọc đường), chỉ đường tới điểm đón, gọi văn phòng, báo sự cố, ghi chi phí dọc đường |
| Cộng tác viên | app `/ctv` (nếu được cấp tài khoản): xem ghế trống, đặt vé cho khách, xem vé và hoa hồng của mình |

## Quy tắc chính

- Lịch chạy (giờ, ngày trong tuần, xe và tài xế mặc định) tự sinh chuyến từ hôm nay tới 60 ngày tới. Sửa lịch thì chuyến sắp tới chưa bán vé được tạo lại; chuyến đã có vé giữ nguyên.
- Mỗi chiều là một tuyến riêng (dữ liệu mẫu có Phú Yên – Sài Gòn và chiều về Sài Gòn – Phú Yên). Nút "Tạo chiều về" ở trang Tuyến điền sẵn tuyến đảo ngược điểm dừng để xem lại rồi lưu. Lịch không bắt buộc gắn xe: dữ liệu mẫu cho xe chạy theo cặp cùng loại (07:30 ⇄ 08:00, 19:30 ⇄ 18:00, 20:30 ⇄ 20:00), hôm nay xe này đi Phú Yên → Sài Gòn thì xe kia về Sài Gòn → Phú Yên, hôm sau đổi chiều; xếp sẵn xe, tổ lái từ 14 ngày trước tới 7 ngày tới, xa hơn thì điều xe tự xếp. Một tuyến không có hai giờ chạy trùng giờ xuất bến; xe, tài xế mặc định không được gắn vào hai giờ chạy chồng nhau (tính thời gian chạy và 30 phút quay đầu, cả chuyến đêm Chủ nhật sang thứ Hai). Sửa lịch thì chuyến sắp tới chưa bán vé đổi theo, nhưng xe, tổ lái điều xe đã tự xếp vẫn giữ. Giờ chạy không cố định xe thì trang Tuyến ghi "Xe luân phiên" kèm chuyến sắp tới đã xếp xe, tài xế nào (chưa xếp thì báo màu vàng).
- Mỗi ghế trên một chuyến chỉ có một vé còn hiệu lực (index riêng trong database), nên hai người bán cùng lúc thì một người bị từ chối.
- Khách đặt online được giữ chỗ trong `holdMinutes` phút (mặc định 15). Quá hạn mà chưa xác nhận thì ghế tự nhả. Khi xe xuất bến, giữ chỗ chưa xác nhận bị hủy.
- Đổi xe khác sơ đồ chỉ được khi mọi ghế đã bán có trên xe mới. Chuyến còn vé thì không hủy được: phải chuyển khách sang chuyến khác trước.
- Trạng thái chuyến theo nút tài xế bấm (đón khách, xuất bến, tới bến cuối; xuất bến và tới bến hỏi lại cho chắc). Chỉ bắt đầu được từ 3 tiếng trước giờ chạy, và xe, tài xế không còn ở chuyến khác chưa báo tới bến. Tổng quan có "Xe đang ở đâu": đang chạy (quá giờ tới 30 phút chưa báo thì nhắc), đang đón khách, ở bến nào từ lúc nào, bảo dưỡng; xe đang ở bến khác bến xuất phát của chuyến kế tiếp thì cảnh báo. Văn phòng tự tải lại mỗi 10–15 giây.
- Chuyến tăng cường tạo một lần cho nhiều ngày: chọn từ ngày tới ngày (tối đa 60 ngày tới), tick từng ngày hoặc theo thứ. Ngày đã qua, đã có chuyến cùng tuyến cùng giờ, xe hay người trùng chuyến khác thì khóa và ghi lý do; có ngày không tạo được thì không tạo ngày nào. Tick "Có chuyến quay đầu" thì mỗi ngày có thêm chuyến chiều về (ví dụ Phú Yên → Sài Gòn rồi Sài Gòn → Phú Yên), cùng xe, tổ lái; giờ quay đầu rơi vào cùng ngày nếu xe tới bến đủ 30 phút trước đó, không thì hôm sau; chuyến về hôm trước chưa tới thì hôm sau không cho chạy cùng xe.
- Xếp chuyến: nhiều tài xế lái, nhiều phụ xe. Xe, tài xế, phụ xe đã có chuyến khác chồng giờ (tính cả 30 phút quay đầu) bị khóa trong danh sách chọn, ghi rõ trùng chuyến nào; server cũng chặn khi lưu (cả khi đổi giờ chuyến). Xếp trùng có sẵn từ lịch cố định vẫn giữ và hiện cảnh báo.
- Điều xe cảnh báo: chưa có xe hoặc tài xế, xe trùng giờ (tính 30 phút quay đầu), tài xế trùng giờ, giấy tờ xe hết hạn, GPLX hết hạn, xe đang bảo dưỡng; tài xế báo sự cố (tới khi báo đã xong) hoặc báo khách không có mặt ở điểm đón.
- Cộng tác viên ăn hoa hồng cố định mỗi vé (phòng vé sửa được khi bán). Nhà xe thu hết tiền vé; hoa hồng chỉ tính cho ghế còn hiệu lực của lượt đặt đã thu tiền. Còn nợ CTV = hoa hồng đã tính − các lần đã trả. Phòng vé bán hộ (kênh "Qua cộng tác viên") hoặc CTV tự đặt ở `/ctv`; vé CTV tự đặt là đã đặt, chưa thu.
- Lãi lỗ: doanh thu là tiền vé đã thu trừ tiền đã hoàn, tính theo ngày chạy. Chi phí gồm các khoản ghi cho chuyến, cho xe, chi chung, tiền công tài xế, phụ xe của chuyến đã chạy, và hoa hồng cộng tác viên.
- Hàng gửi theo xe (`/parcels`, quyền bán vé): văn phòng nhận hàng cho chuyến chưa xuất bến, mã đơn bắt đầu bằng H. Người gửi trả thì thu ngay (tiền mặt hoặc chuyển khoản); người nhận trả thì thu khi giao, chưa thu không giao được. Tài xế báo hàng lên xe (từng đơn hoặc tất cả), xe xuất bến rồi thì không bỏ đánh dấu được; nhận hàng dọc đường khi xe đang đón khách hoặc đang chạy (hàng lên xe ngay, người gửi trả tiền mặt). Hàng chưa lên xe thì chuyển sang chuyến khác cùng tuyến hoặc hủy (đã thu thì hoàn đủ); chuyến còn hàng chưa giao không hủy được; xe xuất bến mà còn hàng ở bến thì Điều xe cảnh báo. Cước đã thu tính vào doanh thu chuyến, tiền người thu đang giữ và "đã thu hôm nay".
- Thông báo (chuông ở menu, app văn phòng `/m`, app tài xế): khách giữ chỗ online và CTV đặt vé báo người có quyền bán vé; tài xế báo sự cố báo người điều xe; được xếp vào chuyến, bị bỏ ra, chuyến đổi giờ hoặc đổi xe, chuyến hủy báo người trong tổ lái; xe xuất bến còn hàng ở bến báo văn phòng; giấy tờ xe, bằng lái còn 30 ngày, còn 7 ngày, đã hết hạn báo chủ xe (bằng lái báo cả tài xế), mỗi mốc một lần, máy chủ quét lúc khởi động rồi mỗi 6 tiếng. Người tự làm thao tác thì không nhận. Bật thông báo đẩy trên từng máy trong bảng thông báo: cần khóa VAPID trong `server/.env` (`npx web-push generate-vapid-keys`), trang chạy HTTPS (hoặc localhost); iPhone phải thêm Tavo vào màn hình chính trước. Đăng xuất thì máy thôi nhận thông báo của tài khoản đó; máy trả lỗi 404/410 thì tự bỏ đăng ký.
