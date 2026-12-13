import { Prisma, type TripStatus, type User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { findConflicts, overlaps, TURNAROUND_MIN, type Slot } from "../lib/conflicts.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, atVn, dateSchema, dateStr, daysFromToday, dbDate, isoWeekday, timeSchema, vnDate, vnTime } from "../lib/time.js";
import { docWarnings, seatsOf } from "./fleet.service.js";
import { notify } from "./notify.service.js";

/** Chuyến theo lịch được tạo sẵn tới chừng này ngày sau hôm nay (để bán vé trước). */
export const MAX_AHEAD_DAYS = 60;

const fmtDay = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
/** Thông báo cho người trong tổ lái, chỉ chuyến chưa chạy xong (sửa sổ chuyến cũ thì không làm phiền). */
const upcoming = (t: { arriveAt: Date }) => t.arriveAt > new Date();

export const tripLabel = (t: { departAt: Date; route: { name: string } }) => `${vnTime(t.departAt)} ${fmtDay(vnDate(t.departAt))} ${t.route.name}`;

/** Tạo chuyến của một ngày từ các lịch chạy đang bật (chỉ từ hôm nay tới MAX_AHEAD_DAYS ngày tới). Gọi lại nhiều lần không tạo trùng. */
export async function ensureTrips(orgId: number, date: string) {
  const ahead = daysFromToday(date);
  if (ahead < 0 || ahead > MAX_AHEAD_DAYS) return;
  const schedules = await prisma.schedule.findMany({ where: { orgId, active: true, weekdays: { has: isoWeekday(date) }, route: { active: true } }, include: { route: true } });
  if (!schedules.length) return;
  const have = new Set((await prisma.trip.findMany({ where: { scheduleId: { in: schedules.map((s) => s.id) }, date: dbDate(date) }, select: { scheduleId: true } })).map((t) => t.scheduleId));
  for (const s of schedules) {
    if (have.has(s.id)) continue;
    const departAt = atVn(date, s.departTime);
    try {
      await prisma.trip.create({
        data: {
          orgId, routeId: s.routeId, scheduleId: s.id, date: dbDate(date), departAt, arriveAt: new Date(departAt.getTime() + s.route.durationMinutes * 60_000),
          layoutId: s.layoutId, price: s.price, vehicleId: s.vehicleId,
          crew: s.driverId ? { create: [{ userId: s.driverId, role: "DRIVER" }] } : undefined,
        },
      });
    } catch (e) {
      // hai request cùng tạo: bỏ qua bản sau
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
}

/** Giữ chỗ online quá hạn mà chưa xác nhận thì hủy, nhả ghế. */
export async function releaseExpiredHolds(tx: Prisma.TransactionClient, where: { tripId?: number; orgId?: number }) {
  const expired = await tx.booking.findMany({ where: { ...where, status: "HOLD", holdUntil: { lt: new Date() } }, select: { id: true } });
  if (!expired.length) return;
  const ids = expired.map((b) => b.id);
  await tx.ticket.updateMany({ where: { bookingId: { in: ids } }, data: { active: false } });
  await tx.booking.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
}

export const INCIDENT_LABEL = { BREAKDOWN: "Hỏng xe", TRAFFIC: "Kẹt xe, chậm giờ", ACCIDENT: "Va chạm, tai nạn", OTHER: "Khác" } as const;

const tripInclude = {
  route: { include: { stops: { orderBy: { position: "asc" } } } },
  layout: true,
  vehicle: { include: { layout: { select: { id: true, name: true } } } },
  crew: { include: { user: true } },
  tickets: { where: { active: true }, select: { seatCode: true, boardedAt: true, noShowAt: true, booking: { select: { status: true, holdUntil: true } } } },
  incidents: { where: { resolvedAt: null }, orderBy: { createdAt: "asc" }, include: { reportedBy: { select: { name: true } } } },
  bookings: { where: { status: { not: "CANCELLED" } }, select: { paidAmount: true, refunded: true, total: true, status: true } },
  parcels: { select: { status: true, pieces: true, paidAmount: true, refunded: true } },
} satisfies Prisma.TripInclude;
type TripFull = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

function tripView(t: TripFull, conflicts: string[] = []) {
  const date = dateStr(t.date);
  const seats = seatsOf(t.layout);
  const live = t.tickets.filter((k) => !(k.booking.status === "HOLD" && k.booking.holdUntil && k.booking.holdUntil < new Date()));
  const driver = t.crew.find((c) => c.role === "DRIVER");
  const warnings: string[] = [];
  if (t.status !== "CANCELLED" && t.status !== "ARRIVED") {
    if (!t.vehicle) warnings.push("Chưa xếp xe");
    if (!driver) warnings.push("Chưa có tài xế");
    if (t.vehicle) {
      if (t.vehicle.status === "MAINTENANCE") warnings.push(`${t.vehicle.plate} đang bảo dưỡng`);
      if (t.vehicle.status === "RETIRED") warnings.push(`${t.vehicle.plate} đã ngừng chạy`);
      if (t.vehicle.layoutId !== t.layoutId) warnings.push(`${t.vehicle.plate} khác sơ đồ ghế đang bán (${t.layout.name})`);
      for (const w of docWarnings(t.vehicle, date)) if (w.days < 0) warnings.push(`${t.vehicle.plate}: ${w.doc} hết hạn ${fmtDay(w.date)}`);
    }
    for (const c of t.crew) {
      if (c.role === "DRIVER" && !c.user.licenseNo && !c.user.licenseExpiry) warnings.push(`${c.user.name} lái xe nhưng chưa có GPLX`);
      else if (c.user.licenseExpiry && c.role === "DRIVER" && dateStr(c.user.licenseExpiry) < date) warnings.push(`GPLX của ${c.user.name} hết hạn`);
      if (!c.user.active) warnings.push(`${c.user.name} đã nghỉ làm`);
    }
    warnings.push(...conflicts);
    // tài xế báo từ trên xe
    for (const i of t.incidents) warnings.push(`Sự cố: ${INCIDENT_LABEL[i.kind]}${i.note ? `, ${i.note}` : ""} (${i.reportedBy.name} báo lúc ${vnTime(i.createdAt)})`);
    const noShow = live.filter((k) => k.noShowAt).map((k) => k.seatCode).sort();
    if (noShow.length) warnings.push(`Khách không có mặt ở điểm đón: ghế ${noShow.join(", ")}`);
    const left = t.parcels.filter((x) => x.status === "WAITING");
    if (t.status === "DEPARTED" && left.length) warnings.push(`${left.length} đơn hàng chưa lên xe, còn ở bến: chuyển sang chuyến khác`);
  }
  const parcels = t.parcels.filter((x) => x.status !== "CANCELLED");
  return {
    id: t.id, date, departTime: vnTime(t.departAt), arriveTime: vnTime(t.arriveAt), departAt: t.departAt.toISOString(), arriveAt: t.arriveAt.toISOString(),
    status: t.status, price: t.price, note: t.note, scheduled: t.scheduleId !== null,
    route: { id: t.route.id, name: t.route.name, stops: t.route.stops.map((s) => ({ id: s.id, name: s.name, offsetMinutes: s.offsetMinutes })) },
    layout: { id: t.layout.id, name: t.layout.name, seatCount: seats.length },
    vehicle: t.vehicle ? { id: t.vehicle.id, plate: t.vehicle.plate, layoutId: t.vehicle.layoutId } : null,
    crew: t.crew.map((c) => ({ userId: c.userId, name: c.user.name, phone: c.user.phone, role: c.role })),
    seats: {
      total: seats.length, sold: live.length, boarded: live.filter((k) => k.boardedAt).length,
      held: live.filter((k) => k.booking.status === "HOLD").length, unpaid: live.filter((k) => k.booking.status === "BOOKED").length,
    },
    revenue: [...t.bookings, ...t.parcels].reduce((s, b) => s + b.paidAmount - b.refunded, 0),
    parcels: { count: parcels.length, pieces: parcels.reduce((s, x) => s + x.pieces, 0), waiting: parcels.filter((x) => x.status === "WAITING").length, delivered: parcels.filter((x) => x.status === "DELIVERED").length },
    warnings,
  };
}

/** Cảnh báo trùng giờ cho các chuyến `ids`, xét cả chuyến 2 ngày trước / sau (chuyến đêm, tuyến dài). */
async function conflictsFor(orgId: number, ids: number[], from: Date, to: Date) {
  const around = await prisma.trip.findMany({
    where: { orgId, status: { not: "CANCELLED" }, departAt: { gte: new Date(from.getTime() - 2 * 86_400_000), lte: new Date(to.getTime() + 2 * 86_400_000) } },
    include: { route: { select: { name: true } }, crew: { include: { user: { select: { id: true, name: true } } } }, vehicle: { select: { id: true, plate: true } } },
  });
  const slots: Slot[] = around.map((t) => ({ id: t.id, departAt: t.departAt, arriveAt: t.arriveAt, vehicleId: t.vehicleId, crewIds: t.crew.map((c) => c.userId), label: tripLabel(t) }));
  const names = new Map(around.flatMap((t) => t.crew.map((c) => [c.user.id, c.user.name] as const)));
  const plates = new Map(around.flatMap((t) => (t.vehicle ? [[t.vehicle.id, t.vehicle.plate] as const] : [])));
  return findConflicts(slots, new Set(ids), names, plates);
}

/** Hỏi xe, người bận cho một khoảng chạy: chuyến đang sửa (bỏ qua chính nó) hoặc chuyến tăng cường sắp tạo. */
export const busyQuery = z.object({
  routeId: z.coerce.number().int(),
  date: dateSchema,
  departTime: timeSchema,
  exclude: z.coerce.number().int().optional(),
});

/**
 * Xe, tài xế, phụ xe đã có chuyến khác chồng giờ (tính cả thời gian quay đầu) với khoảng chạy này.
 * Trả về lý do để màn hình xếp chuyến khóa lựa chọn đó.
 */
export async function busyFor(orgId: number, q: z.infer<typeof busyQuery>) {
  const route = await prisma.route.findFirst({ where: { id: q.routeId, orgId } });
  if (!route) throw new HttpError(400, "Không tìm thấy tuyến");
  // chuyến theo lịch chỉ sinh ra khi có người xem ngày đó: sinh trước để không bỏ sót xe, người đã có lịch
  for (const d of [addDays(q.date, -1), q.date, addDays(q.date, 1)]) await ensureTrips(orgId, d);
  const departAt = atVn(q.date, q.departTime);
  const slot = { departAt, arriveAt: new Date(departAt.getTime() + route.durationMinutes * 60_000) };
  if (q.exclude) {
    // chuyến đã có: giữ đúng thời gian chạy của nó (có thể khác tuyến hiện tại nếu tuyến bị sửa)
    const t = await prisma.trip.findFirst({ where: { id: q.exclude, orgId } });
    if (t) slot.arriveAt = new Date(departAt.getTime() + (t.arriveAt.getTime() - t.departAt.getTime()));
  }
  const around = await prisma.trip.findMany({
    where: {
      orgId, id: q.exclude ? { not: q.exclude } : undefined, status: { notIn: ["CANCELLED", "ARRIVED"] },
      departAt: { gte: new Date(departAt.getTime() - 2 * 86_400_000), lte: new Date(slot.arriveAt.getTime() + 2 * 86_400_000) },
    },
    include: { route: { select: { name: true } }, crew: true },
    orderBy: { departAt: "asc" },
  });
  const vehicles: Record<number, string> = {};
  const crew: Record<number, string> = {};
  for (const o of around) {
    if (!overlaps(slot, o)) continue;
    const why = `trùng chuyến ${tripLabel(o)}`;
    if (o.vehicleId) vehicles[o.vehicleId] ??= why;
    for (const c of o.crew) crew[c.userId] ??= why;
  }
  return { vehicles, crew };
}

/** Chặn xếp xe, người đang bận. Chỉ xét những gì vừa thêm vào (xếp cũ đã trùng thì vẫn hiện cảnh báo như trước). */
async function assertFree(orgId: number, q: z.infer<typeof busyQuery>, vehicleId: number | null, userIds: number[]) {
  if (!vehicleId && !userIds.length) return;
  const busy = await busyFor(orgId, q);
  if (vehicleId && busy.vehicles[vehicleId]) {
    const v = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
    throw new HttpError(409, `Xe ${v?.plate} ${busy.vehicles[vehicleId]}`);
  }
  for (const id of userIds) {
    if (!busy.crew[id]) continue;
    const u = await prisma.user.findUnique({ where: { id } });
    throw new HttpError(409, `${u?.name} ${busy.crew[id]}`);
  }
}

/** Bảng điều xe của một ngày: mọi chuyến, xe, tổ lái, số ghế đã bán, cảnh báo. */
export async function board(orgId: number, date: string) {
  await ensureTrips(orgId, date);
  const trips = await prisma.trip.findMany({ where: { orgId, date: dbDate(date) }, include: tripInclude, orderBy: [{ departAt: "asc" }, { id: "asc" }] });
  const conflicts = trips.length ? await conflictsFor(orgId, trips.map((t) => t.id), trips[0].departAt, trips[trips.length - 1].arriveAt) : new Map();
  return { date, trips: trips.map((t) => tripView(t, conflicts.get(t.id))) };
}

export const availabilityQuery = z.object({ from: dateSchema.default(() => vnDate()), days: z.coerce.number().int().min(1).max(14).default(7) });

/**
 * Chỗ trống của mọi chuyến trong nhiều ngày liền (bảng xem nhanh ở quầy vé).
 * Mỗi chuyến: giờ, tuyến, tổng ghế, đã bán, đang giữ chỗ online, trạng thái.
 */
export async function availability(orgId: number, q: z.infer<typeof availabilityQuery>) {
  const dates = Array.from({ length: q.days }, (_, i) => addDays(q.from, i));
  for (const d of dates) await ensureTrips(orgId, d);
  await releaseExpiredHolds(prisma, { orgId });
  const trips = await prisma.trip.findMany({
    where: { orgId, date: { gte: dbDate(dates[0]), lte: dbDate(dates[dates.length - 1]) } },
    include: { route: true, layout: true, _count: { select: { tickets: { where: { active: true } } } } },
    orderBy: [{ departAt: "asc" }, { id: "asc" }],
  });
  const held = await prisma.ticket.groupBy({ by: ["tripId"], where: { tripId: { in: trips.map((t) => t.id) }, active: true, booking: { status: "HOLD" } }, _count: true });
  const heldBy = new Map(held.map((h) => [h.tripId, h._count]));
  return {
    dates,
    trips: trips.map((t) => ({
      id: t.id, date: dateStr(t.date), departTime: vnTime(t.departAt), route: { id: t.routeId, name: t.route.name }, layout: t.layout.name, price: t.price, status: t.status,
      total: seatsOf(t.layout).length, sold: t._count.tickets, held: heldBy.get(t.id) ?? 0,
    })),
  };
}

export async function tripOf(orgId: number, id: number) {
  return prisma.trip.findFirstOrThrow({ where: { id, orgId }, include: tripInclude });
}

export async function detail(orgId: number, id: number) {
  const t = await tripOf(orgId, id);
  const conflicts = await conflictsFor(orgId, [t.id], t.departAt, t.arriveAt);
  return tripView(t, conflicts.get(t.id));
}

// ---------- tạo, sửa chuyến ----------

export const extraTripInput = z.object({
  routeId: z.number().int(),
  date: dateSchema,
  departTime: timeSchema,
  layoutId: z.number().int(),
  price: z.number().int().min(0).max(10_000_000),
  vehicleId: z.number().int().nullish(),
  note: z.string().trim().max(200).nullish(),
});

/** Chuyến tăng cường (ngoài lịch cố định), ví dụ dịp lễ. */
export async function createExtra(actor: User, input: z.infer<typeof extraTripInput>) {
  const route = await prisma.route.findFirst({ where: { id: input.routeId, orgId: actor.orgId } });
  if (!route) throw new HttpError(400, "Không tìm thấy tuyến");
  if (!(await prisma.seatLayout.count({ where: { id: input.layoutId, orgId: actor.orgId } }))) throw new HttpError(400, "Không tìm thấy sơ đồ ghế");
  if (input.vehicleId && !(await prisma.vehicle.count({ where: { id: input.vehicleId, orgId: actor.orgId } }))) throw new HttpError(400, "Không tìm thấy xe");
  if (daysFromToday(input.date) < 0) throw new HttpError(400, "Không tạo chuyến cho ngày đã qua");
  await assertFree(actor.orgId, { routeId: route.id, date: input.date, departTime: input.departTime }, input.vehicleId ?? null, []);
  const departAt = atVn(input.date, input.departTime);
  const t = await prisma.trip.create({
    data: {
      orgId: actor.orgId, routeId: route.id, date: dbDate(input.date), departAt, arriveAt: new Date(departAt.getTime() + route.durationMinutes * 60_000),
      layoutId: input.layoutId, price: input.price, vehicleId: input.vehicleId ?? null, note: input.note ?? null,
    },
    include: { route: true },
  });
  await audit(actor.orgId, actor.id, "trip.create", `Thêm chuyến tăng cường ${tripLabel(t)}`);
  return { id: t.id };
}

// ---------- tạo chuyến nhiều ngày ----------

const crewItem = z.object({ userId: z.number().int(), role: z.enum(["DRIVER", "ASSISTANT"]) });
/** Chuyến quay đầu: tuyến chiều về và giờ quay đầu (cùng ngày nếu kịp, không thì hôm sau). */
const backLeg = z.object({ routeId: z.number().int(), departTime: timeSchema });

/** Xem trước các ngày trong khoảng: ngày nào tạo được chuyến (và chuyến quay đầu), ngày nào không và vì sao. */
export const planInput = z.object({
  routeId: z.number().int(),
  departTime: timeSchema,
  from: dateSchema,
  to: dateSchema,
  vehicleId: z.number().int().nullish(),
  crew: z.array(z.number().int()).max(10).default([]),
  back: backLeg.nullish(),
  /** ngày đã bỏ tick: không tính khi xét trùng giữa các chuyến sắp tạo */
  skip: z.array(dateSchema).max(MAX_AHEAD_DAYS + 1).default([]),
});

export const bulkInput = z.object({
  routeId: z.number().int(),
  departTime: timeSchema,
  dates: z.array(dateSchema).min(1, "Chọn ít nhất một ngày").max(MAX_AHEAD_DAYS + 1),
  layoutId: z.number().int(),
  price: z.number().int().min(0).max(10_000_000),
  vehicleId: z.number().int().nullish(),
  crew: z.array(crewItem).max(10, "Tối đa 10 người trên một chuyến").default([]),
  note: z.string().trim().max(200).nullish(),
  back: backLeg.extend({ price: z.number().int().min(0).max(10_000_000) }).nullish(),
});

export type DayPlan = { date: string; ok: boolean; reason?: string; back?: { date: string; departTime: string } };
type Leg = { routeId: number; routeName: string; departAt: Date; arriveAt: Date };

/** Giờ quay đầu: lần đầu tiên tới giờ `time` sau khi xe tới bến ít nhất TURNAROUND_MIN phút. */
export function turnaroundAt(arriveAt: Date, time: string) {
  const ready = arriveAt.getTime() + TURNAROUND_MIN * 60_000;
  let d = vnDate(arriveAt);
  while (atVn(d, time).getTime() < ready) d = addDays(d, 1);
  return atVn(d, time);
}

/**
 * Từng ngày có tạo được chuyến không (cả chuyến quay đầu nếu có): không quá khứ, không xa quá MAX_AHEAD_DAYS,
 * chưa có chuyến cùng tuyến cùng giờ, xe và người không trùng chuyến khác (tính cả quay đầu), kể cả các chuyến sắp tạo của ngày trước.
 */
async function planDays(
  orgId: number, routeId: number, departTime: string, dates: string[], vehicleId: number | null, userIds: number[],
  back: { routeId: number; departTime: string } | null | undefined, skip: string[] = [],
): Promise<DayPlan[]> {
  const route = await prisma.route.findFirst({ where: { id: routeId, orgId } });
  if (!route) throw new HttpError(400, "Không tìm thấy tuyến");
  const backRoute = back ? await prisma.route.findFirst({ where: { id: back.routeId, orgId } }) : null;
  if (back && !backRoute) throw new HttpError(400, "Không tìm thấy tuyến chiều về");
  if (backRoute && backRoute.id === route.id) throw new HttpError(400, "Chiều về phải là tuyến khác chiều đi");
  const sorted = [...new Set(dates)].sort();
  if (!sorted.length) return [];
  const now = Date.now();
  // các chuyến của từng ngày: chiều đi, và chiều về nếu có
  const legsOf = (date: string): Leg[] => {
    const departAt = atVn(date, departTime);
    const go = { routeId: route.id, routeName: route.name, departAt, arriveAt: new Date(departAt.getTime() + route.durationMinutes * 60_000) };
    if (!back || !backRoute) return [go];
    const b = turnaroundAt(go.arriveAt, back.departTime);
    return [go, { routeId: backRoute.id, routeName: backRoute.name, departAt: b, arriveAt: new Date(b.getTime() + backRoute.durationMinutes * 60_000) }];
  };
  const inWindow = sorted.filter((d) => daysFromToday(d) >= 0 && daysFromToday(d) <= MAX_AHEAD_DAYS);
  const lastLeg = legsOf(sorted[sorted.length - 1]).at(-1)!;
  // chuyến theo lịch chỉ sinh khi có người xem ngày đó: sinh trước các ngày liên quan để xét trùng giờ chuyến đêm, chuyến quay đầu
  const gen = new Set(inWindow.flatMap((d) => [addDays(d, -1), d, addDays(d, 1), addDays(d, 2)]));
  for (const d of gen) await ensureTrips(orgId, d);
  const first = atVn(sorted[0], departTime);
  const around = await prisma.trip.findMany({
    where: { orgId, status: { notIn: ["CANCELLED", "ARRIVED"] }, departAt: { gte: new Date(first.getTime() - 2 * 86_400_000), lte: new Date(lastLeg.arriveAt.getTime() + 2 * 86_400_000) } },
    include: { route: { select: { name: true } }, crew: { include: { user: { select: { name: true } } } }, vehicle: { select: { plate: true } } },
  });
  const assigned = !!vehicleId || userIds.length > 0;
  const planned: { leg: Leg; date: string }[] = []; // chuyến sắp tạo của các ngày trước (đã tick, tạo được)
  return sorted.map((date): DayPlan => {
    const ahead = daysFromToday(date);
    const legs = legsOf(date);
    const backInfo = legs[1] ? { date: vnDate(legs[1].departAt), departTime: vnTime(legs[1].departAt) } : undefined;
    const fail = (reason: string): DayPlan => ({ date, ok: false, reason, back: backInfo });
    if (ahead < 0 || legs[0].departAt.getTime() < now) return fail("Đã qua");
    if (ahead > MAX_AHEAD_DAYS) return fail(`Quá ${MAX_AHEAD_DAYS} ngày tới`);
    for (const [i, leg] of legs.entries()) {
      const pre = i ? "Chiều về: " : "";
      const t = vnTime(leg.departAt);
      if (around.some((o) => o.routeId === leg.routeId && o.departAt.getTime() === leg.departAt.getTime())) return fail(`${pre}Đã có chuyến ${t}${i ? ` ${fmtDay(vnDate(leg.departAt))}` : ""}`);
      for (const o of around) {
        if (!overlaps(leg, o)) continue;
        if (vehicleId && o.vehicleId === vehicleId) return fail(`${pre}Xe ${o.vehicle?.plate} trùng chuyến ${tripLabel(o)}`);
        const who = o.crew.find((c) => userIds.includes(c.userId));
        if (who) return fail(`${pre}${who.user.name} trùng chuyến ${tripLabel(o)}`);
      }
      // cùng xe, tổ lái với chuyến sắp tạo của ngày trước: chuyến đó chưa về thì chưa chạy được
      const clash = assigned && planned.find((p) => overlaps(leg, p.leg));
      if (clash) return fail(`${pre}Trùng chuyến sắp tạo ${vnTime(clash.leg.departAt)} ${fmtDay(vnDate(clash.leg.departAt))} ${clash.leg.routeName}`);
    }
    if (!skip.includes(date)) for (const leg of legs) planned.push({ leg, date });
    return { date, ok: true, back: backInfo };
  });
}

export async function plan(orgId: number, q: z.infer<typeof planInput>) {
  if (q.to < q.from) throw new HttpError(400, "Ngày kết thúc phải sau ngày bắt đầu");
  const dates: string[] = [];
  for (let d = q.from; d <= q.to; d = addDays(d, 1)) {
    dates.push(d);
    if (dates.length > MAX_AHEAD_DAYS + 1) throw new HttpError(400, `Chọn tối đa ${MAX_AHEAD_DAYS + 1} ngày`);
  }
  return planDays(orgId, q.routeId, q.departTime, dates, q.vehicleId ?? null, q.crew, q.back, q.skip);
}

/**
 * Tạo cùng một chuyến (tuyến, giờ, xe, tổ lái) cho các ngày đã chọn; có chuyến quay đầu thì mỗi ngày thêm chuyến chiều về cùng xe, tổ lái.
 * Có ngày không tạo được thì không tạo ngày nào.
 */
export async function createMany(actor: User, input: z.infer<typeof bulkInput>) {
  const orgId = actor.orgId;
  const route = await prisma.route.findFirst({ where: { id: input.routeId, orgId } });
  if (!route) throw new HttpError(400, "Không tìm thấy tuyến");
  const backRoute = input.back ? await prisma.route.findFirst({ where: { id: input.back.routeId, orgId } }) : null;
  if (!(await prisma.seatLayout.count({ where: { id: input.layoutId, orgId } }))) throw new HttpError(400, "Không tìm thấy sơ đồ ghế");
  if (input.vehicleId) {
    const v = await prisma.vehicle.findFirst({ where: { id: input.vehicleId, orgId } });
    if (!v) throw new HttpError(400, "Không tìm thấy xe");
    if (v.status === "RETIRED") throw new HttpError(400, `Xe ${v.plate} đã ngừng chạy`);
  }
  const ids = [...new Set(input.crew.map((c) => c.userId))];
  if (ids.length !== input.crew.length) throw new HttpError(400, "Một người chỉ nhận một vai trên chuyến");
  if (ids.length && (await prisma.user.count({ where: { id: { in: ids }, orgId, roles: { has: "DRIVER" } } })) !== ids.length) throw new HttpError(400, "Chỉ xếp tài xế, phụ xe của nhà xe");
  if (input.crew.length && !input.crew.some((c) => c.role === "DRIVER")) throw new HttpError(400, "Chọn ít nhất một tài xế lái");
  const days = await planDays(orgId, route.id, input.departTime, input.dates, input.vehicleId ?? null, ids, input.back);
  const bad = days.filter((d) => !d.ok);
  if (bad.length) throw new HttpError(409, `Không tạo được ${bad.length} ngày: ${bad.slice(0, 3).map((d) => `${fmtDay(d.date)} ${d.reason?.toLowerCase()}`).join("; ")}${bad.length > 3 ? "…" : ""}`);
  const span = days.length === 1 ? fmtDay(days[0].date) : `${days.length} ngày từ ${fmtDay(days[0].date)} tới ${fmtDay(days[days.length - 1].date)}`;
  const backText = backRoute && input.back ? `, quay đầu ${input.back.departTime} ${backRoute.name}` : "";
  const make = async (tx: Prisma.TransactionClient, r: { id: number; durationMinutes: number }, departAt: Date, price: number) =>
    tx.trip.create({
      data: {
        orgId, routeId: r.id, date: dbDate(vnDate(departAt)), departAt, arriveAt: new Date(departAt.getTime() + r.durationMinutes * 60_000),
        layoutId: input.layoutId, price, vehicleId: input.vehicleId ?? null, note: input.note ?? null,
        crew: input.crew.length ? { create: input.crew.map((c) => ({ userId: c.userId, role: c.role })) } : undefined,
      },
    });
  await prisma.$transaction(async (tx) => {
    for (const d of days) {
      await make(tx, route, atVn(d.date, input.departTime), input.price);
      if (input.back && backRoute && d.back) await make(tx, backRoute, atVn(d.back.date, d.back.departTime), input.back.price);
    }
    await audit(orgId, actor.id, "trip.create", `Thêm chuyến tăng cường ${input.departTime} ${route.name}${backText}: ${span}`, tx);
  });
  if (ids.length) {
    await notify(orgId, { users: ids, except: actor.id }, {
      kind: "crewAdded", title: "Bạn được xếp chạy chuyến tăng cường", body: `${input.departTime} ${route.name}${backText}: ${span}`, link: "/driver",
    });
  }
  return { created: days.length * (backRoute ? 2 : 1) };
}

export const tripPatch = z.object({
  vehicleId: z.number().int().nullish(),
  crew: z.array(z.object({ userId: z.number().int(), role: z.enum(["DRIVER", "ASSISTANT"]) })).max(10, "Tối đa 10 người trên một chuyến").optional(),
  price: z.number().int().min(0).max(10_000_000).optional(),
  departTime: timeSchema.optional(),
  note: z.string().trim().max(200).nullish(),
});

/**
 * Đổi xe: xe khác sơ đồ ghế thì chuyến chuyển sang sơ đồ của xe mới, nhưng chỉ khi mọi ghế đã bán đều có trên xe mới.
 * Đổi giá chỉ áp dụng cho vé bán sau. Chuyến đã tới nơi hoặc đã hủy chỉ sửa ghi chú.
 */
export async function update(actor: User, id: number, input: z.infer<typeof tripPatch>) {
  const t = await tripOf(actor.orgId, id);
  const locked = t.status === "ARRIVED" || t.status === "CANCELLED";
  if (locked && (input.vehicleId !== undefined || input.crew || input.price !== undefined || input.departTime)) throw new HttpError(400, "Chuyến đã tới nơi hoặc đã hủy, chỉ sửa được ghi chú");
  if (input.departTime && t.status !== "SCHEDULED") throw new HttpError(400, "Chuyến đã bắt đầu đón khách, không đổi giờ được");
  const data: Prisma.TripUncheckedUpdateInput = { note: input.note, price: input.price };
  const changes: string[] = [];
  if (input.vehicleId !== undefined && input.vehicleId !== t.vehicleId) {
    if (input.vehicleId === null) {
      data.vehicleId = null;
      changes.push("bỏ xe");
    } else {
      const v = await prisma.vehicle.findFirst({ where: { id: input.vehicleId, orgId: actor.orgId }, include: { layout: true } });
      if (!v) throw new HttpError(400, "Không tìm thấy xe");
      if (v.status === "RETIRED") throw new HttpError(400, `Xe ${v.plate} đã ngừng chạy`);
      if (v.layoutId !== t.layoutId) {
        const codes = new Set(seatsOf(v.layout).map((s) => s.code));
        const missing = t.tickets.map((k) => k.seatCode).filter((c) => !codes.has(c));
        if (missing.length) throw new HttpError(400, `Xe ${v.plate} (${v.layout.name}) không có ghế ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""} đã bán. Đổi ghế cho khách trước.`);
        data.layoutId = v.layoutId;
      }
      data.vehicleId = v.id;
      changes.push(`xe ${v.plate}`);
    }
  }
  if (input.departTime) {
    const departAt = atVn(dateStr(t.date), input.departTime);
    data.departAt = departAt;
    data.arriveAt = new Date(departAt.getTime() + (t.arriveAt.getTime() - t.departAt.getTime()));
    changes.push(`giờ ${input.departTime}`);
  }
  // xe, người mới thêm (đổi giờ thì xét lại cả chuyến) không được trùng chuyến khác
  const timeChanged = !!input.departTime && input.departTime !== vnTime(t.departAt);
  const newVehicle = data.vehicleId !== undefined ? (data.vehicleId as number | null) : timeChanged ? t.vehicleId : null;
  const had = new Set(t.crew.map((c) => c.userId));
  const newCrew = input.crew ? input.crew.map((c) => c.userId).filter((u) => timeChanged || !had.has(u)) : timeChanged ? [...had] : [];
  await assertFree(actor.orgId, { routeId: t.routeId, date: dateStr(t.date), departTime: input.departTime ?? vnTime(t.departAt), exclude: t.id }, newVehicle, newCrew);
  if (input.crew && !input.crew.some((c) => c.role === "DRIVER") && input.crew.length) throw new HttpError(400, "Chọn ít nhất một tài xế lái");
  if (input.price !== undefined && input.price !== t.price) changes.push(`giá ${input.price.toLocaleString("vi-VN")}đ`);
  await prisma.$transaction(async (tx) => {
    if (input.crew) {
      const ids = [...new Set(input.crew.map((c) => c.userId))];
      if (ids.length !== input.crew.length) throw new HttpError(400, "Một người chỉ nhận một vai trên chuyến");
      const users = await tx.user.findMany({ where: { id: { in: ids }, orgId: actor.orgId, roles: { has: "DRIVER" } } });
      if (users.length !== ids.length) throw new HttpError(400, "Chỉ xếp tài xế, phụ xe của nhà xe");
      await tx.tripCrew.deleteMany({ where: { tripId: id } });
      await tx.tripCrew.createMany({ data: input.crew.map((c) => ({ tripId: id, userId: c.userId, role: c.role })) });
      changes.push(`tổ lái ${users.map((u) => u.name).join(", ") || "trống"}`);
    }
    await tx.trip.update({ where: { id }, data });
    if (changes.length) await audit(actor.orgId, actor.id, "trip.update", `Chuyến ${tripLabel(t)}: ${changes.join(", ")}`, tx);
  });
  if (upcoming(t)) await notifyCrewChange(actor, t, input, data);
  return detail(actor.orgId, id);
}

/** Báo tổ lái: người mới được xếp, người bị bỏ ra, người còn lại khi đổi giờ hoặc đổi xe. */
async function notifyCrewChange(actor: User, t: TripFull, input: z.infer<typeof tripPatch>, data: Prisma.TripUncheckedUpdateInput) {
  const departAt = (data.departAt as Date | undefined) ?? t.departAt;
  const label = tripLabel({ departAt, route: t.route });
  const link = `/driver/trips/${t.id}`;
  const before = new Map(t.crew.map((c) => [c.userId, c.role]));
  const after = input.crew ? new Map(input.crew.map((c) => [c.userId, c.role])) : before;
  const plate = data.vehicleId !== undefined ? (data.vehicleId ? (await prisma.vehicle.findUnique({ where: { id: data.vehicleId as number } }))?.plate : null) : t.vehicle?.plate;
  const role = (r: string) => (r === "DRIVER" ? "tài xế" : "phụ xe");
  const to = (users: number[]) => ({ users, except: actor.id });
  const added = [...after.keys()].filter((u) => !before.has(u));
  const removed = [...before.keys()].filter((u) => !after.has(u));
  for (const u of added) {
    await notify(t.orgId, to([u]), { kind: "crewAdded", title: "Bạn được xếp chạy chuyến mới", body: `${label}, ${plate ? `xe ${plate}` : "chưa xếp xe"}, vai ${role(after.get(u)!)}.`, link });
  }
  if (removed.length) await notify(t.orgId, to(removed), { kind: "crewRemoved", title: "Bạn không còn chạy chuyến này", body: `${tripLabel(t)}. Văn phòng đã xếp người khác.`, link: "/driver" });
  const what: string[] = [];
  if (data.departAt) what.push(`giờ chạy ${vnTime(departAt)} (trước ${vnTime(t.departAt)})`);
  if (data.vehicleId !== undefined) what.push(plate ? `đổi sang xe ${plate}` : "chưa có xe");
  const kept = [...after.keys()].filter((u) => before.has(u));
  // đổi lái ↔ phụ: báo riêng người đó, kèm giờ / xe nếu cũng đổi
  const swapped = kept.filter((u) => before.get(u) !== after.get(u));
  for (const u of swapped) {
    await notify(t.orgId, to([u]), { kind: "tripChanged", title: "Chuyến của bạn có thay đổi", body: `${label}: ${[`bạn chuyển sang vai ${role(after.get(u)!)}`, ...what].join(", ")}.`, link });
  }
  const rest = kept.filter((u) => !swapped.includes(u));
  if (what.length && rest.length) await notify(t.orgId, to(rest), { kind: "tripChanged", title: "Chuyến của bạn có thay đổi", body: `${label}: ${what.join(", ")}.`, link });
}

const NEXT: Record<TripStatus, TripStatus[]> = {
  SCHEDULED: ["BOARDING", "DEPARTED", "CANCELLED"],
  BOARDING: ["SCHEDULED", "DEPARTED", "CANCELLED"],
  DEPARTED: ["BOARDING", "ARRIVED"],
  ARRIVED: ["DEPARTED"],
  CANCELLED: ["SCHEDULED"],
};
export const STATUS_LABEL: Record<TripStatus, string> = { SCHEDULED: "Chờ chạy", BOARDING: "Đang đón khách", DEPARTED: "Đã xuất bến", ARRIVED: "Đã tới nơi", CANCELLED: "Đã hủy" };
export const statusInput = z.object({ status: z.enum(["SCHEDULED", "BOARDING", "DEPARTED", "ARRIVED", "CANCELLED"]) });

/** Bắt đầu đón khách sớm nhất chừng này phút trước giờ chạy (chặn bấm nhầm chuyến ngày khác). */
export const START_EARLY_MIN = 180;

/**
 * Chuyến chỉ bắt đầu được khi gần tới giờ chạy, và xe, tài xế, phụ xe không còn đang ở chuyến khác chưa báo tới bến
 * (xe chưa về thì chưa quay đầu được). Giữ cho Tổng quan biết chắc xe nào đang chạy, xe nào đang ở bến nào.
 */
async function checkCanStart(orgId: number, t: TripFull) {
  const early = t.departAt.getTime() - Date.now();
  if (early > START_EARLY_MIN * 60_000) {
    throw new HttpError(400, `Chưa tới giờ: chuyến ${tripLabel(t)} chỉ bắt đầu được từ ${START_EARLY_MIN / 60} tiếng trước giờ chạy`);
  }
  const crewIds = t.crew.map((c) => c.userId);
  const busy = await prisma.trip.findMany({
    where: { orgId, id: { not: t.id }, status: { in: ["BOARDING", "DEPARTED"] }, OR: [{ vehicleId: t.vehicleId }, { crew: { some: { userId: { in: crewIds } } } }] },
    include: { route: true, vehicle: true, crew: { include: { user: true } } },
  });
  for (const o of busy) {
    const doing = o.status === "DEPARTED" ? "chưa báo tới bến" : "đang đón khách";
    if (o.vehicleId === t.vehicleId) throw new HttpError(400, `Xe ${o.vehicle?.plate} còn ở chuyến ${tripLabel(o)}, ${doing}. Báo xong chuyến đó trước.`);
    const who = o.crew.find((c) => crewIds.includes(c.userId));
    throw new HttpError(400, `${who?.user.name ?? "Tài xế"} còn ở chuyến ${tripLabel(o)}, ${doing}. Báo xong chuyến đó trước.`);
  }
}

/**
 * Đổi trạng thái chuyến. Đón khách / xuất bến cần có xe và tài xế. Hủy chuyến khi còn vé thì phải chuyển khách sang chuyến khác trước.
 * Xuất bến thì giữ chỗ online chưa xác nhận bị hủy (khách không tới).
 */
export async function setStatus(actor: User, id: number, status: TripStatus) {
  const t = await tripOf(actor.orgId, id);
  if (t.status === status) return detail(actor.orgId, id);
  if (!NEXT[t.status].includes(status)) throw new HttpError(400, `Chuyến đang "${STATUS_LABEL[t.status]}", không chuyển sang "${STATUS_LABEL[status]}" được`);
  if ((status === "BOARDING" || status === "DEPARTED") && (!t.vehicleId || !t.crew.some((c) => c.role === "DRIVER"))) throw new HttpError(400, "Xếp xe và tài xế trước khi cho xe chạy");
  if ((status === "BOARDING" || status === "DEPARTED") && t.status === "SCHEDULED") await checkCanStart(actor.orgId, t);
  if (status === "CANCELLED") {
    const live = await prisma.booking.count({ where: { tripId: id, status: { in: ["BOOKED", "PAID"] } } });
    if (live) throw new HttpError(400, `Chuyến còn ${live} lượt đặt vé. Chuyển khách sang chuyến khác hoặc hủy vé trước.`);
    const goods = await prisma.parcel.count({ where: { tripId: id, status: { in: ["WAITING", "LOADED"] } } });
    if (goods) throw new HttpError(400, `Chuyến còn ${goods} đơn hàng gửi. Chuyển hàng sang chuyến khác hoặc hủy đơn trước.`);
  }
  if (status === "SCHEDULED" && t.status === "CANCELLED" && t.departAt < new Date()) throw new HttpError(400, "Chuyến đã qua giờ chạy, không mở lại được");
  await prisma.$transaction(async (tx) => {
    if (status === "DEPARTED" || status === "CANCELLED") {
      const holds = await tx.booking.findMany({ where: { tripId: id, status: "HOLD" }, select: { id: true } });
      await tx.ticket.updateMany({ where: { bookingId: { in: holds.map((h) => h.id) } }, data: { active: false } });
      await tx.booking.updateMany({ where: { id: { in: holds.map((h) => h.id) } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    }
    await tx.trip.update({
      where: { id },
      data: {
        status,
        departedAt: status === "DEPARTED" ? new Date() : status === "BOARDING" || status === "SCHEDULED" ? null : undefined,
        arrivedAt: status === "ARRIVED" ? new Date() : status === "DEPARTED" ? null : undefined,
      },
    });
    await audit(actor.orgId, actor.id, "trip.status", `Chuyến ${tripLabel(t)}: ${STATUS_LABEL[status]}`, tx);
  });
  if (status === "CANCELLED" && t.crew.length && upcoming(t)) {
    await notify(t.orgId, { users: t.crew.map((c) => c.userId), except: actor.id }, { kind: "tripCancelled", title: "Chuyến của bạn đã hủy", body: `${tripLabel(t)}. Không cần chạy chuyến này.`, link: "/driver" });
  }
  if (status === "DEPARTED") {
    const left = await prisma.parcel.count({ where: { tripId: id, status: "WAITING" } });
    if (left) {
      await notify(t.orgId, { perms: ["tickets"], except: actor.id }, {
        kind: "parcelsLeft", title: `Xe đã chạy, còn ${left} đơn hàng chưa lên xe`, body: `Chuyến ${tripLabel(t)}. Chuyển hàng sang chuyến sau và báo người gửi.`,
        link: `/parcels?date=${vnDate(t.departAt)}`,
      });
    }
  }
  return detail(actor.orgId, id);
}

/** Các chuyến còn bán được của một tuyến quanh một ngày (để chuyển khách). */
export async function alternatives(orgId: number, tripId: number) {
  const t = await prisma.trip.findFirstOrThrow({ where: { id: tripId, orgId } });
  const d = dateStr(t.date);
  for (const x of [d, addDays(d, 1)]) await ensureTrips(orgId, x);
  const list = await prisma.trip.findMany({
    where: { orgId, id: { not: tripId }, status: { in: ["SCHEDULED", "BOARDING"] }, date: { gte: dbDate(addDays(d, -1)), lte: dbDate(addDays(d, 1)) } },
    include: tripInclude, orderBy: { departAt: "asc" },
  });
  return list.map((x) => tripView(x));
}
