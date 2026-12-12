/**
 * Dữ liệu mẫu cho database dev: "Nhà xe Thảo Chi", chạy Phú Yên ⇄ Sài Gòn: xe đi theo cặp, ngày đi ngày về.
 * Nhân viên, khách, số điện thoại, tài khoản ngân hàng đều là giả, không có người thật.
 * XÓA SẠCH database rồi tạo lại. Chạy: npm run db:seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient, type BookingStatus, type ExpenseCategory, type PayMethod } from "@prisma/client";
import { buildSeats, PRESETS } from "../src/lib/seats.js";
import { addDays, atVn, dbDate, vnDate } from "../src/lib/time.js";
import { ensureTrips } from "../src/services/trips.service.js";

const prisma = new PrismaClient();
const PASSWORD = "123456";

// số ngẫu nhiên lặp lại được, để mỗi lần seed ra cùng dữ liệu
let seed = 20261207;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => Math.round(a + rnd() * (b - a));

const HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
// tên đệm, tên theo giới để xưng hô anh / chị cho khớp
const NAM = { dem: ["Văn", "Minh", "Hữu", "Quốc", "Gia", "Bảo", "Thanh"], ten: ["An", "Bình", "Dũng", "Hiếu", "Khánh", "Long", "Nam", "Phúc", "Quân", "Trung", "Sơn", "Tâm"] };
const NU = { dem: ["Thị", "Ngọc", "Thu", "Thanh", "Bảo"], ten: ["Châu", "Giang", "Hà", "Lan", "Mai", "Thảo", "Vy", "Yến", "Tâm", "An"] };
const fakePerson = () => {
  const male = rnd() < 0.5;
  const g = male ? NAM : NU;
  return { name: `${pick(HO)} ${pick(g.dem)} ${pick(g.ten)}`, salutation: male ? ("ANH" as const) : ("CHI" as const) };
};
const fakePhone = () => `0900${String(between(0, 999999)).padStart(6, "0")}`;

async function main() {
  const tables = ["AuditLog", "Notification", "PushSubscription", "Parcel", "PartnerPayout", "Expense", "Ticket", "Booking", "TripCrew", "Trip", "Schedule", "RouteStop", "Route", "Vehicle", "SeatLayout", "Partner", "User", "Organization"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const org = await prisma.organization.create({
    data: {
      name: "Nhà xe Thảo Chi", phone: "1900 0000", address: "Bến xe Tuy Hòa, Phú Yên", publicSlug: "thao-chi", holdMinutes: 15,
      bankBin: "970436", bankAccount: "0000123456789", bankAccountName: "NHA XE THAO CHI",
    },
  });
  const hash = await bcrypt.hash(PASSWORD, 10);
  type R = "OWNER" | "AGENT" | "DRIVER";
  const user = (name: string, phone: string, role: R | R[], extra: object = {}) =>
    prisma.user.create({ data: { orgId: org.id, name, phone, roles: Array.isArray(role) ? role : [role], passwordHash: hash, ...extra } });
  const today = vnDate();

  const owner = await user("Phạm Quốc Bảo", "0900000001", "OWNER");
  const agent = await user("Ngô Thu Hà", "0900000003", "AGENT");
  await user("Đỗ Minh Châu", "0900000004", "AGENT");
  const driverData = [
    ["Trần Văn Hùng", "0900000011", "FC", 300], ["Vũ Hữu Phước", "0900000012", "E", 7], ["Bùi Quốc Thịnh", "0900000013", "FC", 400],
    ["Đặng Văn Lực", "0900000014", "E", 200], ["Hoàng Minh Trí", "0900000015", "E", 500], ["Lý Văn Toàn", "0900000016", "FC", -3],
  ] as const;
  const drivers = [];
  for (const [name, phone, cls, days] of driverData) {
    drivers.push(await user(name, phone, "DRIVER", { licenseNo: `78${phone.slice(-6)}0000`, licenseClass: cls, licenseExpiry: dbDate(addDays(today, days)), tripPay: 450_000 }));
  }
  const helpers = [await user("Dương Gia Khang", "0900000021", "DRIVER", { tripPay: 250_000 }), await user("Ngô Bảo Long", "0900000022", "DRIVER", { tripPay: 250_000 })];

  // cộng tác viên: một khách sạn có tài khoản tự đặt (0900000031), một đại lý vé, một người quen ở bến
  const ctvUser = await user("Khách sạn Hướng Dương", "0900000031", "PARTNER");
  const partners = [
    await prisma.partner.create({ data: { orgId: org.id, name: "Khách sạn Hướng Dương", phone: "0900000031", commission: 30_000, note: "Lễ tân đặt cho khách lưu trú", userId: ctvUser.id } }),
    await prisma.partner.create({ data: { orgId: org.id, name: "Đại lý vé Hòa Hiệp", phone: "0900000032", commission: 40_000 } }),
    await prisma.partner.create({ data: { orgId: org.id, name: "Cô Năm quán nước bến xe", phone: "0900000033", commission: 20_000 } }),
  ];
  await prisma.partner.create({ data: { orgId: org.id, name: "Tiệm tạp hóa Ngọc Lan", phone: "0900000034", commission: 25_000, active: false, note: "Ngừng hợp tác" } });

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
    await veh("78B-000.01", sleeper.id, 150, 200, 300), await veh("78B-000.02", sleeper.id, 12, 180, 250), await veh("78B-000.03", sleeper.id, 90, 25, 200),
    await veh("78B-000.04", limo.id, 160, 210, 330), await veh("78B-000.05", limo.id, 120, 140, 18), await veh("78B-000.06", sleeper.id, 60, 90, 120, "MAINTENANCE"),
    await veh("78B-000.07", sleeper.id, 210, 260, 280),
  ];

  const route = (name: string, durationMinutes: number, stops: [string, number][]) =>
    prisma.route.create({ data: { orgId: org.id, name, durationMinutes, stops: { create: stops.map(([n, o], i) => ({ name: n, offsetMinutes: o, position: i })) } }, include: { stops: true } });
  // Phú Yên vào Sài Gòn theo QL1 và cao tốc, và chiều về: xe tới Sài Gòn thì quay đầu chạy về Phú Yên
  const pysg = await route("Phú Yên – Sài Gòn", 660, [
    ["Bến xe Tuy Hòa", 0], ["Đông Hòa", 35], ["Vạn Giã", 90], ["Ninh Hòa", 130], ["Nha Trang", 180],
    ["Cam Ranh", 240], ["Phan Rang", 320], ["Phan Thiết", 480], ["Ngã tư Vũng Tàu", 620], ["Bến xe Miền Đông mới", 660],
  ]);
  const sgpy = await route("Sài Gòn – Phú Yên", 660, [
    ["Bến xe Miền Đông mới", 0], ["Ngã tư Vũng Tàu", 40], ["Phan Thiết", 180], ["Phan Rang", 340], ["Cam Ranh", 420],
    ["Nha Trang", 480], ["Ninh Hòa", 530], ["Vạn Giã", 570], ["Đông Hòa", 625], ["Bến xe Tuy Hòa", 660],
  ]);

  const all = [1, 2, 3, 4, 5, 6, 7];
  const sch = (routeId: number, departTime: string, layoutId: number, price: number) =>
    prisma.schedule.create({ data: { orgId: org.id, routeId, departTime, weekdays: all, layoutId, price } });
  // Xe chạy theo cặp cùng loại: ngày chẵn xe đầu đi Phú Yên → Sài Gòn, xe sau về Sài Gòn → Phú Yên; ngày lẻ đổi chiều.
  // Nên lịch không gắn cố định xe, tài xế (đổi theo ngày); dữ liệu mẫu xếp sẵn 14 ngày qua tới 7 ngày tới.
  // Tài xế đi theo xe; 0900000012 GPLX sắp hết hạn, 0900000016 GPLX đã hết hạn để thấy cảnh báo. 78B-000.06 đang sửa.
  type Bus = { vehicleId: number; driverId: number; helperId: number | null };
  const bus = (vi: number, di: number, hi: number | null = null): Bus => ({ vehicleId: v[vi].id, driverId: drivers[di].id, helperId: hi === null ? null : helpers[hi].id });
  const pairs = [
    { py: "07:30", sg: "08:00", layout: sleeper.id, price: 350_000, buses: [bus(6, 3), bus(0, 0, 0)] }, // ngày mai 0900000011 chạy 07:30 PY → SG
    { py: "19:30", sg: "18:00", layout: limo.id, price: 480_000, buses: [bus(3, 1), bus(4, 4)] },
    { py: "20:30", sg: "20:00", layout: sleeper.id, price: 350_000, buses: [bus(1, 2, 1), bus(2, 5)] },
  ];
  const slots: { scheduleId: number; pair: number; back: boolean }[] = [];
  for (const [i, p] of pairs.entries()) {
    slots.push({ scheduleId: (await sch(pysg.id, p.py, p.layout, p.price)).id, pair: i, back: false });
    slots.push({ scheduleId: (await sch(sgpy.id, p.sg, p.layout, p.price)).id, pair: i, back: true });
  }
  const busFor = (pair: number, back: boolean, d: number) => pairs[pair].buses[(((d % 2) + 2) % 2 + (back ? 1 : 0)) % 2];
  const crewOf = (b: Bus) => [{ userId: b.driverId, role: "DRIVER" as const }, ...(b.helperId ? [{ userId: b.helperId, role: "ASSISTANT" as const }] : [])];

  // ---------- 14 ngày đã chạy + hôm nay + 7 ngày tới ----------
  for (let d = -14; d <= 7; d++) {
    const date = addDays(today, d);
    if (d >= 0) await ensureTrips(org.id, date);
    for (const sl of slots) {
      const b = busFor(sl.pair, sl.back, d);
      if (d < 0) {
        // ngày đã qua: ensureTrips không tạo, tự tạo từ lịch
        const s = await prisma.schedule.findUniqueOrThrow({ where: { id: sl.scheduleId }, include: { route: true } });
        const departAt = atVn(date, s.departTime);
        const arriveAt = new Date(departAt.getTime() + s.route.durationMinutes * 60_000);
        await prisma.trip.create({
          data: {
            orgId: org.id, routeId: s.routeId, scheduleId: s.id, date: dbDate(date), departAt, arriveAt, layoutId: s.layoutId, price: s.price,
            vehicleId: b.vehicleId, status: "ARRIVED", departedAt: departAt, arrivedAt: arriveAt, crew: { create: crewOf(b) },
          },
        });
      } else {
        const t = await prisma.trip.findFirstOrThrow({ where: { scheduleId: sl.scheduleId, date: dbDate(date) } });
        await prisma.trip.update({ where: { id: t.id }, data: { vehicleId: b.vehicleId, crew: { deleteMany: {}, create: crewOf(b) } } });
      }
    }
  }
  // chuyến hôm nay đã qua giờ (đã xếp xe): đã xuất bến hoặc đã tới
  const nowD = new Date();
  for (const t of await prisma.trip.findMany({ where: { orgId: org.id, date: dbDate(today), departAt: { lt: nowD }, vehicleId: { not: null } } })) {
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
      const channel = pick(["COUNTER", "COUNTER", "PHONE", "PHONE", "ONLINE", "PARTNER"] as const);
      const partner = channel === "PARTNER" ? pick(partners) : null;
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
          orgId: org.id, tripId: t.id, code: code(), ...fakePerson(), phone: fakePhone(), channel, status, total, partnerId: partner?.id ?? null,
          pickupStopId: pickup.id, dropoffStopId: stops[stops.length - 1].id,
          holdUntil: status === "HOLD" ? new Date(now + between(3, 14) * 60_000) : null,
          paidAmount: status === "PAID" ? total : 0, payMethod: method, collectedById: collector, paidAt: status === "PAID" ? (past ? created : new Date(now - between(1, 600) * 60_000)) : null,
          createdById: channel === "ONLINE" ? null : partner?.id === partners[0].id ? ctvUser.id : agent.id, createdAt: created,
          tickets: { create: mine.map((s) => ({ tripId: t.id, seatCode: s, price: t.price, commission: partner?.commission ?? 0, boardedAt: past && status !== "BOOKED" ? t.departAt : null })) },
        },
      });
    }
    // một vài vé hủy có hoàn tiền
    if (past && rnd() < 0.2) {
      const s = free.shift();
      if (s) {
        await prisma.booking.create({
          data: {
            orgId: org.id, tripId: t.id, code: code(), ...fakePerson(), phone: fakePhone(), channel: "PHONE", status: "CANCELLED", total: 0,
            paidAmount: t.price, refunded: Math.round(t.price * 0.9), payMethod: "TRANSFER", collectedById: agent.id, paidAt: new Date(t.departAt.getTime() - 3 * 86_400_000),
            cancelledAt: new Date(t.departAt.getTime() - 86_400_000), createdById: agent.id,
            tickets: { create: [{ tripId: t.id, seatCode: s, price: t.price, active: false }] },
          },
        });
      }
    }
    // chi phí dọc đường của chuyến đã chạy
    if (past) {
      const exp: [ExpenseCategory, number, string][] = [["FUEL", between(4_300, 5_200) * 1000, "Đổ dầu"], ["TOLL", 640_000, "Phí cao tốc, trạm BOT"], ["PARKING", 150_000, "Phí bến"]];
      for (const [category, amount, note] of exp) {
        await prisma.expense.create({ data: { orgId: org.id, date: t.date, category, amount, note, tripId: t.id, vehicleId: t.vehicleId, createdById: driver } });
      }
    }
  }

  // hàng gửi theo xe: vài đơn mỗi chuyến từ 14 ngày trước tới ngày mai
  const GOODS: [string, number, number][] = [
    ["Thùng xoài", 2, 60_000], ["Bao gạo 25kg", 1, 50_000], ["Thùng cá khô", 1, 80_000], ["Giỏ trái cây", 1, 40_000], ["Hồ sơ giấy tờ", 1, 30_000],
    ["Thùng nước mắm", 2, 70_000], ["Xe đạp trẻ em", 1, 120_000], ["Hộp linh kiện điện thoại", 1, 50_000], ["Bao khoai lang", 3, 45_000],
  ];
  let parcelN = 0;
  for (const t of trips) {
    if (t.date > dbDate(addDays(today, 1)) || !t.vehicleId) continue;
    const past = t.departAt.getTime() < now;
    const arrived = (await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).status === "ARRIVED";
    const driver = t.crew.find((c) => c.role === "DRIVER")!.userId;
    const stops = t.route.stops;
    for (let i = between(0, 4); i > 0; i--) {
      const [what, maxPieces, base] = pick(GOODS);
      const pieces = between(1, maxPieces);
      const fee = base * pieces;
      const payer = rnd() < 0.6 ? ("SENDER" as const) : ("RECEIVER" as const);
      const to = rnd() < 0.7 ? stops[stops.length - 1] : pick(stops.slice(3, -1));
      const delivered = arrived;
      const paid = payer === "SENDER" || delivered;
      const created = new Date(t.departAt.getTime() - between(1, 20) * 3_600_000);
      const s = fakePerson(), r = fakePerson();
      await prisma.parcel.create({
        data: {
          orgId: org.id, tripId: t.id, code: `H${String(++parcelN).padStart(5, "0")}`, description: pieces > 1 ? `${pieces} ${what.toLowerCase()}` : what, pieces,
          senderName: s.name, senderPhone: fakePhone(), receiverName: r.name, receiverPhone: fakePhone(), fromStopId: stops[0].id, toStopId: to.id,
          fee, payer, status: delivered ? "DELIVERED" : past ? "LOADED" : "WAITING", loadedAt: past ? t.departAt : null, deliveredAt: delivered ? t.arriveAt : null,
          paidAmount: paid ? fee : 0, payMethod: paid ? (payer === "SENDER" ? pick(["CASH", "TRANSFER"] as const) : "CASH") : null,
          paidAt: paid ? (payer === "SENDER" ? created : t.arriveAt) : null, collectedById: paid ? (payer === "SENDER" ? agent.id : driver) : null,
          createdById: agent.id, createdAt: created,
        },
      });
    }
  }

  // chi phí của xe không gắn chuyến
  const loose: [number, ExpenseCategory, number, number, string][] = [
    [v[5].id, "REPAIR", -6, 18_500_000, "Thay bộ ly hợp, láng đĩa phanh"], [v[0].id, "MAINTENANCE", -10, 4_200_000, "Bảo dưỡng định kỳ 10.000 km"],
    [v[3].id, "MAINTENANCE", -4, 3_650_000, "Thay dầu, lọc gió, kiểm tra điều hòa"], [v[1].id, "INSURANCE", -12, 9_800_000, "Bảo hiểm trách nhiệm dân sự năm"],
  ];
  for (const [vehicleId, category, d, amount, note] of loose) await prisma.expense.create({ data: { orgId: org.id, date: dbDate(addDays(today, d)), category, amount, note, vehicleId, createdById: owner.id } });
  await prisma.expense.create({ data: { orgId: org.id, date: dbDate(addDays(today, -7)), category: "SALARY", amount: 32_000_000, note: "Lương văn phòng nửa tháng", createdById: owner.id } });

  // đã trả hoa hồng tuần trước cho hai CTV (một phần)
  await prisma.partnerPayout.create({ data: { orgId: org.id, partnerId: partners[0].id, amount: 600_000, note: "Chuyển khoản tuần trước", paidAt: atVn(addDays(today, -7), "17:00"), createdById: owner.id } });
  await prisma.partnerPayout.create({ data: { orgId: org.id, partnerId: partners[1].id, amount: 800_000, note: "Tiền mặt", paidAt: atVn(addDays(today, -5), "09:00"), createdById: owner.id } });

  await prisma.auditLog.create({ data: { orgId: org.id, userId: owner.id, action: "seed", summary: "Tạo dữ liệu mẫu" } });
  const counts = { trips: await prisma.trip.count(), bookings: await prisma.booking.count(), tickets: await prisma.ticket.count({ where: { active: true } }), parcels: await prisma.parcel.count() };
  console.log(`Xong: ${org.name}`, counts);
  console.log(`Đăng nhập: chủ xe 0900000001, văn phòng 0900000003 / 0900000004, tài xế 0900000011, phụ xe 0900000021, cộng tác viên 0900000031 (mật khẩu: ${PASSWORD})`);
  console.log("Trang đặt vé của khách: /book/thao-chi");
}

main().finally(() => prisma.$disconnect());
