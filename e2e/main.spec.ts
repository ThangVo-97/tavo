import { expect, test } from "@playwright/test";
import { login, noOverflow, testPng, tomorrow } from "./helpers";

test("phòng vé bán 2 vé thu tiền mặt, hủy 1 ghế hoàn tiền", async ({ page }) => {
  // bản bán vé đầy đủ (màn rộng); điện thoại dọc tự vào app /m, có test riêng bên dưới
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, "0900000003");
  await page.goto(`/tickets?date=${tomorrow()}`);
  // chuyến 07:30 Phú Yên – Sài Gòn ngày mai
  await page.getByRole("button", { name: /07:30.*Phú Yên – Sài Gòn/ }).click();
  const free = page.locator('button[aria-label^="Ghế "]:not([aria-label*=","])');
  const a = (await free.nth(0).getAttribute("aria-label"))!.replace("Ghế ", "");
  const b = (await free.nth(1).getAttribute("aria-label"))!.replace("Ghế ", "");
  await free.nth(0).click();
  await page.getByRole("button", { name: `Ghế ${b}`, exact: true }).click();
  await page.getByLabel("Số điện thoại").fill("0988 111 222");
  await expect(page.getByLabel("Số điện thoại")).toHaveValue("0988111222"); // chỉ giữ chữ số
  await page.getByRole("radio", { name: "Anh" }).check();
  await page.getByLabel("Tên khách").fill("trần e hai e");
  await noOverflow(page);
  await page.getByRole("button", { name: "Thu tiền mặt" }).click();
  // có thu tiền thì hỏi xác nhận: tóm tắt khách, ghế, số tiền
  const ok = page.getByRole("dialog", { name: "Xác nhận thu tiền mặt" });
  await expect(ok).toContainText("700.000đ");
  await expect(ok).toContainText("Anh Trần E Hai E · 0988 111 222");
  await ok.getByRole("button", { name: "Đã thu tiền" }).click();
  await expect(page.getByText(`Đã bán ghế ${[a, b].sort().join(", ")} cho anh E, đã thu tiền mặt`)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0); // bán xong không tự mở vé
  await page.getByRole("button", { name: `Ghế ${a},`, exact: false }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).not.toContainText("Đã lên xe"); // xe chưa đón khách
  await expect(dlg).toContainText("Đã thu tiền");
  await expect(dlg).toContainText("Anh Trần E Hai E");
  await dlg.getByRole("button", { name: "Hủy vé" }).click();
  await dlg.getByRole("checkbox", { name: a }).uncheck();
  await expect(dlg.getByLabel("Hoàn lại cho khách")).toHaveValue("350.000");
  await dlg.getByRole("button", { name: "Hủy 1 ghế" }).click();
  await expect(dlg).toContainText("đã hoàn 350.000đ");
  await expect(dlg).toContainText(`Ghế đã hủy${b}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: `Ghế ${b}`, exact: true })).toBeVisible(); // ghế trống lại
  await expect(page.getByRole("button", { name: `Ghế ${a}`, exact: false })).toContainText("anh E"); // ô ghế: xưng hô + tên
  await expect(page.getByRole("button", { name: `Ghế ${a}`, exact: false })).toContainText("1222");
  // đặt chỗ, thu sau: không mở vé, ghế thành "đã đặt, chưa thu"
  await page.getByRole("button", { name: `Ghế ${b}`, exact: true }).click();
  await page.getByLabel("Số điện thoại").fill("0988333444");
  await page.getByRole("radio", { name: "Chị" }).check();
  await page.getByLabel("Tên khách").fill("Lê Thị Ba");
  await page.getByRole("button", { name: "Đặt chỗ, thu sau" }).click();
  await expect(page.getByText(`Đã đặt ghế ${b} cho chị Ba, thu sau`)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Ghế ${b}, Đã đặt, chưa thu, chị Ba` })).toBeVisible();
});

test("khách đặt online, xem vé có VietQR; phòng vé tìm mã và xác nhận", async ({ page, browser }) => {
  await page.goto("/book/thao-chi");
  await page.getByLabel("Tuyến").selectOption({ label: "Phú Yên – Sài Gòn" });
  await page.getByLabel("Ngày đi").fill(tomorrow());
  // chọn điểm đón ngay lúc tìm chuyến: giờ hiện là giờ xe tới điểm đón
  await page.getByLabel("Điểm đón").selectOption({ label: "Đông Hòa" });
  await page.getByRole("button", { name: /^21:05.*Đón tại Đông Hòa · xe xuất bến 20:30/ }).click();
  await page.locator('button[aria-label^="Ghế "]:not([disabled])').first().click();
  await page.getByRole("radio", { name: "Chị" }).check();
  await page.getByLabel("Họ tên").fill("Khách Online E2E");
  await page.getByLabel("Số điện thoại").fill("0977000111");
  await expect(page.getByLabel("Điểm đón")).toHaveValue(/\d+/); // mang sẵn từ bước tìm chuyến
  await expect(page.getByLabel("Điểm đón").locator("option:checked")).toHaveText(/^Đông Hòa/);
  await noOverflow(page);
  await page.getByRole("button", { name: "Giữ chỗ" }).click();
  await expect(page).toHaveURL(/\/ticket\/\w{6}\?phone=0977000111/);
  await expect(page.getByText("Đang giữ chỗ")).toBeVisible();
  await expect(page.getByAltText("Mã VietQR chuyển khoản")).toBeVisible();
  await expect(page.getByText("Đông Hòa, khoảng 21:05")).toBeVisible();
  const code = page.url().match(/ticket\/(\w{6})/)![1];

  const staff = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "vi-VN" })).newPage();
  await login(staff, "0900000003");
  await staff.goto("/tickets");
  await staff.getByLabel("Tìm vé").fill(code);
  await staff.getByLabel("Tìm vé").press("Enter");
  await staff.getByRole("button", { name: /Khách Online E2e/ }).click();
  await staff.getByRole("button", { name: "Xác nhận (đã gọi khách)" }).click();
  await expect(staff.getByRole("dialog")).toContainText("Chưa thu tiền");
  await page.reload();
  await expect(page.getByText("Đã xác nhận, trả tiền khi lên xe")).toBeVisible();
});

test("tài xế xem khách theo điểm đón, đánh dấu lên xe", async ({ page }) => {
  await login(page, "0900000011");
  await expect(page).toHaveURL(/\/driver$/);
  // chuyến 07:30 Phú Yên – Sài Gòn ngày mai (đã có khách trong dữ liệu mẫu)
  const t = tomorrow();
  await page.getByRole("link", { name: new RegExp(`${t.slice(8)}/${t.slice(5, 7)} 07:30 Phú Yên – Sài Gòn`) }).click();
  await expect(page.getByRole("heading", { name: /Bến xe Tuy Hòa · 07:30/ })).toBeVisible();
  const btn = page.getByRole("button", { name: "Lên xe", exact: true }).first();
  const before = await page.getByText(/khách đã lên/).locator("..").innerText();
  await btn.click();
  await expect(page.getByText(/khách đã lên/).locator("..")).not.toHaveText(before);
  await noOverflow(page);

  // việc trên xe: khách không đi, khách vẫy dọc đường, báo sự cố
  await page.getByRole("button", { name: "Khách không đi" }).first().click();
  await expect(page.getByText(/Đã báo văn phòng: ghế \w+ không có mặt/)).toBeVisible();
  await expect(page.getByText("Không có mặt, đã báo văn phòng").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Điểm đón kế tiếp/ })).toHaveAttribute("href", /google\.com\/maps/);
  await expect(page.getByRole("link", { name: "Gọi văn phòng" })).toHaveAttribute("href", /^tel:/);
  await page.getByRole("button", { name: /Khách vẫy dọc đường/ }).click();
  const walk = page.getByRole("dialog", { name: "Khách vẫy dọc đường" });
  const seat = walk.locator("button[aria-pressed]").first();
  const code = await seat.innerText();
  await seat.click();
  await noOverflow(page);
  page.once("dialog", (d) => d.accept());
  await walk.getByRole("button", { name: "Thu tiền mặt 350.000đ" }).click();
  await expect(page.getByText(`Đã bán ghế ${code}, thu 350.000đ`)).toBeVisible();
  await expect(page.locator("li", { hasText: "Khách Dọc Đường" }).filter({ hasText: code })).toContainText("Đã lên");
  await page.getByRole("button", { name: "Báo sự cố" }).click();
  const inc = page.getByRole("dialog", { name: "Báo sự cố" });
  await inc.getByRole("button", { name: "Kẹt xe, chậm giờ" }).click();
  await inc.getByLabel("Ghi chú").fill("kẹt ở đèo Cả, trễ 30 phút");
  await inc.getByRole("button", { name: "Gửi cho văn phòng" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Kẹt xe, chậm giờ: kẹt ở đèo Cả, trễ 30 phút" })).toBeVisible();
  await page.getByRole("alert").filter({ hasText: "Kẹt xe" }).getByRole("button", { name: "Đã xong" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Kẹt xe" })).toHaveCount(0);

  // thanh tab ở đáy: hàng gửi, chi phí dọc đường mỗi thứ một tab
  await page.getByRole("tab", { name: /Hàng gửi/ }).click();
  await expect(page.getByText(/đơn đã giao/)).toBeVisible();
  await page.getByRole("tab", { name: /Chi phí/ }).click();
  await expect(page.getByRole("heading", { name: /Chi phí dọc đường/ })).toBeVisible();
  await noOverflow(page);

  // đăng xuất về trang đăng nhập (trước đây trang trắng)
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("link", { name: "Về danh sách chuyến" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Số điện thoại")).toBeVisible();
  expect(errors).toEqual([]);
});

test("văn phòng trên điện thoại: vào thẳng app /m, giữ chỗ online hiện ở tab Giữ chỗ, bán vé qua tấm trượt", async ({ page, browser }) => {
  // khách giữ chỗ online
  const guest = await (await browser.newContext({ locale: "vi-VN" })).newPage();
  await guest.goto("/book/thao-chi");
  await guest.getByLabel("Tuyến").selectOption({ label: "Phú Yên – Sài Gòn" });
  await guest.getByLabel("Ngày đi").fill(tomorrow());
  await guest.getByRole("button", { name: /20:30/ }).click();
  await guest.locator('button[aria-label^="Ghế "]:not([disabled])').first().click();
  await guest.getByRole("radio", { name: "Anh" }).check();
  await guest.getByLabel("Họ tên").fill("Khách Giữ Chỗ M");
  await guest.getByLabel("Số điện thoại").fill("0977000333");
  await guest.getByRole("button", { name: "Giữ chỗ" }).click();
  await expect(guest).toHaveURL(/\/ticket\//);

  await login(page, "0900000003");
  await expect(page).toHaveURL(/\/m$/);
  // xoay ngang: tự sang bản đầy đủ (bán vé); xoay dọc lại: về app điện thoại
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page).toHaveURL(/\/tickets$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page).toHaveURL(/\/m$/);
  // chuông báo có khách giữ chỗ; bấm thông báo mở tab Giữ chỗ
  await page.getByRole("button", { name: /^Thông báo, \d+ chưa đọc/ }).click();
  await page.getByRole("dialog", { name: "Thông báo" }).getByRole("button", { name: /Anh Khách Giữ Chỗ M giữ 1 ghế/ }).click();
  await expect(page).toHaveURL(/tab=holds/);
  const card = page.locator(".card", { hasText: "Anh Khách Giữ Chỗ M" });
  await expect(card.getByRole("link", { name: /Gọi 0977 000 333/ })).toBeVisible();
  await card.getByRole("button", { name: "Xác nhận" }).click();
  await expect(page.getByText("Đã xác nhận vé")).toBeVisible();
  await expect(card).toHaveCount(0);

  await page.getByRole("button", { name: "Bán vé", exact: true }).click();
  await page.getByRole("button", { name: "Ngày mai" }).click();
  await page.getByRole("button", { name: /^19:30/ }).click();
  const free = page.locator('button[aria-label^="Ghế "]:not([aria-label*=","])');
  const seat = (await free.first().getAttribute("aria-label"))!.replace("Ghế ", "");
  await free.first().click();
  await page.locator("button.btn-primary", { hasText: "Bán vé" }).click();
  const sheet = page.getByRole("dialog", { name: `Bán 1 vé: ${seat}` });
  await sheet.getByLabel("Số điện thoại").fill("0988333444");
  await sheet.getByRole("radio", { name: "Chị" }).check();
  await sheet.getByLabel("Tên khách").fill("lê thị m");
  await noOverflow(page);
  await sheet.getByRole("button", { name: "Đặt chỗ, thu sau" }).click();
  await expect(page.getByText(`Đã đặt ghế ${seat} cho chị M, thu sau`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Ghế ${seat}, Đã đặt, chưa thu, chị M` })).toBeVisible();

  // nhận hàng gửi ở quầy, người nhận trả cước; tra lại bằng mấy ký tự cuối của mã đơn
  await page.getByRole("button", { name: "Hàng gửi", exact: true }).click();
  await page.getByRole("button", { name: "Nhận hàng" }).click();
  const form = page.getByRole("dialog", { name: "Nhận hàng gửi" });
  await form.getByLabel("Hàng gửi").fill("Thùng sầu riêng");
  await form.getByLabel("Người gửi", { exact: true }).fill("Người Gửi M");
  await form.getByLabel("SĐT người gửi").fill("0988555666");
  await form.getByLabel("Người nhận", { exact: true }).fill("Người Nhận M");
  await form.getByLabel("SĐT người nhận").fill("0988555777");
  await form.getByLabel("Cước").fill("70");
  await form.getByRole("tab", { name: "Người nhận trả" }).click();
  await noOverflow(page);
  await form.getByRole("button", { name: "Nhận hàng", exact: true }).click();
  const toast = page.getByText(/Đã nhận hàng, mã đơn H/);
  await expect(toast).toBeVisible({ timeout: 8000 });
  const code = (await toast.textContent())!.match(/H\w+/)![0];
  await page.getByLabel("Tìm đơn hàng").fill(code.slice(-4));
  await expect(page.locator(".card", { hasText: code })).toContainText("Người nhận trả 70.000đ khi lấy hàng");
});

test("chủ xe tải ảnh xe lên, trang đặt vé hiện ảnh bìa và dải ảnh đội xe", async ({ page }) => {
  await login(page, "0900000001");
  await page.goto("/settings");
  await page.locator('input[type="file"]').setInputFiles([
    { name: "xe-1.png", mimeType: "image/png", buffer: testPng(1600, 900) },
    { name: "xe-2.png", mimeType: "image/png", buffer: testPng(1200, 800) },
  ]);
  await expect(page.getByAltText("Ảnh bìa")).toBeVisible();
  await expect(page.getByAltText("Ảnh xe 2")).toBeVisible();
  await noOverflow(page);

  await page.goto("/book/thao-chi");
  // điện thoại và máy tính đặt ảnh bìa ở hai chỗ khác nhau, chỉ một chỗ hiện
  const cover = page.locator("img[alt^=\"Xe khách \"]:visible");
  await expect(cover).toHaveAttribute("data-loaded", "");
  // ảnh đã thu nhỏ, nén lại trên máy trước khi gửi
  expect(await cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1600);
  await expect(page.getByRole("list", { name: "Ảnh xe" }).getByRole("img")).toHaveCount(1);
  await noOverflow(page);

  // xóa ảnh để các lần chạy sau (và trang đặt vé ở test khác) như cũ
  await page.goto("/settings");
  page.on("dialog", (d) => d.accept());
  for (const n of [2, 1]) await page.getByRole("button", { name: `Xóa ảnh ${n}` }).click();
  await expect(page.getByText("Chưa có ảnh.")).toBeVisible();
});
