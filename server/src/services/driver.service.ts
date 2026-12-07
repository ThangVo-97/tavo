import type { TripStatus, User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, dbDate, vnDate, vnTime } from "../lib/time.js";
import * as bookings from "./bookings.service.js";
import * as trips from "./trips.service.js";

/** Chuyến của tài xế / phụ xe: từ hôm qua tới 7 ngày tới, trừ chuyến đã hủy. */
export async function myTrips(u: User) {
  const today = vnDate();
  const list = await prisma.trip.findMany({
    where: { orgId: u.orgId, crew: { some: { userId: u.id } }, status: { not: "CANCELLED" }, date: { gte: dbDate(addDays(today, -1)), lte: dbDate(addDays(today, 7)) } },
    include: { route: true, vehicle: true, crew: { include: { user: true } }, tickets: { where: { active: true }, select: { boardedAt: true, booking: { select: { status: true } } } } },
    orderBy: { departAt: "asc" },
  });
  return list.map((t) => ({
    id: t.id, date: vnDate(t.departAt), departTime: vnTime(t.departAt), arriveTime: vnTime(t.arriveAt), route: t.route.name, status: t.status,
    plate: t.vehicle?.plate ?? null, myRole: t.crew.find((c) => c.userId === u.id)!.role,
    crew: t.crew.filter((c) => c.userId !== u.id).map((c) => ({ name: c.user.name, phone: c.user.phone, role: c.role })),
    passengers: t.tickets.filter((k) => k.booking.status !== "HOLD").length, boarded: t.tickets.filter((k) => k.boardedAt).length,
  }));
}

async function myTrip(u: User, tripId: number) {
  const t = await prisma.trip.findFirst({ where: { id: tripId, orgId: u.orgId, crew: { some: { userId: u.id } } }, include: { route: { include: { stops: { orderBy: { position: "asc" } } } }, vehicle: true } });
  if (!t) throw new HttpError(404, "Bạn không chạy chuyến này");
  return t;
}

/** Danh sách khách của chuyến, xếp theo điểm đón (điểm đón trước lên trước) rồi theo ghế. */
export async function manifest(u: User, tripId: number) {
  const t = await myTrip(u, tripId);
  const list = await prisma.booking.findMany({
    where: { tripId, status: { in: ["BOOKED", "PAID", "HOLD"] } },
    include: { tickets: { where: { active: true }, orderBy: { seatCode: "asc" } }, pickup: true, dropoff: true },
  });
  const now = new Date();
  const live = list.filter((b) => !(b.status === "HOLD" && b.holdUntil && b.holdUntil < now));
  const passengers = live.flatMap((b) => b.tickets.map((k) => ({
    ticketId: k.id, bookingId: b.id, code: b.code, seat: k.seatCode, name: b.name, phone: b.phone, note: b.note,
    pickup: b.pickup?.name ?? null, pickupPos: b.pickup?.position ?? 0, pickupTime: b.pickup ? vnTime(new Date(t.departAt.getTime() + b.pickup.offsetMinutes * 60_000)) : vnTime(t.departAt),
    dropoff: b.dropoff?.name ?? null, status: b.status, toCollect: b.status === "PAID" ? 0 : k.price, boarded: !!k.boardedAt,
  }))).sort((a, b) => a.pickupPos - b.pickupPos || a.seat.localeCompare(b.seat));
  const expenses = await prisma.expense.findMany({ where: { tripId }, orderBy: { createdAt: "asc" }, include: { createdBy: { select: { name: true } } } });
  return {
    trip: { id: t.id, route: t.route.name, date: vnDate(t.departAt), departTime: vnTime(t.departAt), status: t.status, plate: t.vehicle?.plate ?? null },
    passengers,
    expenses: expenses.map((e) => ({ id: e.id, category: e.category, amount: e.amount, note: e.note, by: e.createdBy?.name ?? null })),
  };
}

export const boardInput = z.object({ boarded: z.boolean() });

export async function board(u: User, tripId: number, ticketId: number, boarded: boolean) {
  await myTrip(u, tripId);
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, tripId, active: true } });
  if (!t) throw new HttpError(404, "Không tìm thấy vé trên chuyến này");
  return bookings.setBoarded(u.orgId, ticketId, boarded);
}

/** Tài xế thu tiền mặt khách chưa trả trên xe. */
export async function collect(u: User, tripId: number, bookingId: number) {
  await myTrip(u, tripId);
  if (!(await prisma.booking.count({ where: { id: bookingId, tripId } }))) throw new HttpError(404, "Không tìm thấy vé trên chuyến này");
  await bookings.pay(u, bookingId, "CASH");
  return { ok: true };
}

export const crewStatusInput = z.object({ status: z.enum(["BOARDING", "DEPARTED", "ARRIVED"]) });

export async function setStatus(u: User, tripId: number, status: TripStatus) {
  await myTrip(u, tripId);
  await trips.setStatus(u, tripId, status);
  return { ok: true };
}

export const crewExpenseInput = z.object({
  category: z.enum(["FUEL", "TOLL", "PARKING", "REPAIR", "OTHER"]),
  amount: z.number().int().min(1000, "Số tiền ít nhất 1.000đ").max(100_000_000),
  note: z.string().trim().max(200).nullish(),
});

/** Tài xế ghi chi phí dọc đường (dầu, cầu đường, bến bãi…), tính vào chuyến và xe. */
export async function addExpense(u: User, tripId: number, input: z.infer<typeof crewExpenseInput>) {
  const t = await myTrip(u, tripId);
  const e = await prisma.expense.create({ data: { orgId: u.orgId, date: t.date, category: input.category, amount: input.amount, note: input.note ?? null, tripId, vehicleId: t.vehicleId, createdById: u.id } });
  await audit(u.orgId, u.id, "expense.create", `${u.name} ghi chi ${input.amount.toLocaleString("vi-VN")}đ chuyến ${trips.tripLabel(t)}`);
  return { id: e.id };
}

export async function removeExpense(u: User, tripId: number, id: number) {
  await myTrip(u, tripId);
  const e = await prisma.expense.findFirst({ where: { id, tripId, createdById: u.id } });
  if (!e) throw new HttpError(404, "Chỉ xóa được khoản mình ghi");
  await prisma.expense.delete({ where: { id } });
  return { ok: true };
}
