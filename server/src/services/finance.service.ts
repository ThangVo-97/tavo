import type { ExpenseCategory, User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { earnedCommission, sumBy, tripMoney } from "../lib/pnl.js";
import { atVn, dateSchema, dateStr, dbDate, monthRange, vnDate } from "../lib/time.js";
import { tripLabel } from "./trips.service.js";

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  FUEL: "Nhiên liệu", TOLL: "Cầu đường", MAINTENANCE: "Bảo dưỡng", REPAIR: "Sửa chữa", SALARY: "Lương", PARKING: "Bến bãi", INSURANCE: "Bảo hiểm, đăng kiểm", OTHER: "Khác",
};
const CATEGORIES = Object.keys(CATEGORY_LABEL) as [ExpenseCategory, ...ExpenseCategory[]];

export const expenseInput = z.object({
  date: dateSchema,
  category: z.enum(CATEGORIES),
  amount: z.number().int().min(1000, "Số tiền ít nhất 1.000đ").max(2_000_000_000),
  vehicleId: z.number().int().nullish(),
  tripId: z.number().int().nullish(),
  note: z.string().trim().max(200).nullish(),
});
export const expensePatch = expenseInput.partial();
export const listQuery = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), vehicleId: z.coerce.number().int().optional(), category: z.enum(CATEGORIES).optional() });

async function assertRefs(orgId: number, i: { vehicleId?: number | null; tripId?: number | null }) {
  if (i.vehicleId && !(await prisma.vehicle.count({ where: { id: i.vehicleId, orgId } }))) throw new HttpError(400, "Không tìm thấy xe");
  if (i.tripId && !(await prisma.trip.count({ where: { id: i.tripId, orgId } }))) throw new HttpError(400, "Không tìm thấy chuyến");
}

export async function expenses(orgId: number, q: z.infer<typeof listQuery>) {
  const [from, to] = monthRange(q.month);
  const list = await prisma.expense.findMany({
    where: { orgId, date: { gte: dbDate(from), lte: dbDate(to) }, vehicleId: q.vehicleId, category: q.category },
    include: { vehicle: { select: { plate: true } }, trip: { include: { route: true } }, createdBy: { select: { name: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
  });
  return list.map((e) => ({
    id: e.id, date: dateStr(e.date), category: e.category, amount: e.amount, note: e.note, vehicleId: e.vehicleId, plate: e.vehicle?.plate ?? null,
    tripId: e.tripId, trip: e.trip ? tripLabel(e.trip) : null, createdBy: e.createdBy?.name ?? null,
  }));
}

export async function createExpense(actor: User, input: z.infer<typeof expenseInput>) {
  await assertRefs(actor.orgId, input);
  let vehicleId = input.vehicleId ?? null;
  if (input.tripId && !vehicleId) vehicleId = (await prisma.trip.findUniqueOrThrow({ where: { id: input.tripId } })).vehicleId;
  const e = await prisma.expense.create({ data: { ...input, date: dbDate(input.date), vehicleId, tripId: input.tripId ?? null, note: input.note ?? null, orgId: actor.orgId, createdById: actor.id } });
  await audit(actor.orgId, actor.id, "expense.create", `Ghi chi ${CATEGORY_LABEL[e.category].toLowerCase()} ${e.amount.toLocaleString("vi-VN")}đ ngày ${input.date}`);
  return { id: e.id };
}

export async function updateExpense(actor: User, id: number, input: z.infer<typeof expensePatch>) {
  await prisma.expense.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  await assertRefs(actor.orgId, input);
  const e = await prisma.expense.update({ where: { id }, data: { ...input, date: input.date ? dbDate(input.date) : undefined } });
  await audit(actor.orgId, actor.id, "expense.update", `Sửa khoản chi ${CATEGORY_LABEL[e.category].toLowerCase()} ${e.amount.toLocaleString("vi-VN")}đ`);
  return { ok: true };
}

export async function removeExpense(actor: User, id: number) {
  const e = await prisma.expense.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  await prisma.expense.delete({ where: { id } });
  await audit(actor.orgId, actor.id, "expense.remove", `Xóa khoản chi ${CATEGORY_LABEL[e.category].toLowerCase()} ${e.amount.toLocaleString("vi-VN")}đ ngày ${dateStr(e.date)}`);
  return { ok: true };
}

export const reportQuery = z.object({ from: dateSchema, to: dateSchema }).refine((q) => q.from <= q.to, "Ngày bắt đầu phải trước ngày kết thúc");

/** Chuyến đã chạy thì mới tính tiền công tổ lái. */
const RAN = new Set(["DEPARTED", "ARRIVED"]);

/**
 * Lãi lỗ trong khoảng ngày: theo chuyến (doanh thu = tiền đã thu − đã hoàn của vé chuyến đó; chi = khoản ghi cho chuyến + tiền công tổ lái),
 * theo tuyến, theo xe (cộng chi phí của xe không gắn chuyến), theo loại chi, tiền chưa thu, tiền mặt từng người đang giữ.
 */
export async function report(orgId: number, q: z.infer<typeof reportQuery>) {
  const range = { gte: dbDate(q.from), lte: dbDate(q.to) };
  const trips = await prisma.trip.findMany({
    where: { orgId, date: range },
    include: {
      route: true, vehicle: true, crew: { include: { user: { select: { tripPay: true } } } },
      bookings: { select: { paidAmount: true, refunded: true, status: true, total: true, tickets: { select: { active: true, commission: true } } } }, expenses: { select: { amount: true, category: true } },
      _count: { select: { tickets: { where: { active: true } } } },
    },
    orderBy: { departAt: "asc" },
  });
  const rows = trips.map((t) => {
    const m = tripMoney(t.bookings, RAN.has(t.status) ? t.crew.map((c) => c.user.tripPay) : [], t.expenses, earnedCommission(t.bookings));
    return { id: t.id, label: tripLabel(t), date: dateStr(t.date), status: t.status, route: t.route.name, plate: t.vehicle?.plate ?? null, vehicleId: t.vehicleId, seats: t._count.tickets, ...m };
  }).filter((r) => r.status !== "CANCELLED" || r.revenue || r.expenses);

  const loose = await prisma.expense.findMany({ where: { orgId, date: range, tripId: null }, include: { vehicle: { select: { plate: true } } } });
  const tripExpenses = trips.flatMap((t) => t.expenses);

  const byRoute = [...sumBy(rows, (r) => r.route, (r) => r)].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.profit - a.profit);
  const vehicleMap = sumBy(rows.filter((r) => r.plate), (r) => r.plate!, (r) => r);
  for (const e of loose.filter((x) => x.vehicle)) {
    const cur = vehicleMap.get(e.vehicle!.plate) ?? { revenue: 0, crewPay: 0, commission: 0, expenses: 0, profit: 0, trips: 0 };
    cur.expenses += e.amount;
    cur.profit -= e.amount;
    vehicleMap.set(e.vehicle!.plate, cur);
  }
  const byVehicle = [...vehicleMap].map(([plate, v]) => ({ plate, ...v })).sort((a, b) => b.profit - a.profit);

  const cats = new Map<string, number>();
  for (const e of [...tripExpenses, ...loose]) cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount);
  const crewPay = rows.reduce((s, r) => s + r.crewPay, 0);
  const commission = rows.reduce((s, r) => s + r.commission, 0);
  const byCategory = [
    ...[...cats].map(([k, amount]) => ({ key: k, label: CATEGORY_LABEL[k as ExpenseCategory], amount })),
    ...(crewPay ? [{ key: "CREW", label: "Tiền công tài xế, phụ xe", amount: crewPay }] : []),
    ...(commission ? [{ key: "PARTNER", label: "Hoa hồng cộng tác viên", amount: commission }] : []),
  ].sort((a, b) => b.amount - a.amount);

  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  const expenseTotal = byCategory.reduce((s, c) => s + c.amount, 0);

  // chưa thu: vé đã xác nhận trên chuyến đã chạy mà chưa trả tiền
  const unpaid = trips.filter((t) => RAN.has(t.status)).flatMap((t) => t.bookings.filter((b) => b.status === "BOOKED"));

  // tiền đã thu trong khoảng (theo ngày thu), theo người thu và hình thức: để đối soát tiền mặt tài xế, phòng vé đang giữ
  const paid = await prisma.booking.groupBy({
    by: ["collectedById", "payMethod"], where: { orgId, paidAt: { gte: atVn(q.from, "00:00"), lt: new Date(atVn(q.to, "00:00").getTime() + 86_400_000) } },
    _sum: { paidAmount: true }, _count: true,
  });
  const people = new Map((await prisma.user.findMany({ where: { id: { in: paid.map((p) => p.collectedById).filter((x): x is number => !!x) } } })).map((u) => [u.id, u]));
  const collectors = paid.map((p) => ({
    name: p.collectedById ? people.get(p.collectedById)?.name ?? "--" : "Không rõ", roles: p.collectedById ? people.get(p.collectedById)?.roles ?? [] : [],
    method: p.payMethod, amount: p._sum.paidAmount ?? 0, bookings: p._count,
  })).sort((a, b) => b.amount - a.amount);

  return {
    from: q.from, to: q.to,
    totals: { revenue, expenses: expenseTotal, profit: revenue - expenseTotal, trips: rows.filter((r) => RAN.has(r.status)).length, seats: rows.reduce((s, r) => s + r.seats, 0) },
    trips: rows, byRoute, byVehicle, byCategory,
    unpaid: { count: unpaid.length, amount: unpaid.reduce((s, b) => s + b.total - b.paidAmount, 0) },
    collectors,
  };
}

/** Tổng quan hôm nay cho chủ xe / điều hành. */
export async function dashboard(orgId: number) {
  const today = vnDate();
  const day = dbDate(today);
  const trips = await prisma.trip.findMany({
    where: { orgId, date: day, status: { not: "CANCELLED" } },
    include: { layout: true, _count: { select: { tickets: { where: { active: true } } } } },
  });
  const seatTotal = trips.reduce((s, t) => s + (t.layout.seats as unknown[]).length, 0);
  const sold = trips.reduce((s, t) => s + t._count.tickets, 0);
  const start = atVn(today, "00:00");
  const collected = await prisma.booking.aggregate({ where: { orgId, paidAt: { gte: start } }, _sum: { paidAmount: true } });
  const holds = await prisma.booking.count({ where: { orgId, status: "HOLD", holdUntil: { gt: new Date() } } });
  return {
    date: today,
    trips: trips.length, running: trips.filter((t) => t.status === "DEPARTED").length, done: trips.filter((t) => t.status === "ARRIVED").length,
    seats: { total: seatTotal, sold },
    collectedToday: collected._sum.paidAmount ?? 0,
    holds,
  };
}
