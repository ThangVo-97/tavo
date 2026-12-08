import { expect, test } from "@playwright/test";
import { login, noOverflow, tomorrow } from "./helpers";

test("phòng vé bán 2 vé thu tiền mặt, hủy 1 ghế hoàn tiền", async ({ page }) => {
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
  await page.getByRole("button", { name: /20:30/ }).click();
  await page.locator('button[aria-label^="Ghế "]:not([disabled])').first().click();
  await page.getByRole("radio", { name: "Chị" }).check();
  await page.getByLabel("Họ tên").fill("Khách Online E2E");
  await page.getByLabel("Số điện thoại").fill("0977000111");
  await page.getByLabel("Điểm đón").selectOption({ index: 1 });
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
  await page.locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`${t.slice(8)}/${t.slice(5, 7)}$`) }) })
    .getByRole("link", { name: /07:30.*Phú Yên – Sài Gòn/ }).click();
  await expect(page.getByText(/Bến xe Tuy Hòa · 07:30/)).toBeVisible();
  const btn = page.getByRole("button", { name: "Lên xe", exact: true }).first();
  const before = await page.getByText(/khách đã lên/).locator("..").innerText();
  await btn.click();
  await expect(page.getByText(/khách đã lên/).locator("..")).not.toHaveText(before);
  await noOverflow(page);
});
