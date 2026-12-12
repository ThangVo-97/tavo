import { Prisma, type TripStatus, type User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, dbDate, vnDate, vnTime } from "../lib/time.js";
import { normalizePhone } from "../lib/util.js";
import { seatsOf } from "./fleet.service.js";
import * as bookings from "./bookings.service.js";
import * as parcels from "./parcels.service.js";
import * as trips from "./trips.service.js";
import { notify } from "./notify.service.js";

/** Chuyến của tài xế / phụ xe: từ hôm qua tới 7 ngày tới, trừ chuyến đã hủy. */
export async function myTrips(u: User) {
  const today = vnDate();
  const list = await prisma.trip.findMany({
    where: { orgId: u.orgId, crew: { some: { userId: u.id } }, status: { not: "CANCELLED" }, date: { gte: dbDate(addDays(today, -1)), lte: dbDate(addDays(today, 7)) } },
    include: { route: true, vehicle: true, crew: { include: { user: true } }, tickets: { where: { active: true }, select: { boardedAt: true, booking: { select: { status: true } } } }, parcels: { where: { status: { not: "CANCELLED" } }, select: { pieces: true } } },
    orderBy: { departAt: "asc" },
  });
  return list.map((t) => ({
    id: t.id, date: vnDate(t.departAt), departTime: vnTime(t.departAt), arriveTime: vnTime(t.arriveAt), route: t.route.name, status: t.status,
    plate: t.vehicle?.plate ?? null, myRole: t.crew.find((c) => c.userId === u.id)!.role,
    crew: t.crew.filter((c) => c.userId !== u.id).map((c) => ({ name: c.user.name, phone: c.user.phone, role: c.role })),
    passengers: t.tickets.filter((k) => k.booking.status !== "HOLD").length, boarded: t.tickets.filter((k) => k.boardedAt).length,
    parcels: t.parcels.length,
  }));
}

async function myTrip(u: User, tripId: number) {
  const t = await prisma.trip.findFirst({
    where: { id: tripId, orgId: u.orgId, crew: { some: { userId: u.id } } },
    include: { route: { include: { stops: { orderBy: { position: "asc" } } } }, vehicle: true, layout: true, org: { select: { phone: true } } },
  });
  if (!t) throw new HttpError(404, "Bạn không chạy chuyến này");
  return t;
}

/** Danh sách khách của chuyến, xếp theo điểm đón (điểm đón trước lên trước) rồi theo ghế. */
export async function manifest(u: User, tripId: number) {
  const t = await myTrip(u, tripId);
  const list = await prisma.booking.findMany({
    where: { tripId, status: { in: ["BOOKED", "PAID", "HOLD"] } },
    include: { tickets: { where: { active: true }, orderBy: { seatCode: "asc" } }, pickup: true, dropoff: true, collectedBy: { select: { name: true } } },
  });
  const now = new Date();
  const live = list.filter((b) => !(b.status === "HOLD" && b.holdUntil && b.holdUntil < now));
  const passengers = live.flatMap((b) => b.tickets.map((k) => ({
    ticketId: k.id, bookingId: b.id, code: b.code, seat: k.seatCode, name: b.name, phone: b.phone, note: b.note,
    pickup: b.pickup?.name ?? null, pickupPos: b.pickup?.position ?? 0, pickupTime: b.pickup ? vnTime(new Date(t.departAt.getTime() + b.pickup.offsetMinutes * 60_000)) : vnTime(t.departAt),
    dropoff: b.dropoff?.name ?? null, status: b.status, channel: b.channel, toCollect: b.status === "PAID" ? 0 : k.price, boarded: !!k.boardedAt, noShow: !!k.noShowAt,
    // tài xế cần biết khách đã trả chưa, trả cách nào, ai thu; vé nhiều ghế thì thu chung một lần
    price: k.price, payMethod: b.payMethod, collectedBy: b.collectedBy?.name ?? null, sameBooking: b.tickets.filter((x) => x.id !== k.id).map((x) => x.seatCode),
  }))).sort((a, b) => a.pickupPos - b.pickupPos || a.seat.localeCompare(b.seat));
  const expenses = await prisma.expense.findMany({ where: { tripId }, orderBy: { createdAt: "asc" }, include: { createdBy: { select: { name: true } } } });
  const incidents = await prisma.tripIncident.findMany({ where: { tripId }, orderBy: { createdAt: "asc" }, include: { reportedBy: { select: { name: true } } } });
  const taken = new Set(live.flatMap((b) => b.tickets.map((k) => k.seatCode)));
  const goods = await parcels.ofTrip(u.orgId, tripId);
  return {
    trip: {
      id: t.id, route: t.route.name, date: vnDate(t.departAt), departTime: vnTime(t.departAt), status: t.status, plate: t.vehicle?.plate ?? null, price: t.price,
      stops: t.route.stops.map((s) => ({ id: s.id, name: s.name, time: vnTime(new Date(t.departAt.getTime() + s.offsetMinutes * 60_000)) })),
      officePhone: t.org.phone,
    },
    seats: seatsOf(t.layout).map((s) => ({ code: s.code, free: !taken.has(s.code) })),
    passengers,
    expenses: expenses.map((e) => ({ id: e.id, category: e.category, amount: e.amount, note: e.note, by: e.createdBy?.name ?? null })),
    incidents: incidents.map((i) => ({ id: i.id, kind: i.kind, note: i.note, by: i.reportedBy.name, at: vnTime(i.createdAt), resolved: !!i.resolvedAt })),
    parcels: goods.map(({ trip: _t, ...p }) => p),
  };
}

export const boardInput = z.object({ boarded: z.boolean() });
export const boardAllInput = z.object({ ticketIds: z.array(z.number().int()).min(1).max(100) });

/** Cả nhóm khách (một điểm đón) lên xe một lần. Bỏ qua vé giữ chỗ chưa xác nhận và vé không thuộc chuyến. */
export async function boardAll(u: User, tripId: number, ticketIds: number[]) {
  await myTrip(u, tripId);
  const { count } = await prisma.ticket.updateMany({
    where: { id: { in: ticketIds }, tripId, active: true, boardedAt: null, booking: { status: { in: ["BOOKED", "PAID"] } } },
    data: { boardedAt: new Date(), noShowAt: null },
  });
  return { boarded: count };
}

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

// ---------- hỗ trợ trên xe ----------

export const walkUpInput = z.object({
  seats: z.array(z.string().trim().min(1)).min(1, "Chọn ít nhất một ghế").max(10),
  pickupStopId: z.number().int().nullish(),
  dropoffStopId: z.number().int().nullish(),
  /** khách vẫy dọc đường thường không để lại tên, số điện thoại */
  name: z.string().trim().max(80).nullish(),
  salutation: z.enum(["ANH", "CHI"]).nullish(),
  phone: z.string().trim().max(20).nullish(),
  price: z.number().int().min(0).max(10_000_000).optional(),
});

/** Bán vé cho khách vẫy dọc đường: thu tiền mặt ngay, khách đã ở trên xe. */
export async function walkUp(u: User, tripId: number, input: z.infer<typeof walkUpInput>) {
  await myTrip(u, tripId);
  let phone = "";
  if (input.phone) {
    const p = normalizePhone(input.phone);
    if (!p) throw new HttpError(400, "Số điện thoại không đúng");
    phone = p;
  }
  const b = await bookings.place({
    orgId: u.orgId, tripId, seats: input.seats, name: input.name && input.name.length >= 2 ? input.name : "Khách dọc đường", salutation: input.salutation ?? null, phone,
    pickupStopId: input.pickupStopId, dropoffStopId: input.dropoffStopId, price: input.price, channel: "ONBOARD", pay: "CASH", actor: u,
  });
  return { id: b.id, code: b.code, total: b.total };
}

export const noShowInput = z.object({ noShow: z.boolean() });

/** Khách không có mặt ở điểm đón: báo về văn phòng (cảnh báo của chuyến) để gọi khách hoặc nhả ghế. */
export async function setNoShow(u: User, tripId: number, ticketId: number, noShow: boolean) {
  const trip = await myTrip(u, tripId);
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, tripId, active: true }, include: { booking: true } });
  if (!t) throw new HttpError(404, "Không tìm thấy vé trên chuyến này");
  await prisma.ticket.update({ where: { id: ticketId }, data: { noShowAt: noShow ? new Date() : null, ...(noShow ? { boardedAt: null } : {}) } });
  if (noShow) await audit(u.orgId, u.id, "ticket.noshow", `${u.name} báo khách ${t.booking.name} (ghế ${t.seatCode}) không có mặt, chuyến ${trips.tripLabel(trip)}`);
  return { ok: true };
}

export const seatInput = z.object({ seat: z.string().trim().min(1) });

/** Đổi ghế trên xe khi khách ngồi chỗ khác thực tế. */
export async function changeSeat(u: User, tripId: number, ticketId: number, seat: string) {
  const trip = await myTrip(u, tripId);
  if (trip.status === "ARRIVED" || trip.status === "CANCELLED") throw new HttpError(400, "Chuyến đã kết thúc");
  if (!seatsOf(trip.layout).some((s) => s.code === seat)) throw new HttpError(400, `Xe không có ghế ${seat}`);
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, tripId, active: true }, include: { booking: true } });
  if (!t) throw new HttpError(404, "Không tìm thấy vé trên chuyến này");
  if (t.seatCode === seat) return { ok: true };
  await prisma.$transaction(async (tx) => {
    await trips.releaseExpiredHolds(tx, { tripId });
    if (await tx.ticket.count({ where: { tripId, active: true, seatCode: seat } })) throw new HttpError(409, `Ghế ${seat} đã có người`);
    await tx.ticket.update({ where: { id: ticketId }, data: { seatCode: seat } });
    await audit(u.orgId, u.id, "ticket.seat", `${u.name} đổi ghế ${t.seatCode} → ${seat} cho ${t.booking.name}, chuyến ${trips.tripLabel(trip)}`, tx);
  }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `Ghế ${seat} vừa có người`);
    throw e;
  });
  return { ok: true };
}

export const incidentInput = z.object({
  kind: z.enum(["BREAKDOWN", "TRAFFIC", "ACCIDENT", "OTHER"]),
  note: z.string().trim().max(200).nullish(),
});

/** Báo sự cố trên đường: hiện thành cảnh báo của chuyến cho văn phòng tới khi tài xế báo đã xong. */
export async function reportIncident(u: User, tripId: number, input: z.infer<typeof incidentInput>) {
  const trip = await myTrip(u, tripId);
  if (input.kind === "OTHER" && !input.note) throw new HttpError(400, "Ghi rõ sự cố");
  const i = await prisma.tripIncident.create({ data: { orgId: u.orgId, tripId, kind: input.kind, note: input.note ?? null, reportedById: u.id } });
  await audit(u.orgId, u.id, "trip.incident", `${u.name} báo sự cố chuyến ${trips.tripLabel(trip)}: ${trips.INCIDENT_LABEL[input.kind]}${input.note ? `, ${input.note}` : ""}`);
  await notify(u.orgId, { perms: ["dispatch"], except: u.id }, {
    kind: "incident", title: `Sự cố: ${trips.INCIDENT_LABEL[input.kind]}`,
    body: `${u.name} báo, chuyến ${trips.tripLabel(trip)}${input.note ? `: ${input.note}` : ""}.`, link: `/dispatch?date=${vnDate(trip.departAt)}`,
  });
  return { id: i.id };
}

export async function resolveIncident(u: User, tripId: number, id: number) {
  await myTrip(u, tripId);
  const i = await prisma.tripIncident.findFirst({ where: { id, tripId, resolvedAt: null } });
  if (!i) throw new HttpError(404, "Không tìm thấy sự cố đang mở");
  await prisma.tripIncident.update({ where: { id }, data: { resolvedAt: new Date() } });
  return { ok: true };
}

// ---------- hàng gửi theo xe ----------

/** Tài xế nhận hàng dọc đường: hàng lên xe ngay; người gửi trả thì thu tiền mặt. */
export const parcelInput = parcels.parcelInput.omit({ tripId: true, pay: true });
export const parcelLoadInput = parcels.loadInput;

export async function takeParcel(u: User, tripId: number, input: z.infer<typeof parcelInput>) {
  const t = await myTrip(u, tripId);
  if (t.status !== "BOARDING" && t.status !== "DEPARTED") throw new HttpError(400, "Nhận hàng dọc đường khi xe đang đón khách hoặc đang chạy; trước đó gửi ở văn phòng");
  return parcels.create(u, { ...input, tripId }, true);
}

async function myParcel(u: User, tripId: number, id: number) {
  await myTrip(u, tripId);
  if (!(await prisma.parcel.count({ where: { id, tripId } }))) throw new HttpError(404, "Không tìm thấy đơn hàng trên chuyến này");
}

export async function loadParcel(u: User, tripId: number, id: number, loaded: boolean) {
  await myParcel(u, tripId, id);
  return parcels.setLoaded(u, id, loaded);
}

/** Mọi hàng đang chờ của chuyến lên xe một lần. */
export async function loadAllParcels(u: User, tripId: number) {
  const t = await myTrip(u, tripId);
  if (t.status === "CANCELLED" || t.status === "ARRIVED") throw new HttpError(400, "Chuyến đã hủy hoặc đã tới bến");
  const { count } = await prisma.parcel.updateMany({ where: { tripId, status: "WAITING" }, data: { status: "LOADED", loadedAt: new Date() } });
  return { loaded: count };
}

/** Giao hàng; người nhận chưa trả cước thì tài xế thu tiền mặt. */
export async function deliverParcel(u: User, tripId: number, id: number) {
  await myParcel(u, tripId, id);
  return parcels.deliver(u, id, "CASH");
}
