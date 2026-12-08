import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, vnDate } from "../src/lib/time.js";
import { app, login, makeUser, prisma, resetDb, setup, tomorrow, tripTomorrow } from "./helpers.js";

beforeEach(resetDb);

describe("đăng nhập và quyền", () => {
  it("sai mật khẩu 401; đúng thì trả vai trò và quyền", async () => {
    const { owner } = await setup();
    expect((await request(app).post("/api/auth/login").send({ phone: owner.phone, password: "sai" })).status).toBe(401);
    const r = await request(app).post("/api/auth/login").send({ phone: owner.phone.replace(/^0/, "+84"), password: "123456" });
    expect(r.status).toBe(200);
    expect(r.body.perms).toContain("finance");
  });
  it("phòng vé không sửa xe, không xem lãi lỗ; tài xế không vào khu vực quản lý", async () => {
    const { org, driver } = await setup();
    const agent = await login((await makeUser(org.id, "AGENT")).phone);
    expect((await agent.post("/api/admin/vehicles").send({ plate: "51B-999.99", layoutId: 1 })).status).toBe(403);
    expect((await agent.get("/api/admin/staff")).status).toBe(403);
    // văn phòng = phòng vé kiêm kế toán: xem được lãi lỗ
    expect((await agent.get(`/api/admin/report?from=${vnDate()}&to=${vnDate()}`)).status).toBe(200);
    const d = await login(driver.phone);
    expect((await d.get("/api/admin/trips")).status).toBe(403);
    expect((await d.get("/api/driver/trips")).status).toBe(200);
  });
  it("một người nhiều vai trò: quyền là hợp, vào được cả quản lý và app tài xế", async () => {
    const { org, as } = await setup();
    const u = await makeUser(org.id, "DRIVER");
    const x = await login(u.phone);
    expect((await x.get("/api/admin/trips")).status).toBe(403);
    // chủ nhà xe ghép thêm văn phòng (thứ tự gửi lên không quan trọng)
    const r = await as.patch(`/api/admin/staff/${u.id}`).send({ roles: ["DRIVER", "AGENT"] });
    expect(r.status).toBe(200);
    expect(r.body.roles).toEqual(["AGENT", "DRIVER"]);
    const me = (await x.get("/api/auth/me")).body;
    expect(me).toMatchObject({ roles: ["AGENT", "DRIVER"], roleLabel: "Văn phòng · Tài xế, phụ xe", crew: true, staff: true, perms: ["tickets", "finance", "expenses", "partners"] });
    expect((await x.get("/api/driver/trips")).status).toBe(200);
    expect((await x.get(`/api/admin/report?from=${vnDate()}&to=${vnDate()}`)).status).toBe(200);
    // vẫn trong danh sách tổ lái
    expect((await as.get("/api/admin/crew")).body.map((c: { id: number }) => c.id)).toContain(u.id);
  });
  it("bộ vai trò không hợp lệ bị từ chối; không tự đổi vai trò của mình", async () => {
    const { org, as, owner } = await setup();
    const u = await makeUser(org.id, "AGENT");
    for (const roles of [[], ["OWNER", "AGENT"], ["PARTNER"]]) {
      expect((await as.patch(`/api/admin/staff/${u.id}`).send({ roles })).status).toBe(400);
    }
    expect((await as.patch(`/api/admin/staff/${owner.id}`).send({ roles: ["OWNER", "DRIVER"] })).status).toBe(400);
    // gửi lại đúng bộ vai trò của mình (thứ tự khác) thì không tính là đổi
    expect((await as.patch(`/api/admin/staff/${owner.id}`).send({ roles: ["OWNER"], name: "Chủ Xe Mới" })).status).toBe(200);
    // chủ nhà xe kiêm tài xế vẫn được tính là chủ nhà xe
    const second = await makeUser(org.id, ["OWNER", "DRIVER"]);
    expect((await (await login(second.phone)).patch(`/api/admin/staff/${owner.id}`).send({ roles: ["DRIVER"] })).status).toBe(200);
    expect((await (await login(second.phone)).get("/api/driver/trips")).status).toBe(200);
  });
  it("không khóa được chủ nhà xe cuối cùng; không xem dữ liệu nhà xe khác", async () => {
    const a = await setup();
    const b = await setup();
    const bt = await tripTomorrow(b.as);
    expect((await a.as.get(`/api/admin/trips/${bt.id}`)).status).toBe(404);
    expect((await a.as.patch(`/api/admin/vehicles/${b.vehicle.id}`).send({ note: "x" })).status).toBe(404);
    expect((await a.as.patch(`/api/admin/staff/${a.owner.id}`).send({ active: false })).status).toBe(400);
    const second = await makeUser(a.org.id, "OWNER");
    expect((await (await login(second.phone)).patch(`/api/admin/staff/${a.owner.id}`).send({ active: false })).status).toBe(200);
    // bị khóa thì phiên đang mở hết dùng ngay
    expect((await a.as.get("/api/admin/trips")).status).toBe(401);
  });
});

describe("chuyến theo lịch", () => {
  it("tạo chuyến từ lịch một lần, không trùng khi mở lại", async () => {
    const { as } = await setup();
    await as.get(`/api/admin/trips?date=${tomorrow()}`);
    const r = await as.get(`/api/admin/trips?date=${tomorrow()}`);
    expect(r.body.trips).toHaveLength(1);
    expect(r.body.trips[0]).toMatchObject({ departTime: "08:00", arriveTime: "13:00", vehicle: { plate: "51B-111.11" }, seats: { total: 9, sold: 0 } });
    expect(await prisma.trip.count()).toBe(1);
    expect((await as.get(`/api/admin/trips?date=${addDays(vnDate(), -3)}`)).body.trips).toHaveLength(0);
  });
  it("cảnh báo xe trùng giờ, GPLX hết hạn, chưa có tài xế", async () => {
    const { as, route, layout, vehicle, driver } = await setup();
    await prisma.user.update({ where: { id: driver.id }, data: { licenseExpiry: new Date("2020-01-01") } });
    const extra = await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "10:00", layoutId: layout.id, price: 200_000, vehicleId: vehicle.id });
    expect(extra.status).toBe(201);
    const { trips } = (await as.get(`/api/admin/trips?date=${tomorrow()}`)).body;
    expect(trips[0].warnings.join("|")).toMatch(/GPLX.*hết hạn/);
    expect(trips[0].warnings.join("|")).toMatch(/51B-111.11 trùng giờ/);
    expect(trips[1].warnings).toContain("Chưa có tài xế");
  });
  it("không cho xe chạy khi chưa có tài xế; hủy chuyến còn vé thì chặn", async () => {
    const { as, route, layout } = await setup();
    const t = await tripTomorrow(as);
    const extra = (await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "18:00", layoutId: layout.id, price: 200_000 })).body;
    expect((await as.post(`/api/admin/trips/${extra.id}/status`).send({ status: "DEPARTED" })).body.error).toMatch(/Xếp xe và tài xế/);
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01"], name: "khách a", phone: "0912000001" });
    expect((await as.post(`/api/admin/trips/${t.id}/status`).send({ status: "CANCELLED" })).body.error).toMatch(/còn 1 lượt đặt/);
  });
});

describe("bán vé", () => {
  it("bán, chặn trùng ghế, thu tiền, hủy một ghế có hoàn tiền", async () => {
    const { as, route } = await setup();
    const t = await tripTomorrow(as);
    const stops = route.stops;
    const r = await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "trần thị b", phone: "0912 000 002", pickupStopId: stops[0].id, dropoffStopId: stops[2].id });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: "Trần Thị B", status: "BOOKED", total: 500_000, seats: [{ code: "01" }, { code: "02" }] });
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["02"], name: "khác", phone: "0912000003" })).status).toBe(409);
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["99"], name: "khác", phone: "0912000003" })).body.error).toMatch(/không có ghế 99/);
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["03"], name: "khác", phone: "0912000003", pickupStopId: stops[2].id, dropoffStopId: stops[1].id })).body.error).toMatch(/Điểm trả phải sau/);

    const paid = await as.post(`/api/admin/bookings/${r.body.id}/pay`).send({ method: "CASH" });
    expect(paid.body).toMatchObject({ status: "PAID", paidAmount: 500_000 });
    expect((await as.post(`/api/admin/bookings/${r.body.id}/cancel`).send({ seats: ["02"], refund: 600_000 })).status).toBe(400);
    const c = await as.post(`/api/admin/bookings/${r.body.id}/cancel`).send({ seats: ["02"], refund: 200_000 });
    expect(c.body).toMatchObject({ status: "PAID", total: 250_000, refunded: 200_000, seats: [{ code: "01" }], cancelledSeats: ["02"] });
    // ghế 02 bán lại được
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["02"], name: "khác", phone: "0912000003" })).status).toBe(201);
  });

  it("hai người bán cùng một ghế cùng lúc: chỉ một người được", async () => {
    const { as, org } = await setup();
    const t = await tripTomorrow(as);
    const other = await login((await makeUser(org.id, "AGENT")).phone);
    const rs = await Promise.all([as, other, as, other].map((a, i) => a.post("/api/admin/bookings").send({ tripId: t.id, seats: ["05"], name: `khách ${i}`, phone: `091200001${i}` })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await prisma.ticket.count({ where: { active: true } })).toBe(1);
  });

  it("chuyển khách sang chuyến khác, giữ tiền đã thu", async () => {
    const { as, route, layout } = await setup();
    const t = await tripTomorrow(as);
    const other = (await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "15:00", layoutId: layout.id, price: 300_000 })).body;
    const b = (await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "khách", phone: "0912000004", pay: "TRANSFER" })).body;
    expect((await as.post(`/api/admin/bookings/${b.id}/move`).send({ tripId: other.id, seats: ["04"] })).body.error).toMatch(/đủ 2 ghế/);
    const m = await as.post(`/api/admin/bookings/${b.id}/move`).send({ tripId: other.id, seats: ["04", "05"] });
    expect(m.body).toMatchObject({ status: "PAID", paidAmount: 500_000, trip: { id: other.id }, seats: [{ code: "04", price: 250_000 }, { code: "05" }] });
    expect((await as.get(`/api/admin/trips/${t.id}/seats`)).body.seats.filter((s: { ticket: unknown }) => s.ticket)).toHaveLength(0);
  });

  it("đổi sang xe khác sơ đồ: chặn khi ghế đã bán không có trên xe mới", async () => {
    const { as, org } = await setup();
    const t = await tripTomorrow(as);
    const small = await prisma.seatLayout.create({ data: { orgId: org.id, name: "Nhỏ", floors: 1, rows: 1, cols: 3, seats: [{ code: "01", floor: 1, row: 0, col: 0 }, { code: "02", floor: 1, row: 0, col: 1 }] } });
    const v2 = await prisma.vehicle.create({ data: { orgId: org.id, plate: "51B-222.22", layoutId: small.id } });
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["07"], name: "khách", phone: "0912000005" });
    expect((await as.patch(`/api/admin/trips/${t.id}`).send({ vehicleId: v2.id })).body.error).toMatch(/không có ghế 07/);
    await prisma.ticket.updateMany({ data: { seatCode: "02" } });
    const ok = await as.patch(`/api/admin/trips/${t.id}`).send({ vehicleId: v2.id });
    expect(ok.body).toMatchObject({ vehicle: { plate: "51B-222.22" }, layout: { name: "Nhỏ", seatCount: 2 } });
  });
});

describe("bảng chỗ trống nhiều ngày", () => {
  it("tạo chuyến theo lịch cho cả khoảng, đếm ghế đã bán và đang giữ", async () => {
    const { as } = await setup();
    const t = await tripTomorrow(as);
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "Khách Một", phone: "0911222333" });
    const r = (await as.get(`/api/admin/availability?from=${vnDate()}&days=3`)).body;
    expect(r.dates).toEqual([vnDate(), tomorrow(), addDays(vnDate(), 2)]);
    expect(r.trips).toHaveLength(3);
    expect(r.trips.find((x: { id: number }) => x.id === t.id)).toMatchObject({ date: tomorrow(), departTime: "08:00", total: 9, sold: 2, held: 0 });
    expect((await as.get(`/api/admin/availability?days=30`)).status).toBe(400);
  });
});

describe("đặt vé online", () => {
  it("khách giữ chỗ, xem lại vé kèm VietQR, không thấy tên người khác; hết hạn thì nhả ghế", async () => {
    const { as, org } = await setup();
    const t = await tripTomorrow(as);
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01"], name: "người kín", phone: "0912000006" });
    const list = await request(app).get(`/api/public/${org.publicSlug}/trips?routeId=${(await prisma.route.findFirstOrThrow()).id}&date=${tomorrow()}`);
    expect(list.body).toEqual([expect.objectContaining({ id: t.id, free: 8, departTime: "08:00" })]);
    const seats = await request(app).get(`/api/public/${org.publicSlug}/trips/${t.id}`);
    expect(JSON.stringify(seats.body)).not.toContain("Người Kín");
    expect(seats.body.seats.find((s: { code: string }) => s.code === "01").taken).toBe(true);

    const h = await request(app).post(`/api/public/${org.publicSlug}/bookings`).send({ tripId: t.id, seats: ["02", "03"], name: "khách online", phone: "0912000007" });
    expect(h.status).toBe(201);
    expect(h.body).toMatchObject({ status: "HOLD", total: 500_000, seats: ["02", "03"], payment: { amount: 500_000, account: "0123456789" } });
    expect(h.body.payment.qr).toMatch(/^000201/);
    expect((await request(app).get(`/api/tickets/${h.body.code}?phone=0912000008`)).status).toBe(404);
    expect((await request(app).get(`/api/tickets/${h.body.code}?phone=0912000007`)).body.status).toBe("HOLD");

    await prisma.booking.updateMany({ where: { code: h.body.code }, data: { holdUntil: new Date(Date.now() - 1000) } });
    expect((await request(app).get(`/api/tickets/${h.body.code}?phone=0912000007`)).body.status).toBe("CANCELLED");
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["02"], name: "khách quầy", phone: "0912000009" })).status).toBe(201);
  });
  it("không đặt online quá 6 ghế; chuyến sắp chạy (dưới 30 phút) không bán online", async () => {
    const { as, org, route, layout } = await setup();
    const t = await tripTomorrow(as);
    const r = await request(app).post(`/api/public/${org.publicSlug}/bookings`).send({ tripId: t.id, seats: ["01", "02", "03", "04", "05", "06", "07"], name: "x y", phone: "0912000010" });
    expect(r.status).toBe(400);
    const soon = new Date(Date.now() + 10 * 60_000);
    const trip = await prisma.trip.create({ data: { orgId: org.id, routeId: route.id, date: soon, departAt: soon, arriveAt: new Date(soon.getTime() + 3600_000), layoutId: layout.id, price: 1 } });
    expect((await request(app).get(`/api/public/${org.publicSlug}/trips/${trip.id}`)).status).toBe(404);
  });
});

describe("app tài xế và lãi lỗ", () => {
  it("tài xế chỉ thấy chuyến mình; điểm danh, thu tiền mặt, ghi chi phí; lãi lỗ tính đúng", async () => {
    const { as, org, driver } = await setup();
    const t = await tripTomorrow(as);
    const b = (await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "khách", phone: "0912000011" })).body;
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["03"], name: "khách 2", phone: "0912000012", pay: "TRANSFER" });
    const d = await login(driver.phone);
    const other = await login((await makeUser(org.id, "DRIVER")).phone);
    expect((await other.get(`/api/driver/trips/${t.id}`)).status).toBe(404);
    expect((await d.get("/api/driver/trips")).body).toEqual([expect.objectContaining({ id: t.id, passengers: 3, myRole: "DRIVER" })]);
    const m = (await d.get(`/api/driver/trips/${t.id}`)).body;
    expect(m.passengers.map((p: { seat: string; toCollect: number }) => [p.seat, p.toCollect])).toEqual([["01", 250_000], ["02", 250_000], ["03", 0]]);
    expect((await d.post(`/api/driver/trips/${t.id}/tickets/${m.passengers[0].ticketId}/board`).send({ boarded: true })).status).toBe(200);
    expect((await d.post(`/api/driver/trips/${t.id}/bookings/${b.id}/collect`)).status).toBe(200);
    expect((await d.post(`/api/driver/trips/${t.id}/expenses`).send({ category: "FUEL", amount: 1_500_000, note: "đổ dầu" })).status).toBe(201);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "DEPARTED" })).status).toBe(200);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "ARRIVED" })).status).toBe(200);

    // tiền thu hôm nay, chuyến chạy ngày mai: lấy khoảng hôm nay → ngày mai
    const r = (await as.get(`/api/admin/report?from=${vnDate()}&to=${tomorrow()}`)).body;
    // thu 750k; chi 1,5tr dầu + 400k công tài xế
    expect(r.totals).toMatchObject({ revenue: 750_000, expenses: 1_900_000, profit: -1_150_000, trips: 1, seats: 3 });
    expect(r.byCategory.map((c: { key: string }) => c.key)).toEqual(["FUEL", "CREW"]);
    expect(r.collectors).toEqual(expect.arrayContaining([expect.objectContaining({ name: driver.name, method: "CASH", amount: 500_000 })]));
  });
});

describe("cộng tác viên", () => {
  it("phòng vé bán qua CTV: hoa hồng tính khi thu tiền, vé hủy không tính, trả không quá số nợ, cộng vào lãi lỗ", async () => {
    const { org, as } = await setup();
    const t = await tripTomorrow(as);
    const p = (await as.post("/api/admin/partners").send({ name: "khách sạn biển xanh", phone: "0977 123 456", commission: 30_000 })).body;
    expect(p).toMatchObject({ name: "Khách Sạn Biển Xanh", commission: 30_000, account: null, seats: 0, owed: 0 });

    // bán 2 ghế qua CTV, hoa hồng mặc định; chưa thu tiền thì hoa hồng còn chờ
    const b = (await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "Khách Một", phone: "0911222333", channel: "PARTNER", partnerId: p.id })).body;
    expect(b).toMatchObject({ channel: "PARTNER", partner: { id: p.id }, commission: 60_000 });
    expect((await as.get(`/api/admin/partners/${p.id}`)).body).toMatchObject({ seats: 2, earned: 0, pending: 60_000, owed: 0 });
    // hoa hồng sửa tay khi bán; không lớn hơn giá vé
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["03"], name: "Khách Hai", phone: "0911222444", channel: "PARTNER", partnerId: p.id, commission: 300_000 })).status).toBe(400);
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["03"], name: "Khách Hai", phone: "0911222444", channel: "PARTNER" })).status).toBe(400);

    await as.post(`/api/admin/bookings/${b.id}/pay`).send({ method: "CASH" });
    await as.post(`/api/admin/bookings/${b.id}/cancel`).send({ seats: ["02"], refund: 0 });
    // 1 ghế còn hiệu lực, đã thu: 30k
    expect((await as.get(`/api/admin/partners/${p.id}`)).body).toMatchObject({ seats: 1, earned: 30_000, pending: 0, owed: 30_000 });
    expect((await as.post(`/api/admin/partners/${p.id}/payouts`).send({ amount: 50_000 })).status).toBe(400);
    const paid = (await as.post(`/api/admin/partners/${p.id}/payouts`).send({ amount: 30_000, note: "tiền mặt" })).body;
    expect(paid).toMatchObject({ paidOut: 30_000, owed: 0, payouts: [expect.objectContaining({ amount: 30_000 })] });

    const r = (await as.get(`/api/admin/report?from=${vnDate()}&to=${tomorrow()}`)).body;
    expect(r.byCategory).toEqual(expect.arrayContaining([expect.objectContaining({ key: "PARTNER", amount: 30_000 })]));
    // văn phòng (phòng vé kiêm kế toán) quản lý được CTV và chọn CTV khi bán; tài xế thì không
    const agent = await login((await makeUser(org.id, "AGENT")).phone);
    expect((await agent.get("/api/admin/partners")).status).toBe(200);
    expect((await (await login((await makeUser(org.id, "DRIVER")).phone)).get("/api/admin/partners")).status).toBe(403);
    expect((await agent.get("/api/admin/partners/options")).body).toEqual([expect.objectContaining({ id: p.id, commission: 30_000 })]);
  });

  it("CTV có tài khoản tự đặt vé, chỉ thấy vé của mình, hủy được vé chưa thu; không vào khu quản lý", async () => {
    const { as } = await setup();
    const t = await tripTomorrow(as);
    const p = (await as.post("/api/admin/partners").send({ name: "Đại Lý Hòa Hiệp", phone: "0977000222", commission: 20_000, account: true, password: "123456" })).body;
    expect(p.account).toMatchObject({ phone: "0977000222", active: true });
    const other = (await as.post("/api/admin/partners").send({ name: "Người Khác", phone: "0977000333", commission: 10_000 })).body;
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["05"], name: "Khách CTV Khác", phone: "0911000555", channel: "PARTNER", partnerId: other.id });

    const c = await login("0977000222");
    const me = (await c.get("/api/auth/me")).body;
    expect(me).toMatchObject({ roles: ["PARTNER"], partner: true, staff: false, crew: false });
    expect((await c.get("/api/admin/trips")).status).toBe(403);
    expect((await c.get("/api/partner/trips?date=" + tomorrow())).body).toEqual([expect.objectContaining({ id: t.id, free: 8 })]);
    const s = (await c.get(`/api/partner/trips/${t.id}/seats`)).body;
    expect(s.seats.find((x: { code: string }) => x.code === "05")).toMatchObject({ taken: true, mine: null });

    const b = (await c.post("/api/partner/bookings").send({ tripId: t.id, seats: ["01", "02"], name: "khách của ctv", phone: "0911000666" })).body;
    const mine = (await c.get("/api/partner/bookings")).body;
    expect(mine).toEqual([expect.objectContaining({ id: b.id, status: "BOOKED", seats: ["01", "02"], commission: 40_000, canCancel: true })]);
    expect((await c.get("/api/partner/me")).body).toMatchObject({ seats: 2, pending: 40_000, earned: 0 });
    // phòng vé thấy vé có CTV
    expect((await as.get(`/api/admin/bookings/${b.id}`)).body).toMatchObject({ channel: "PARTNER", partner: { id: p.id } });
    expect((await c.post(`/api/partner/bookings/${b.id}/cancel`)).status).toBe(200);

    // ngừng hợp tác: tài khoản bị khóa
    await as.patch(`/api/admin/partners/${p.id}`).send({ active: false });
    expect((await c.get("/api/partner/me")).status).toBe(401);
    // tài khoản CTV không hiện ở trang nhân viên
    expect((await as.get("/api/admin/staff")).body.map((u: { phone: string }) => u.phone)).not.toContain("0977000222");
  });
});
