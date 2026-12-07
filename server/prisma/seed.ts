/**
 * Dữ liệu mẫu cho database dev: nhà xe hư cấu "Nhà xe Phương Nam (mẫu)", không có người thật.
 * XÓA SẠCH database rồi tạo lại. Chạy: npm run db:seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient, type BookingStatus, type ExpenseCategory, type PayMethod } from "@prisma/client";
import { buildSeats, PRESETS } from "../src/lib/seats.js";
import { addDays, atVn, dbDate, vnDate } from "../src/lib/time.js";
import { ensureTrips } from "../src/services/trips.service.js";

const prisma = new PrismaClient();
const PASSWORD = "matkhau123";

// số ngẫu nhiên lặp lại được, để mỗi lần seed ra cùng dữ liệu
let seed = 20261207;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => Math.round(a + rnd() * (b - a));

const HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const DEM = ["Văn", "Thị", "Minh", "Ngọc", "Thanh", "Hữu", "Quốc", "Thu", "Gia", "Bảo"];
const TEN = ["An", "Bình", "Châu", "Dũng", "Giang", "Hà", "Hiếu", "Khánh", "Lan", "Long", "Mai", "Nam", "Phúc", "Quân", "Tâm", "Thảo", "Trung", "Vy", "Yến", "Sơn"];
const fakeName = () => `${pick(HO)} ${pick(DEM)} ${pick(TEN)}`;
const fakePhone = () => `0900${String(between(0, 999999)).padStart(6, "0")}`;

async function main() {
  const tables = ["AuditLog", "Expense", "Ticket", "Booking", "TripCrew", "Trip", "Schedule", "RouteStop", "Route", "Vehicle", "SeatLayout", "User", "Organization"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const org = await prisma.organization.create({
    data: {
      name: "Nhà xe Phương Nam (mẫu)", phone: "1900 0000", address: "Bến xe Miền Đông mới, TP.HCM", publicSlug: "phuong-nam", holdMinutes: 15,
      bankBin: "970436", bankAccount: "0000123456789", bankAccountName: "NHA XE PHUONG NAM MAU",
    },
  });
  const hash = await bcrypt.hash(PASSWORD, 10);
  type R = "OWNER" | "DISPATCHER" | "AGENT" | "ACCOUNTANT" | "DRIVER" | "ASSISTANT";
  const user = (name: string, phone: string, role: R | R[], extra: object = {}) =>
    prisma.user.create({ data: { orgId: org.id, name, phone, roles: Array.isArray(role) ? role : [role], passwordHash: hash, ...extra } });
  const today = vnDate();

  const owner = await user("Phạm Quốc Bảo", "0900000001", "OWNER");
  await user("Lê Thanh Tâm", "0900000002", "DISPATCHER");
  const agent = await user("Ngô Thu Hà", "0900000003", "AGENT");
  await user("Đỗ Minh Châu", "0900000004", "ACCOUNTANT");
  const driverData = [
    ["Trần Văn Hùng", "0900000011", "FC", 300], ["Vũ Hữu Phước", "0900000012", "E", 7], ["Bùi Quốc Thịnh", "0900000013", "FC", 400],
    ["Đặng Văn Lực", "0900000014", "E", 200], ["Hoàng Minh Trí", "0900000015", "E", 500], ["Lý Văn Toàn", "0900000016", "FC", -3],
  ] as const;
  const drivers = [];
  for (const [name, phone, cls, days] of driverData) {
    // 0900000015 vừa lái xe vừa điều hành: kiểm tra tài khoản ghép nhiều vai trò
    drivers.push(await user(name, phone, phone === "0900000015" ? ["DISPATCHER", "DRIVER"] : "DRIVER", { licenseNo: `79${phone.slice(-6)}0000`, licenseClass: cls, licenseExpiry: dbDate(addDays(today, days)), tripPay: 450_000 }));
  }
  const helpers = [await user("Dương Gia Khang", "0900000021", "ASSISTANT", { tripPay: 250_000 }), await user("Ngô Bảo Long", "0900000022", "ASSISTANT", { tripPay: 250_000 })];

  const mk = (key: keyof typeof PRESETS) => {
    const p = PRESETS[key];
    return prisma.seatLayout.create({ data: { orgId: org.id, name: p.name, floors: p.floors, rows: p.rows, cols: p.cols, seats: buildSeats(p.floors, p.cells()) } });
  };
  const sleeper = await mk("sleeper40");
  const limo = await mk("limo22");

  const veh = (plate: string, layoutId: number, reg: number, ins: number, badge: number, status: "ACTIVE" | "MAINTENANCE" = "ACTIVE") =>
    prisma.vehicle.create({
      data: {
        orgId: org.id, plate, layoutId, status, odometer: between(120_000, 480_000),
        registrationExpiry: dbDate(addDays(today, reg)), insuranceExpiry: dbDate(addDays(today, ins)), badgeExpiry: dbDate(addDays(today, badge)),
      },
    });
  const v = [
    await veh("51B-000.01", sleeper.id, 150, 200, 300), await veh("51B-000.02", sleeper.id, 12, 180, 250), await veh("51B-000.03", sleeper.id, 90, 25, 200),
    await veh("51B-000.04", limo.id, 160, 210, 330), await veh("51B-000.05", limo.id, 120, 140, 18), await veh("51B-000.06", sleeper.id, 60, 90, 120, "MAINTENANCE"),
  ];

  const route = (name: string, durationMinutes: number, stops: [string, number][]) =>
    prisma.route.create({ data: { orgId: org.id, name, durationMinutes, stops: { create: stops.map(([n, o], i) => ({ name: n, offsetMinutes: o, position: i })) } }, include: { stops: true } });
  const sgdl = await route("Sài Gòn – Đà Lạt", 420, [["Bến xe Miền Đông mới", 0], ["Ngã tư Vũng Tàu", 45], ["Dầu Giây", 90], ["Bảo Lộc", 260], ["Đức Trọng", 370], ["Bến xe Đà Lạt", 420]]);
  const dlsg = await route("Đà Lạt – Sài Gòn", 420, [["Bến xe Đà Lạt", 0], ["Đức Trọng", 50], ["Bảo Lộc", 160], ["Dầu Giây", 330], ["Ngã tư Vũng Tàu", 375], ["Bến xe Miền Đông mới", 420]]);
  const sgnt = await route("Sài Gòn – Nha Trang", 540, [["Bến xe Miền Đông mới", 0], ["Ngã tư Vũng Tàu", 45], ["Phan Thiết", 240], ["Phan Rang", 420], ["Bến xe phía Nam Nha Trang", 540]]);

  const all = [1, 2, 3, 4, 5, 6, 7];
  const sch = (routeId: number, departTime: string, layoutId: number, price: number, vehicleId: number | null, driverId: number | null) =>
    prisma.schedule.create({ data: { orgId: org.id, routeId, departTime, weekdays: all, layoutId, price, vehicleId, driverId } });
  await sch(sgdl.id, "07:00", sleeper.id, 300_000, v[0].id, drivers[0].id);
  await sch(sgdl.id, "13:00", limo.id, 420_000, v[3].id, drivers[1].id);
  await sch(sgdl.id, "22:00", sleeper.id, 300_000, v[1].id, drivers[2].id);
  await sch(dlsg.id, "08:00", sleeper.id, 300_000, v[1].id, drivers[3].id);
  await sch(dlsg.id, "15:00", limo.id, 420_000, v[4].id, drivers[4].id);
  await sch(dlsg.id, "22:30", sleeper.id, 300_000, v[0].id, drivers[0].id); // trùng xe, tài xế với chuyến 07:00 hôm sau? không: 22:30 tối, xe về sáng sớm
  await sch(sgnt.id, "21:00", sleeper.id, 350_000, v[2].id, drivers[5].id);

  // ---------- 14 ngày đã chạy + hôm nay + 7 ngày tới ----------
  for (let d = -14; d <= 7; d++) {
    const date = addDays(today, d);
    if (d < 0) {
      // ngày đã qua: ensureTrips không tạo, tự tạo từ lịch
      const schedules = await prisma.schedule.findMany({ where: { orgId: org.id }, include: { route: true } });
      for (const s of schedules) {
        const departAt = atVn(date, s.departTime);
        await prisma.trip.create({
          data: {
            orgId: org.id, routeId: s.routeId, scheduleId: s.id, date: dbDate(date), departAt, arriveAt: new Date(departAt.getTime() + s.route.durationMinutes * 60_000),
            layoutId: s.layoutId, price: s.price, vehicleId: s.vehicleId, status: "ARRIVED", departedAt: departAt, arrivedAt: new Date(departAt.getTime() + s.route.durationMinutes * 60_000),
            crew: { create: [{ userId: s.driverId!, role: "DRIVER" }, ...(rnd() < 0.5 ? [{ userId: pick(helpers).id, role: "ASSISTANT" as const }] : [])] },
          },
        });
      }
    } else {
      await ensureTrips(org.id, date);
    }
  }
  // chuyến hôm nay đã qua giờ: đã xuất bến hoặc đã tới
  const nowD = new Date();
  for (const t of await prisma.trip.findMany({ where: { orgId: org.id, date: dbDate(today), departAt: { lt: nowD } } })) {
    await prisma.trip.update({ where: { id: t.id }, data: { status: t.arriveAt < nowD ? "ARRIVED" : "DEPARTED", departedAt: t.departAt, arrivedAt: t.arriveAt < nowD ? t.arriveAt : null } });
  }

  const trips = await prisma.trip.findMany({ where: { orgId: org.id }, include: { layout: true, route: { include: { stops: { orderBy: { position: "asc" } } } }, crew: true }, orderBy: { departAt: "asc" } });
  const now = Date.now();
  let codeN = 0;
  const code = () => `M${String(++codeN).padStart(5, "0")}`.slice(-6);
  for (const t of trips) {
    const seats = (t.layout.seats as { code: string }[]).map((s) => s.code);
    const past = t.departAt.getTime() < now;
    const daysAhead = (t.departAt.getTime() - now) / 86_400_000;
    const fill = past ? between(55, 95) / 100 : Math.max(0, 0.75 - daysAhead * 0.12 + rnd() * 0.15);
    const want = Math.round(seats.length * fill);
    const free = [...seats].sort(() => rnd() - 0.5);
    let used = 0;
    const driver = t.crew.find((c) => c.role === "DRIVER")!.userId;
    while (used < want) {
      const n = Math.min(want - used, rnd() < 0.7 ? 1 : between(2, 3));
      const mine = free.splice(0, n);
      used += n;
      const channel = pick(["COUNTER", "COUNTER", "PHONE", "PHONE", "ONLINE"] as const);
      let status: BookingStatus = "PAID";
      let method: PayMethod | null = pick(["CASH", "CASH", "TRANSFER"] as const);
      let collector: number | null = channel === "PHONE" && method === "CASH" ? driver : agent.id;
      if (!past) {
        const r = rnd();
        if (channel === "ONLINE" && r < 0.5 && daysAhead < 1) status = "HOLD";
        else if (r < 0.45) status = "BOOKED";
        if (status !== "PAID") { method = null; collector = null; }
      } else if (rnd() < 0.03) {
        status = "BOOKED"; method = null; collector = null; // khách nợ, chưa thu
      }
      const stops = t.route.stops;
      const pickup = rnd() < 0.6 ? stops[0] : pick(stops.slice(0, -2));
      const total = t.price * n;
      const created = new Date(Math.min(now - 60_000, t.departAt.getTime() - between(2, 72) * 3_600_000));
      await prisma.booking.create({
        data: {
          orgId: org.id, tripId: t.id, code: code(), name: fakeName(), phone: fakePhone(), channel, status, total,
          pickupStopId: pickup.id, dropoffStopId: stops[stops.length - 1].id,
          holdUntil: status === "HOLD" ? new Date(now + between(3, 14) * 60_000) : null,
          paidAmount: status === "PAID" ? total : 0, payMethod: method, collectedById: collector, paidAt: status === "PAID" ? (past ? created : new Date(now - between(1, 600) * 60_000)) : null,
          createdById: channel === "ONLINE" ? null : agent.id, createdAt: created,
          tickets: { create: mine.map((s) => ({ tripId: t.id, seatCode: s, price: t.price, boardedAt: past && status !== "BOOKED" ? t.departAt : null })) },
        },
      });
    }
    // một vài vé hủy có hoàn tiền
    if (past && rnd() < 0.2) {
      const s = free.shift();
      if (s) {
        await prisma.booking.create({
          data: {
            orgId: org.id, tripId: t.id, code: code(), name: fakeName(), phone: fakePhone(), channel: "PHONE", status: "CANCELLED", total: 0,
            paidAmount: t.price, refunded: Math.round(t.price * 0.9), payMethod: "TRANSFER", collectedById: agent.id, paidAt: new Date(t.departAt.getTime() - 3 * 86_400_000),
            cancelledAt: new Date(t.departAt.getTime() - 86_400_000), createdById: agent.id,
            tickets: { create: [{ tripId: t.id, seatCode: s, price: t.price, active: false }] },
          },
        });
      }
    }
    // chi phí dọc đường của chuyến đã chạy
    if (past) {
      const fuel = t.route.name.includes("Nha Trang") ? between(3_400, 4_100) * 1000 : between(2_600, 3_200) * 1000;
      const exp: [ExpenseCategory, number, string][] = [["FUEL", fuel, "Đổ dầu"], ["TOLL", t.route.name.includes("Nha Trang") ? 410_000 : 285_000, "Phí cao tốc, trạm BOT"], ["PARKING", 120_000, "Phí bến"]];
      for (const [category, amount, note] of exp) {
        await prisma.expense.create({ data: { orgId: org.id, date: t.date, category, amount, note, tripId: t.id, vehicleId: t.vehicleId, createdById: driver } });
      }
    }
  }

  // chi phí của xe không gắn chuyến
  const loose: [number, ExpenseCategory, number, number, string][] = [
    [v[5].id, "REPAIR", -6, 18_500_000, "Thay bộ ly hợp, láng đĩa phanh"], [v[0].id, "MAINTENANCE", -10, 4_200_000, "Bảo dưỡng định kỳ 10.000 km"],
    [v[3].id, "MAINTENANCE", -4, 3_650_000, "Thay dầu, lọc gió, kiểm tra điều hòa"], [v[1].id, "INSURANCE", -12, 9_800_000, "Bảo hiểm trách nhiệm dân sự năm"],
  ];
  for (const [vehicleId, category, d, amount, note] of loose) await prisma.expense.create({ data: { orgId: org.id, date: dbDate(addDays(today, d)), category, amount, note, vehicleId, createdById: owner.id } });
  await prisma.expense.create({ data: { orgId: org.id, date: dbDate(addDays(today, -7)), category: "SALARY", amount: 32_000_000, note: "Lương phòng vé, điều hành nửa tháng", createdById: owner.id } });

  await prisma.auditLog.create({ data: { orgId: org.id, userId: owner.id, action: "seed", summary: "Tạo dữ liệu mẫu" } });
  const counts = { trips: await prisma.trip.count(), bookings: await prisma.booking.count(), tickets: await prisma.ticket.count({ where: { active: true } }) };
  console.log(`Xong: ${org.name}`, counts);
  console.log(`Đăng nhập: chủ xe 0900000001, điều hành 0900000002, phòng vé 0900000003, kế toán 0900000004, tài xế 0900000011 (mật khẩu: ${PASSWORD})`);
  console.log("Trang đặt vé của khách: /book/phuong-nam");
}

main().finally(() => prisma.$disconnect());
