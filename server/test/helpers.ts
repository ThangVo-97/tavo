import { createServer } from "node:http";
import bcrypt from "bcryptjs";
import request from "supertest";
import type { Role } from "@prisma/client";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/db.js";
import { buildSeats, PRESETS } from "../src/lib/seats.js";
import { addDays, vnDate } from "../src/lib/time.js";

/**
 * Một server lắng nghe sẵn cho cả bộ test. Truyền thẳng app cho supertest thì mỗi request dựng server mới trên cổng ngẫu nhiên;
 * kết nối giữ lại (keep-alive) có lúc đi nhầm sang server của request khác, làm test hỏng lúc được lúc không (socket hang up, sai mã lỗi).
 */
export const app = createServer(createApp()).listen(0);
app.unref();
export { prisma };

export async function resetDb() {
  const tables = ["AuditLog", "OrgPhoto", "Notification", "PushSubscription", "Parcel", "Expense", "Ticket", "Booking", "TripCrew", "Trip", "Schedule", "RouteStop", "Route", "Vehicle", "SeatLayout", "User", "Organization"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

const HASH = bcrypt.hashSync("123456", 4);
let phoneN = 0;
let slugN = 0;

export async function makeOrg(extra: object = {}) {
  return prisma.organization.create({ data: { name: "Nhà xe Thử", publicSlug: `thu-${++slugN}`, ...extra } });
}

export async function makeUser(orgId: number, role: Role | Role[], extra: object = {}) {
  const phone = `0911${String(++phoneN).padStart(6, "0")}`;
  return prisma.user.create({ data: { orgId, name: `${role} ${phoneN}`, phone, roles: Array.isArray(role) ? role : [role], passwordHash: HASH, ...extra } });
}

/** Đăng nhập, trả agent giữ cookie. */
export async function login(phone: string) {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/login").send({ phone, password: "123456" });
  if (r.status !== 200) throw new Error(`login ${phone}: ${r.status} ${JSON.stringify(r.body)}`);
  return agent;
}

/** Nhà xe có 1 tuyến 3 điểm, sơ đồ limo 9 chỗ, 1 xe, 1 tài xế, lịch 08:00 hằng ngày; chủ xe đã đăng nhập. */
export async function setup() {
  const org = await makeOrg({ bankBin: "970436", bankAccount: "0123456789", bankAccountName: "NHA XE THU" });
  const owner = await makeUser(org.id, "OWNER");
  const driver = await makeUser(org.id, "DRIVER", { tripPay: 400_000 });
  const p = PRESETS.limo9;
  const layout = await prisma.seatLayout.create({ data: { orgId: org.id, name: p.name, floors: p.floors, rows: p.rows, cols: p.cols, seats: buildSeats(p.floors, p.cells()) } });
  const vehicle = await prisma.vehicle.create({ data: { orgId: org.id, plate: "51B-111.11", layoutId: layout.id } });
  const route = await prisma.route.create({
    data: { orgId: org.id, name: "A – C", durationMinutes: 300, stops: { create: [{ name: "Bến A", offsetMinutes: 0, position: 0 }, { name: "Điểm B", offsetMinutes: 120, position: 1 }, { name: "Bến C", offsetMinutes: 300, position: 2 }] } },
    include: { stops: { orderBy: { position: "asc" } } },
  });
  const schedule = await prisma.schedule.create({ data: { orgId: org.id, routeId: route.id, departTime: "08:00", weekdays: [1, 2, 3, 4, 5, 6, 7], layoutId: layout.id, price: 250_000, vehicleId: vehicle.id, driverId: driver.id } });
  const ownerAgent = await login(owner.phone);
  return { org, owner, driver, layout, vehicle, route, schedule, as: ownerAgent };
}

export const tomorrow = () => addDays(vnDate(), 1);

/** Chuyến ngày mai theo lịch (tạo nếu chưa có). */
export async function tripTomorrow(as: request.Agent) {
  const r = await as.get(`/api/admin/trips?date=${tomorrow()}`);
  return r.body.trips[0] as { id: number; route: { stops: { id: number }[] } };
}

/** Dời giờ chạy của chuyến về sắp tới (30 phút nữa) để tài xế bắt đầu đón khách, xuất bến được. Ngày chạy giữ nguyên. */
export async function departSoon(tripId: number, minutes = 30) {
  const departAt = new Date(Date.now() + minutes * 60_000);
  const t = await prisma.trip.findUniqueOrThrow({ where: { id: tripId }, include: { route: true } });
  await prisma.trip.update({ where: { id: tripId }, data: { departAt, arriveAt: new Date(departAt.getTime() + t.route.durationMinutes * 60_000) } });
}
