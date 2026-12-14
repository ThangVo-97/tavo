import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, vnDate } from "../src/lib/time.js";
import { app, departSoon, login, makeUser, prisma, resetDb, setup, tomorrow, tripTomorrow } from "./helpers.js";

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
  it("tài xế, phụ xe không kiêm quản lý: chỉ có app tài xế; đổi sang văn phòng thì mất app tài xế", async () => {
    const { org, as } = await setup();
    const u = await makeUser(org.id, "DRIVER");
    const x = await login(u.phone);
    expect((await x.get("/api/auth/me")).body).toMatchObject({ roles: ["DRIVER"], crew: true, staff: false, perms: [] });
    expect((await x.get("/api/admin/trips")).status).toBe(403);
    for (const roles of [["DRIVER", "AGENT"], ["OWNER", "DRIVER"]]) {
      expect((await as.patch(`/api/admin/staff/${u.id}`).send({ roles })).status).toBe(400);
    }
    expect((await as.post("/api/admin/staff").send({ name: "Tài Xế Mới", phone: "0912000099", roles: ["AGENT", "DRIVER"], password: "123456" })).status).toBe(400);
    // chuyển hẳn sang văn phòng
    expect((await as.patch(`/api/admin/staff/${u.id}`).send({ roles: ["AGENT"] })).status).toBe(200);
    expect((await x.get("/api/auth/me")).body).toMatchObject({ roles: ["AGENT"], crew: false, staff: true, perms: ["tickets", "finance", "expenses", "partners"] });
    expect((await x.get("/api/driver/trips")).status).toBe(403);
    expect((await x.get(`/api/admin/report?from=${vnDate()}&to=${vnDate()}`)).status).toBe(200);
    expect((await as.get("/api/admin/crew")).body.map((c: { id: number }) => c.id)).not.toContain(u.id);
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
    // còn chủ nhà xe khác thì đổi được chủ cũ sang vai trò khác
    const second = await makeUser(org.id, "OWNER");
    expect((await (await login(second.phone)).patch(`/api/admin/staff/${owner.id}`).send({ roles: ["DRIVER"] })).status).toBe(200);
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
  it("giờ chạy: cùng tuyến không trùng giờ; xe, tài xế mặc định không chồng giờ; sửa lịch giữ xe điều xe đã xếp", async () => {
    const { as, schedule, route, layout, vehicle, driver } = await setup();
    const base = { routeId: route.id, weekdays: [1, 2, 3, 4, 5, 6, 7], layoutId: layout.id, price: 200_000 };
    // tuyến 5 giờ: 08:00 tới 13:00, quay đầu 30 phút
    expect((await as.post("/api/admin/schedules").send({ ...base, departTime: "08:00" })).status).toBe(409);
    const clash = await as.post("/api/admin/schedules").send({ ...base, departTime: "13:15", vehicleId: vehicle.id });
    expect(clash.status).toBe(409);
    expect(clash.body.error).toMatch(/51B-111.11.*08:00/);
    expect((await as.post("/api/admin/schedules").send({ ...base, departTime: "13:15", driverId: driver.id })).status).toBe(409);
    expect((await as.post("/api/admin/schedules").send({ ...base, departTime: "13:30", vehicleId: vehicle.id, driverId: driver.id })).status).toBe(201);
    expect((await as.post("/api/admin/schedules").send({ ...base, departTime: "13:15" })).status).toBe(201);

    // điều xe đổi xe chuyến ngày mai; sửa giờ lịch thì chuyến đó dời giờ nhưng giữ xe đã xếp
    const trip = await tripTomorrow(as);
    const other = await prisma.vehicle.create({ data: { orgId: route.orgId, plate: "51B-222.22", layoutId: layout.id } });
    await prisma.trip.update({ where: { id: trip.id }, data: { vehicleId: other.id } });
    const r = await as.patch(`/api/admin/schedules/${schedule.id}`).send({ departTime: "07:00" });
    expect(r.status).toBe(200);
    expect(r.body.keptAssigned).toBeGreaterThanOrEqual(1);
    const t = await prisma.trip.findUniqueOrThrow({ where: { id: trip.id } });
    expect(t.vehicleId).toBe(other.id);
    expect(t.departAt.toISOString()).toBe(new Date(`${tomorrow()}T07:00:00+07:00`).toISOString());
  });

  it("lịch không cố định xe: trang Tuyến cho xem chuyến sắp tới đã xếp xe, tài xế nào", async () => {
    const { as, schedule, vehicle, driver } = await setup();
    await prisma.schedule.update({ where: { id: schedule.id }, data: { vehicleId: null, driverId: null } });
    const trip = await tripTomorrow(as);
    const list = async () => (await as.get("/api/admin/routes")).body[0].schedules[0];
    expect((await list()).next).toMatchObject({ date: tomorrow(), plate: null, driverName: null });
    await prisma.trip.update({ where: { id: trip.id }, data: { vehicleId: vehicle.id, crew: { create: { userId: driver.id, role: "DRIVER" } } } });
    expect((await list()).next).toMatchObject({ date: tomorrow(), plate: "51B-111.11", driverName: driver.name });
  });

  it("cảnh báo xe trùng giờ, GPLX hết hạn, chưa có tài xế", async () => {
    const { as, route, layout, vehicle, driver } = await setup();
    await prisma.user.update({ where: { id: driver.id }, data: { licenseExpiry: new Date("2020-01-01") } });
    // xếp xe đang bận thì chặn; xe đã lỡ xếp trùng từ trước (lịch cố định, đổi giờ…) thì cảnh báo
    const busy = await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "10:00", layoutId: layout.id, price: 200_000, vehicleId: vehicle.id });
    expect(busy.status).toBe(409);
    expect(busy.body.error).toMatch(/^Xe 51B-111.11 trùng chuyến 08:00/);
    const extra = await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "10:00", layoutId: layout.id, price: 200_000 });
    expect(extra.status).toBe(201);
    await prisma.trip.update({ where: { id: extra.body.id }, data: { vehicleId: vehicle.id } });
    const { trips } = (await as.get(`/api/admin/trips?date=${tomorrow()}`)).body;
    expect(trips[0].warnings.join("|")).toMatch(/GPLX.*hết hạn/);
    expect(trips[0].warnings.join("|")).toMatch(/51B-111.11 trùng giờ/);
    expect(trips[1].warnings).toContain("Chưa có tài xế");
  });
  it("xếp nhiều tài xế, phụ xe; xe, người trùng giờ (tính quay đầu) bị khóa, không xếp được", async () => {
    const { as, org, route, layout, vehicle, driver } = await setup();
    const t = await tripTomorrow(as);
    const [d2, h1, h2] = [await makeUser(org.id, "DRIVER"), await makeUser(org.id, "DRIVER"), await makeUser(org.id, "DRIVER")];
    const crew = [{ userId: driver.id, role: "DRIVER" }, { userId: d2.id, role: "DRIVER" }, { userId: h1.id, role: "ASSISTANT" }, { userId: h2.id, role: "ASSISTANT" }];
    const r = await as.patch(`/api/admin/trips/${t.id}`).send({ crew });
    expect(r.status).toBe(200);
    expect(r.body.crew).toHaveLength(4);
    expect((await as.patch(`/api/admin/trips/${t.id}`).send({ crew: [{ userId: h1.id, role: "ASSISTANT" }] })).body.error).toMatch(/ít nhất một tài xế/);

    // chuyến 13:10 cùng ngày: chuyến 08:00 tới 13:00, quay đầu 30 phút nên xe và cả tổ lái đều bận
    const extra = (await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "13:10", layoutId: layout.id, price: 200_000 })).body;
    const q = `/api/admin/busy?routeId=${route.id}&date=${tomorrow()}&departTime=13:10&exclude=${extra.id}`;
    const busy = (await as.get(q)).body;
    expect(Object.keys(busy.vehicles).map(Number)).toEqual([vehicle.id]);
    expect(Object.keys(busy.crew).map(Number).sort()).toEqual([driver.id, d2.id, h1.id, h2.id].sort());
    expect(busy.crew[h2.id]).toMatch(/^trùng chuyến 08:00/);
    expect((await as.patch(`/api/admin/trips/${extra.id}`).send({ vehicleId: vehicle.id })).status).toBe(409);
    const blocked = await as.patch(`/api/admin/trips/${extra.id}`).send({ crew: [{ userId: d2.id, role: "DRIVER" }] });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(new RegExp(`^${d2.name} trùng chuyến 08:00`));
    // 13:30 trở đi thì rảnh
    expect((await as.get(q.replace("13:10", "13:30"))).body).toEqual({ vehicles: {}, crew: {} });
    expect((await as.patch(`/api/admin/trips/${extra.id}`).send({ departTime: "13:30", vehicleId: vehicle.id, crew })).status).toBe(200);
    // đổi giờ chuyến về lại chồng giờ thì chặn
    expect((await as.patch(`/api/admin/trips/${extra.id}`).send({ departTime: "12:00" })).status).toBe(409);
  });
  it("tạo chuyến tăng cường nhiều ngày: xem trước ngày nào tạo được, chọn ngày, chặn ngày đã có chuyến hoặc xe trùng giờ", async () => {
    const { as, org, route, layout, vehicle, driver } = await setup();
    const h = await makeUser(org.id, "DRIVER");
    const [d1, d2, d3] = [1, 2, 3].map((n) => addDays(vnDate(), n));
    // 08:00 trùng chuyến theo lịch (cùng tuyến cùng giờ); 10:00 trùng xe, tài xế của chuyến 08:00
    let p = (await as.post("/api/admin/trips/plan").send({ routeId: route.id, departTime: "08:00", from: d1, to: d3 })).body;
    expect(p.map((x: { ok: boolean }) => x.ok)).toEqual([false, false, false]);
    expect(p[0].reason).toBe("Đã có chuyến 08:00");
    p = (await as.post("/api/admin/trips/plan").send({ routeId: route.id, departTime: "10:00", from: d1, to: d3, vehicleId: vehicle.id })).body;
    expect(p[0]).toMatchObject({ ok: false, reason: expect.stringMatching(/^Xe 51B-111.11 trùng chuyến 08:00/) });
    p = (await as.post("/api/admin/trips/plan").send({ routeId: route.id, departTime: "10:00", from: d1, to: d3, crew: [driver.id] })).body;
    expect(p[0].reason).toMatch(new RegExp(`^${driver.name} trùng chuyến 08:00`));
    // 14:00 rảnh (08:00 tới 13:00, quay đầu 30 phút)
    p = (await as.post("/api/admin/trips/plan").send({ routeId: route.id, departTime: "14:00", from: d1, to: d3, vehicleId: vehicle.id, crew: [driver.id, h.id] })).body;
    expect(p).toEqual([d1, d2, d3].map((date) => ({ date, ok: true })));

    const body = { routeId: route.id, departTime: "14:00", layoutId: layout.id, price: 300_000, vehicleId: vehicle.id, crew: [{ userId: driver.id, role: "DRIVER" }, { userId: h.id, role: "ASSISTANT" }], note: "Tết" };
    const r = await as.post("/api/admin/trips/bulk").send({ ...body, dates: [d1, d3] });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ created: 2 });
    const day3 = (await as.get(`/api/admin/trips?date=${d3}`)).body.trips;
    expect(day3.find((t: { departTime: string }) => t.departTime === "14:00")).toMatchObject({ price: 300_000, note: "Tết", vehicle: { id: vehicle.id }, crew: [expect.objectContaining({ role: "DRIVER" }), expect.objectContaining({ role: "ASSISTANT" })] });
    expect((await as.get(`/api/admin/trips?date=${d2}`)).body.trips.some((t: { departTime: string }) => t.departTime === "14:00")).toBe(false);
    // tạo lại ngày đã có thì chặn cả lần (không tạo ngày nào)
    const again = await as.post("/api/admin/trips/bulk").send({ ...body, dates: [d2, d3] });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/Không tạo được 1 ngày/);
    expect((await as.get(`/api/admin/trips?date=${d2}`)).body.trips.some((t: { departTime: string }) => t.departTime === "14:00")).toBe(false);
    expect((await as.post("/api/admin/trips/plan").send({ routeId: route.id, departTime: "14:00", from: d1, to: addDays(d1, 70) })).status).toBe(400);
  });
  it("tạo chuyến có quay đầu: mỗi ngày thêm chuyến chiều về cùng xe, tổ lái; quay đầu không kịp thì sang hôm sau, chặn trùng chuyến sắp tạo", async () => {
    const { as, org, route, layout, vehicle, driver } = await setup();
    const back = await prisma.route.create({ data: { orgId: org.id, name: "C – A", durationMinutes: 300, stops: { create: [{ name: "Bến C", offsetMinutes: 0, position: 0 }, { name: "Bến A", offsetMinutes: 300, position: 1 }] } } });
    const [d1, d2, d3] = [1, 2, 3].map((n) => addDays(vnDate(), n));
    const q = { routeId: route.id, departTime: "14:00", from: d1, to: d3, vehicleId: vehicle.id, crew: [driver.id] };
    // 14:00 → tới C 19:00; quay đầu 20:00 kịp trong ngày, về A 01:00 hôm sau, hôm sau 14:00 chạy tiếp được
    let p = (await as.post("/api/admin/trips/plan").send({ ...q, back: { routeId: back.id, departTime: "20:00" } })).body;
    expect(p).toEqual([d1, d2, d3].map((date) => ({ date, ok: true, back: { date, departTime: "20:00" } })));
    // quay đầu 19:10: chưa đủ 30 phút nên sang 19:10 hôm sau, chồng lên chuyến 14:00 hôm sau của cùng xe
    p = (await as.post("/api/admin/trips/plan").send({ ...q, back: { routeId: back.id, departTime: "19:10" } })).body;
    expect(p[0]).toMatchObject({ ok: true, back: { date: d2, departTime: "19:10" } });
    expect(p[1]).toMatchObject({ ok: false, reason: expect.stringMatching(/^Trùng chuyến sắp tạo 19:10/) });
    // bỏ tick ngày đầu thì ngày sau tạo được
    p = (await as.post("/api/admin/trips/plan").send({ ...q, back: { routeId: back.id, departTime: "19:10" }, skip: [d1] })).body;
    expect(p[1].ok).toBe(true);

    const r = await as.post("/api/admin/trips/bulk").send({
      routeId: route.id, departTime: "14:00", dates: [d1, d3], layoutId: layout.id, price: 300_000, vehicleId: vehicle.id,
      crew: [{ userId: driver.id, role: "DRIVER" }], back: { routeId: back.id, departTime: "20:00", price: 280_000 },
    });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ created: 4 });
    const backTrip = (await as.get(`/api/admin/trips?date=${d3}`)).body.trips.find((t: { route: { name: string } }) => t.route.name === "C – A");
    expect(backTrip).toMatchObject({ departTime: "20:00", price: 280_000, vehicle: { id: vehicle.id }, crew: [expect.objectContaining({ userId: driver.id })] });
    // tạo lại: chiều về đã có thì chặn
    p = (await as.post("/api/admin/trips/plan").send({ ...q, vehicleId: null, crew: [], back: { routeId: back.id, departTime: "20:00" } })).body;
    expect(p[1].ok).toBe(true);
    expect(p[0].reason).toMatch(/Đã có chuyến 14:00/);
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
    // danh sách giữ chỗ chờ xác nhận (app điện thoại văn phòng): chỉ vé HOLD còn hạn, tài xế không xem được
    const holds = await as.get("/api/admin/holds");
    expect(holds.body).toEqual([expect.objectContaining({ code: h.body.code, status: "HOLD", name: "Khách Online" })]);
    expect((await (await login((await makeUser(org.id, "DRIVER")).phone)).get("/api/admin/holds")).status).toBe(403);

    await prisma.booking.updateMany({ where: { code: h.body.code }, data: { holdUntil: new Date(Date.now() - 1000) } });
    expect((await request(app).get(`/api/tickets/${h.body.code}?phone=0912000007`)).body.status).toBe("CANCELLED");
    expect((await as.get("/api/admin/holds")).body).toEqual([]);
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
    // tài xế thấy ai đã trả, trả cách nào, ai thu; vé nhiều ghế ghi ghế đi chung
    const paid = (await d.get(`/api/driver/trips/${t.id}`)).body.passengers;
    expect(paid.map((p: { seat: string; status: string; payMethod: string | null; collectedBy: string | null; sameBooking: string[] }) => [p.seat, p.status, p.payMethod, p.collectedBy, p.sameBooking]))
      .toEqual([["01", "PAID", "CASH", driver.name, ["02"]], ["02", "PAID", "CASH", driver.name, ["01"]], ["03", "PAID", "TRANSFER", expect.any(String), []]]);
    expect((await d.post(`/api/driver/trips/${t.id}/expenses`).send({ category: "FUEL", amount: 1_500_000, note: "đổ dầu" })).status).toBe(201);
    await departSoon(t.id);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "DEPARTED" })).status).toBe(200);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "ARRIVED" })).status).toBe(200);

    // tiền thu hôm nay, chuyến chạy ngày mai: lấy khoảng hôm nay → ngày mai
    const r = (await as.get(`/api/admin/report?from=${vnDate()}&to=${tomorrow()}`)).body;
    // thu 750k; chi 1,5tr dầu + 400k công tài xế
    expect(r.totals).toMatchObject({ revenue: 750_000, expenses: 1_900_000, profit: -1_150_000, trips: 1, seats: 3 });
    expect(r.byCategory.map((c: { key: string }) => c.key)).toEqual(["FUEL", "CREW"]);
    expect(r.collectors).toEqual(expect.arrayContaining([expect.objectContaining({ name: driver.name, method: "CASH", amount: 500_000 })]));
  });
  it("hỗ trợ trên xe: khách vẫy dọc đường, khách không đi, đổi ghế, báo sự cố; văn phòng thấy cảnh báo", async () => {
    const { as, org, driver } = await setup();
    const t = await tripTomorrow(as);
    const [a, bStop, c] = t.route.stops;
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01"], name: "khách một", phone: "0912000021" });
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["02"], name: "khách hai", phone: "0912000022" });
    const d = await login(driver.phone);
    const other = await login((await makeUser(org.id, "DRIVER")).phone);
    let m = (await d.get(`/api/driver/trips/${t.id}`)).body;
    expect(m.trip).toMatchObject({ price: 250_000, stops: [{ name: "Bến A", time: "08:00" }, { name: "Điểm B", time: "10:00" }, { name: "Bến C", time: "13:00" }] });
    expect(m.seats.filter((s: { free: boolean }) => !s.free).map((s: { code: string }) => s.code)).toEqual(["01", "02"]);
    const [p1, p2] = m.passengers;

    // khách 01 không có mặt: văn phòng thấy cảnh báo; lên xe sau thì bỏ đánh dấu
    expect((await other.post(`/api/driver/trips/${t.id}/tickets/${p1.ticketId}/noshow`).send({ noShow: true })).status).toBe(404);
    expect((await d.post(`/api/driver/trips/${t.id}/tickets/${p1.ticketId}/noshow`).send({ noShow: true })).status).toBe(200);
    const warn = async () => (await as.get(`/api/admin/trips/${t.id}`)).body.warnings as string[];
    expect(await warn()).toContain("Khách không có mặt ở điểm đón: ghế 01");
    await d.post(`/api/driver/trips/${t.id}/tickets/${p1.ticketId}/board`).send({ boarded: true });
    expect((await warn()).some((w) => w.includes("không có mặt"))).toBe(false);

    // đổi ghế: ghế có người thì chặn, ghế trống thì được
    expect((await d.post(`/api/driver/trips/${t.id}/tickets/${p2.ticketId}/seat`).send({ seat: "01" })).status).toBe(409);
    expect((await d.post(`/api/driver/trips/${t.id}/tickets/${p2.ticketId}/seat`).send({ seat: "99" })).status).toBe(400);
    expect((await d.post(`/api/driver/trips/${t.id}/tickets/${p2.ticketId}/seat`).send({ seat: "05" })).status).toBe(200);

    // xe đã xuất bến: quầy không bán nữa, tài xế vẫn bán cho khách vẫy dọc đường (không cần tên, SĐT), thu tiền mặt ngay
    await departSoon(t.id);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "DEPARTED" })).status).toBe(200);
    expect((await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["03"], name: "khách quầy", phone: "0912000023" })).status).toBe(400);
    expect((await d.post(`/api/driver/trips/${t.id}/walkup`).send({ seats: ["05"] })).status).toBe(409);
    const w = await d.post(`/api/driver/trips/${t.id}/walkup`).send({ seats: ["03", "04"], pickupStopId: bStop.id, dropoffStopId: c.id, price: 150_000 });
    expect(w.status).toBe(201);
    expect(w.body.total).toBe(300_000);
    const wb = (await as.get(`/api/admin/bookings/${w.body.id}`)).body;
    expect(wb).toMatchObject({ name: "Khách Dọc Đường", phone: "", channel: "ONBOARD", status: "PAID", payMethod: "CASH", collectedBy: driver.name });
    expect(wb.seats.every((s: { boarded: boolean }) => s.boarded)).toBe(true);
    expect((await d.post(`/api/driver/trips/${t.id}/walkup`).send({ seats: ["06"], pickupStopId: c.id, dropoffStopId: a.id })).status).toBe(400);

    // sự cố: văn phòng thấy tới khi tài xế báo đã xong
    expect((await d.post(`/api/driver/trips/${t.id}/incidents`).send({ kind: "OTHER" })).status).toBe(400);
    const inc = await d.post(`/api/driver/trips/${t.id}/incidents`).send({ kind: "BREAKDOWN", note: "nổ lốp ở km 40" });
    expect(inc.status).toBe(201);
    expect((await warn()).find((x) => x.startsWith("Sự cố"))).toMatch(/^Sự cố: Hỏng xe, nổ lốp ở km 40 \(.+ báo lúc \d\d:\d\d\)$/);
    expect((await d.post(`/api/driver/trips/${t.id}/incidents/${inc.body.id}/resolve`)).status).toBe(200);
    expect((await warn()).some((x) => x.startsWith("Sự cố"))).toBe(false);
    m = (await d.get(`/api/driver/trips/${t.id}`)).body;
    expect(m.incidents).toEqual([expect.objectContaining({ kind: "BREAKDOWN", resolved: true })]);
  });
});

describe("trạng thái xe theo nút tài xế bấm", () => {
  it("chỉ bắt đầu chuyến gần giờ chạy, xe chưa về thì chưa quay đầu được; tổng quan biết xe đang chạy, đang ở bến nào, chuyến kế xuất phát sai bến", async () => {
    const { as, org, driver, vehicle, layout, route } = await setup();
    const t = await tripTomorrow(as);
    const d = await login(driver.phone);
    // chuyến ngày mai: bấm nhầm thì chặn
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "BOARDING" })).body.error).toMatch(/Chưa tới giờ/);
    const fleet = async () => (await as.get("/api/admin/dashboard")).body;
    let dash = await fleet();
    expect(dash.fleet).toEqual([expect.objectContaining({ plate: "51B-111.11", state: "PARKED", at: null, next: expect.objectContaining({ id: t.id, from: "Bến A" }) })]);

    await departSoon(t.id);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "BOARDING" })).status).toBe(200);
    expect((await fleet()).fleet[0]).toMatchObject({ state: "BOARDING", at: "Bến A" });
    await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "DEPARTED" });
    dash = await fleet();
    expect(dash.running).toBe(1);
    expect(dash.fleet[0]).toMatchObject({ state: "RUNNING", lateMinutes: 0, trip: { id: t.id, to: "Bến C" } });

    // chiều về C → A, cùng xe: xe chưa báo tới thì không cho chạy chuyến quay đầu
    const back = await prisma.route.create({ data: { orgId: org.id, name: "C – A", durationMinutes: 300, stops: { create: [{ name: "Bến C", offsetMinutes: 0, position: 0 }, { name: "Bến A", offsetMinutes: 300, position: 1 }] } } });
    const ret = (await as.post("/api/admin/trips").send({ routeId: back.id, date: tomorrow(), departTime: "20:00", layoutId: layout.id, price: 250_000, vehicleId: vehicle.id })).body;
    await as.patch(`/api/admin/trips/${ret.id}`).send({ crew: [{ userId: driver.id, role: "DRIVER" }] });
    await departSoon(ret.id, 60);
    expect((await as.post(`/api/admin/trips/${ret.id}/status`).send({ status: "BOARDING" })).body.error).toMatch(/Xe 51B-111.11 còn ở chuyến .+ chưa báo tới bến/);

    // quá giờ tới dự kiến mà chưa báo: tổng quan nhắc
    await prisma.trip.update({ where: { id: t.id }, data: { arriveAt: new Date(Date.now() - 45 * 60_000) } });
    expect((await fleet()).fleet[0].lateMinutes).toBeGreaterThanOrEqual(45);

    // chuyến theo lịch khác của xe (tự sinh khi kiểm tra trùng giờ) không chạy: hủy cho gọn
    await prisma.trip.updateMany({ where: { id: { notIn: [t.id, ret.id] } }, data: { status: "CANCELLED" } });
    // báo tới: xe ở Bến C, chuyến kế là chiều về từ Bến C nên không cảnh báo; quay đầu chạy được
    await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "ARRIVED" });
    dash = await fleet();
    expect(dash).toMatchObject({ running: 0, done: 1 });
    expect(dash.fleet[0]).toMatchObject({ state: "PARKED", at: "Bến C", wrongPlace: false, next: expect.objectContaining({ id: ret.id, from: "Bến C" }) });
    expect((await as.post(`/api/admin/trips/${ret.id}/status`).send({ status: "BOARDING" })).status).toBe(200);
    await as.post(`/api/admin/trips/${ret.id}/status`).send({ status: "SCHEDULED" });

    // chuyến kế lại xuất phát từ Bến A trong khi xe đang ở Bến C: cảnh báo
    await prisma.trip.update({ where: { id: ret.id }, data: { routeId: route.id } });
    expect((await fleet()).fleet[0]).toMatchObject({ at: "Bến C", wrongPlace: true });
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

describe("hàng gửi theo xe", () => {
  it("văn phòng nhận hàng, tài xế báo lên xe, giao thu cước; nhận dọc đường; hủy, chuyển chuyến; lãi lỗ cộng cước", async () => {
    const { as, driver, route } = await setup();
    const t = await tripTomorrow(as);
    const [a, , c] = route.stops;
    const base = { tripId: t.id, senderName: "người gửi", senderPhone: "0912000101", receiverName: "người nhận", receiverPhone: "0912000102", fromStopId: a.id, toStopId: c.id };
    // người gửi trả: phải chọn cách thu
    expect((await as.post("/api/admin/parcels").send({ ...base, description: "thùng xoài", fee: 60_000, payer: "SENDER" })).status).toBe(400);
    expect((await as.post("/api/admin/parcels").send({ ...base, description: "thùng xoài", fromStopId: c.id, toStopId: a.id, fee: 60_000, payer: "SENDER", pay: "CASH" })).status).toBe(400);
    const sent = (await as.post("/api/admin/parcels").send({ ...base, description: "thùng xoài", pieces: 2, fee: 60_000, payer: "SENDER", pay: "CASH" })).body;
    expect(sent).toMatchObject({ code: expect.stringMatching(/^H/), status: "WAITING", paid: true, toCollect: 0, receiver: { name: "Người Nhận" } });
    const cod = (await as.post("/api/admin/parcels").send({ ...base, description: "bao gạo", fee: 50_000, payer: "RECEIVER" })).body;
    expect(cod).toMatchObject({ paid: false, toCollect: 50_000 });
    const gone = (await as.post("/api/admin/parcels").send({ ...base, description: "giỏ trái cây", fee: 40_000, payer: "SENDER", pay: "TRANSFER" })).body;

    // chuyển chuyến chỉ cùng tuyến; hủy đơn đã thu thì hoàn
    expect((await as.post(`/api/admin/parcels/${gone.id}/cancel`)).body).toMatchObject({ status: "CANCELLED", refunded: 40_000 });
    expect((await as.get(`/api/admin/parcels/search?q=0912000102`)).body).toHaveLength(3);
    // mấy số cuối của mã đơn
    expect((await as.get(`/api/admin/parcels/search?q=${cod.code.slice(-3)}`)).body.map((x: { id: number }) => x.id)).toContain(cod.id);

    // tài xế: hàng chưa lên xe không giao được; bấm tất cả lên xe
    const d = await login(driver.phone);
    expect((await d.get("/api/driver/trips")).body[0]).toMatchObject({ parcels: 2 });
    expect((await d.post(`/api/driver/trips/${t.id}/parcels/${cod.id}/deliver`)).status).toBe(400);
    expect((await d.post(`/api/driver/trips/${t.id}/parcels/load-all`)).body).toEqual({ loaded: 2 });
    // nhận dọc đường chỉ khi xe đang đón khách hoặc đang chạy
    const walk = { description: "hồ sơ", senderName: "khách đường", senderPhone: "0912000103", receiverName: "người nhận 2", receiverPhone: "0912000104", fee: 30_000, payer: "SENDER" };
    expect((await d.post(`/api/driver/trips/${t.id}/parcels`).send(walk)).status).toBe(400);
    await departSoon(t.id);
    expect((await d.post(`/api/driver/trips/${t.id}/status`).send({ status: "DEPARTED" })).status).toBe(200);
    expect((await d.post(`/api/driver/trips/${t.id}/parcels`).send(walk)).body).toMatchObject({ status: "LOADED", paid: true, payMethod: "CASH" });
    const m = (await d.get(`/api/driver/trips/${t.id}`)).body;
    expect(m.parcels).toHaveLength(3);
    expect((await d.post(`/api/driver/trips/${t.id}/parcels/${cod.id}/deliver`)).body).toMatchObject({ status: "DELIVERED", paid: true, collectedBy: driver.name });
    // còn hàng chưa giao thì không hủy chuyến được
    expect((await as.post(`/api/admin/trips/${t.id}/status`).send({ status: "CANCELLED" })).status).toBe(400);

    // doanh thu chuyến: 60k + 50k + 30k cước (đơn hủy đã hoàn); tài xế giữ 80k tiền mặt cước
    const r = (await as.get(`/api/admin/report?from=${vnDate()}&to=${tomorrow()}`)).body;
    expect(r.totals.revenue).toBe(140_000);
    expect(r.collectors).toEqual(expect.arrayContaining([expect.objectContaining({ name: driver.name, method: "CASH", amount: 80_000, parcels: 2 })]));
  });

  it("chuyển hàng chưa lên xe sang chuyến khác cùng tuyến", async () => {
    const { as, route, layout } = await setup();
    const t = await tripTomorrow(as);
    const p = (await as.post("/api/admin/parcels").send({ tripId: t.id, description: "thùng", senderName: "người gửi", senderPhone: "0912000201", receiverName: "người nhận", receiverPhone: "0912000202", fee: 0, payer: "RECEIVER" })).body;
    const other = await prisma.route.create({ data: { orgId: route.orgId, name: "X – Y", durationMinutes: 60, stops: { create: [{ name: "X", offsetMinutes: 0, position: 0 }, { name: "Y", offsetMinutes: 60, position: 1 }] } } });
    const wrong = await as.post("/api/admin/trips").send({ routeId: other.id, date: tomorrow(), departTime: "15:00", layoutId: layout.id, price: 100_000 });
    const same = await as.post("/api/admin/trips").send({ routeId: route.id, date: tomorrow(), departTime: "15:00", layoutId: layout.id, price: 100_000 });
    expect((await as.post(`/api/admin/parcels/${p.id}/move`).send({ tripId: wrong.body.id })).status).toBe(400);
    expect((await as.post(`/api/admin/parcels/${p.id}/move`).send({ tripId: same.body.id })).body.trip.id).toBe(same.body.id);
  });
});

describe("lên xe cả nhóm", () => {
  it("tài xế bấm một lần cho cả điểm đón: bỏ qua vé giữ chỗ và vé chuyến khác", async () => {
    const { as, driver } = await setup();
    const t = await tripTomorrow(as);
    await as.post("/api/admin/bookings").send({ tripId: t.id, seats: ["01", "02", "03"], name: "khách", phone: "0912000301" });
    const d = await login(driver.phone);
    const ids = (await d.get(`/api/driver/trips/${t.id}`)).body.passengers.map((p: { ticketId: number }) => p.ticketId);
    expect((await d.post(`/api/driver/trips/${t.id}/board-all`).send({ ticketIds: [...ids, 999_999] })).body).toEqual({ boarded: 3 });
    expect((await d.get(`/api/driver/trips/${t.id}`)).body.passengers.every((p: { boarded: boolean }) => p.boarded)).toBe(true);
  });
});

describe("thông báo", () => {
  const inbox = async (a: request.Agent) => (await a.get("/api/notifications")).body as { unread: number; items: { id: number; kind: string; title: string; body: string; link: string | null; read: boolean }[] };

  it("khách giữ chỗ, xếp tài xế, báo sự cố: báo đúng người, không báo người tự làm; đánh dấu đã đọc", async () => {
    const { org, owner, driver, as } = await setup();
    const agentUser = await makeUser(org.id, "AGENT");
    const office = await login(agentUser.phone);
    const t = await tripTomorrow(as);

    await request(app).post(`/api/public/${org.publicSlug}/bookings`).send({ tripId: t.id, seats: ["02"], name: "khách online", salutation: "CHI", phone: "0912000007" });
    for (const a of [as, office]) {
      expect((await inbox(a)).items[0]).toMatchObject({ kind: "hold", read: false, link: `/tickets?date=${tomorrow()}&trip=${t.id}`, body: expect.stringContaining("Chị Khách Online giữ 1 ghế (02)") });
    }
    expect((await inbox(await login(driver.phone))).items).toHaveLength(0);

    // đổi tổ lái: người mới được báo, người cũ được báo bỏ ra, chủ xe tự làm thì không
    const d2 = await makeUser(org.id, "DRIVER");
    await as.patch(`/api/admin/trips/${t.id}`).send({ crew: [{ userId: d2.id, role: "DRIVER" }] });
    expect((await inbox(await login(d2.phone))).items).toEqual([expect.objectContaining({ kind: "crewAdded", link: `/driver/trips/${t.id}` })]);
    const d = await login(driver.phone);
    expect((await inbox(d)).items).toEqual([expect.objectContaining({ kind: "crewRemoved" })]);
    expect((await inbox(as)).items.map((n) => n.kind)).toEqual(["hold"]);
    // đổi giờ: người còn trong tổ lái được báo
    await as.patch(`/api/admin/trips/${t.id}`).send({ departTime: "09:15" });
    expect((await inbox(await login(d2.phone))).items[0]).toMatchObject({ kind: "tripChanged", body: expect.stringContaining("giờ chạy 09:15 (trước 08:00)") });
    // đổi lái sang phụ: người đó được báo vai mới
    await as.patch(`/api/admin/trips/${t.id}`).send({ crew: [{ userId: driver.id, role: "DRIVER" }, { userId: d2.id, role: "ASSISTANT" }] });
    expect((await inbox(await login(d2.phone))).items[0]).toMatchObject({ kind: "tripChanged", body: expect.stringContaining("bạn chuyển sang vai phụ xe") });

    // sự cố: người điều xe (chủ xe) nhận, văn phòng không có quyền điều xe thì không
    const d2a = await login(d2.phone);
    await d2a.post(`/api/driver/trips/${t.id}/incidents`).send({ kind: "BREAKDOWN", note: "nổ lốp" });
    expect((await inbox(as)).items[0]).toMatchObject({ kind: "incident", title: "Sự cố: Hỏng xe", body: expect.stringContaining("nổ lốp") });
    expect((await inbox(office)).items.map((n) => n.kind)).toEqual(["hold"]);

    // đã đọc
    const mine = await inbox(as);
    expect(mine.unread).toBe(2);
    await as.post("/api/notifications/read").send({ ids: [mine.items[0].id] });
    expect((await inbox(as)).unread).toBe(1);
    await as.post("/api/notifications/read").send({});
    expect((await inbox(as)).unread).toBe(0);
    // chỉ đọc được của mình
    expect((await inbox(office)).unread).toBe(1);
    void owner;
  });

  it("nhắc giấy tờ xe, bằng lái sắp hết hạn: mỗi mốc một lần; đăng ký thông báo đẩy theo máy", async () => {
    const { org, driver, vehicle, as } = await setup();
    const { remindExpiring } = await import("../src/services/notify.service.js");
    await prisma.vehicle.update({ where: { id: vehicle.id }, data: { registrationExpiry: new Date(`${addDays(vnDate(), 5)}T00:00:00Z`) } });
    await prisma.user.update({ where: { id: driver.id }, data: { licenseExpiry: new Date(`${addDays(vnDate(), -2)}T00:00:00Z`) } });
    expect(await remindExpiring(org.id)).toBe(3);
    expect(await remindExpiring(org.id)).toBe(0);
    const titles = (await inbox(as)).items.map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining([`Đăng kiểm xe ${vehicle.plate} còn 5 ngày`, `Bằng lái của ${driver.name} đã hết hạn 2 ngày`]));
    const d = await login(driver.phone);
    expect((await inbox(d)).items).toEqual([expect.objectContaining({ title: "Bằng lái của bạn đã hết hạn 2 ngày" })]);

    // máy chủ test chưa có khóa VAPID: chỉ có chuông
    expect((await as.get("/api/notifications/push-key")).body).toEqual({ key: null });
    const sub = { endpoint: "https://push.example.com/abc", keys: { p256dh: "k", auth: "a" } };
    expect((await as.post("/api/notifications/push").send(sub)).status).toBe(200);
    // cùng máy, đổi tài khoản: máy chuyển sang người mới
    await d.post("/api/notifications/push").send(sub);
    expect(await prisma.pushSubscription.findMany()).toEqual([expect.objectContaining({ userId: driver.id })]);
    // chỉ biết endpoint mà không có đúng khóa của máy: không giành được máy của người khác
    expect((await as.post("/api/notifications/push").send({ ...sub, keys: { p256dh: "x", auth: "y" } })).status).toBe(409);
    expect(await prisma.pushSubscription.findMany()).toEqual([expect.objectContaining({ userId: driver.id })]);
    await d.post("/api/notifications/push/remove").send({ endpoint: sub.endpoint });
    expect(await prisma.pushSubscription.count()).toBe(0);
    expect((await request(app).get("/api/notifications")).status).toBe(401);
  });
});

describe("ảnh xe trên trang đặt vé", () => {
  /** Phần đầu một file PNG đủ để đọc kích thước (máy chủ không giải mã ảnh). */
  const png = (w: number, h: number) => {
    const b = Buffer.alloc(64);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b);
    b.write("IHDR", 12, "ascii");
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };
  const up = (as: Awaited<ReturnType<typeof setup>>["as"], body: Buffer, type = "image/png") =>
    as.post("/api/admin/settings/photos").set("Content-Type", type).send(body);

  it("chủ xe thêm ảnh, đổi ảnh bìa, xóa; khách thấy ảnh trên trang đặt vé; chặn file không phải ảnh, ảnh nhỏ, nhà xe khác", async () => {
    const { org, as } = await setup();
    expect((await up(as, Buffer.from("<svg onload=alert(1)>"), "image/svg+xml")).status).toBe(400);
    expect((await up(as, png(320, 200))).status).toBe(400);
    const a = await up(as, png(1600, 900));
    expect(a.status).toBe(201);
    // Content-Type sai vẫn nhận theo nội dung file, trả đúng loại ảnh
    const b = await up(as, png(1200, 800), "application/octet-stream");
    expect(b.body.photos).toHaveLength(2);
    const [p1, p2] = b.body.photos;
    expect(p1).toMatchObject({ width: 1600, height: 900, url: `/api/public/${org.publicSlug}/photos/${p1.id}` });

    expect((await as.post(`/api/admin/settings/photos/${p2.id}/cover`)).body.photos.map((p: { id: number }) => p.id)).toEqual([p2.id, p1.id]);
    const info = await request(app).get(`/api/public/${org.publicSlug}`);
    expect(info.body.photos.map((p: { id: number }) => p.id)).toEqual([p2.id, p1.id]);
    const img = await request(app).get(p2.url);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");

    // nhà xe khác: không xóa, không xem ảnh qua slug của mình
    const other = await setup();
    expect((await other.as.delete(`/api/admin/settings/photos/${p1.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/public/${other.org.publicSlug}/photos/${p1.id}`)).status).toBe(404);
    // phòng vé không có quyền cài đặt
    const agent = await login((await makeUser(org.id, "AGENT")).phone);
    expect((await up(agent, png(1600, 900))).status).toBe(403);

    expect((await as.delete(`/api/admin/settings/photos/${p1.id}`)).body.photos).toHaveLength(1);
    expect((await request(app).get(p1.url)).status).toBe(404);
  });
});
