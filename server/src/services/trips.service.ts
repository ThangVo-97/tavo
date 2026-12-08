import { Prisma, type TripStatus, type User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { findConflicts, type Slot } from "../lib/conflicts.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, atVn, dateSchema, dateStr, daysFromToday, dbDate, isoWeekday, timeSchema, vnDate, vnTime } from "../lib/time.js";
import { docWarnings, seatsOf } from "./fleet.service.js";

/** Chuyến theo lịch được tạo sẵn tới chừng này ngày sau hôm nay (để bán vé trước). */
export const MAX_AHEAD_DAYS = 60;

const fmtDay = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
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

const tripInclude = {
  route: { include: { stops: { orderBy: { position: "asc" } } } },
  layout: true,
  vehicle: { include: { layout: { select: { id: true, name: true } } } },
  crew: { include: { user: true } },
  tickets: { where: { active: true }, select: { seatCode: true, boardedAt: true, booking: { select: { status: true, holdUntil: true } } } },
  bookings: { where: { status: { not: "CANCELLED" } }, select: { paidAmount: true, refunded: true, total: true, status: true } },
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
      if (c.user.licenseExpiry && c.role === "DRIVER" && dateStr(c.user.licenseExpiry) < date) warnings.push(`GPLX của ${c.user.name} hết hạn`);
      if (!c.user.active) warnings.push(`${c.user.name} đã nghỉ làm`);
    }
    warnings.push(...conflicts);
  }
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
    revenue: t.bookings.reduce((s, b) => s + b.paidAmount - b.refunded, 0),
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

export const tripPatch = z.object({
  vehicleId: z.number().int().nullish(),
  crew: z.array(z.object({ userId: z.number().int(), role: z.enum(["DRIVER", "ASSISTANT"]) })).max(4).optional(),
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
  if (input.price !== undefined && input.price !== t.price) changes.push(`giá ${input.price.toLocaleString("vi-VN")}đ`);
  await prisma.$transaction(async (tx) => {
    if (input.crew) {
      const ids = [...new Set(input.crew.map((c) => c.userId))];
      if (ids.length !== input.crew.length) throw new HttpError(400, "Một người chỉ nhận một vai trên chuyến");
      const users = await tx.user.findMany({ where: { id: { in: ids }, orgId: actor.orgId, roles: { hasSome: ["DRIVER", "ASSISTANT"] } } });
      if (users.length !== ids.length) throw new HttpError(400, "Chỉ xếp tài xế hoặc phụ xe của nhà xe");
      for (const c of input.crew) if (c.role === "DRIVER" && !users.find((u) => u.id === c.userId)!.roles.includes("DRIVER")) throw new HttpError(400, "Phụ xe không lái được, chọn người có vai trò Tài xế");
      await tx.tripCrew.deleteMany({ where: { tripId: id } });
      await tx.tripCrew.createMany({ data: input.crew.map((c) => ({ tripId: id, userId: c.userId, role: c.role })) });
      changes.push(`tổ lái ${users.map((u) => u.name).join(", ") || "trống"}`);
    }
    await tx.trip.update({ where: { id }, data });
    if (changes.length) await audit(actor.orgId, actor.id, "trip.update", `Chuyến ${tripLabel(t)}: ${changes.join(", ")}`, tx);
  });
  return detail(actor.orgId, id);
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

/**
 * Đổi trạng thái chuyến. Đón khách / xuất bến cần có xe và tài xế. Hủy chuyến khi còn vé thì phải chuyển khách sang chuyến khác trước.
 * Xuất bến thì giữ chỗ online chưa xác nhận bị hủy (khách không tới).
 */
export async function setStatus(actor: User, id: number, status: TripStatus) {
  const t = await tripOf(actor.orgId, id);
  if (t.status === status) return detail(actor.orgId, id);
  if (!NEXT[t.status].includes(status)) throw new HttpError(400, `Chuyến đang "${STATUS_LABEL[t.status]}", không chuyển sang "${STATUS_LABEL[status]}" được`);
  if ((status === "BOARDING" || status === "DEPARTED") && (!t.vehicleId || !t.crew.some((c) => c.role === "DRIVER"))) throw new HttpError(400, "Xếp xe và tài xế trước khi cho xe chạy");
  if (status === "CANCELLED") {
    const live = await prisma.booking.count({ where: { tripId: id, status: { in: ["BOOKED", "PAID"] } } });
    if (live) throw new HttpError(400, `Chuyến còn ${live} lượt đặt vé. Chuyển khách sang chuyến khác hoặc hủy vé trước.`);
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
