import { Prisma, type PayMethod, type User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { vnDate, vnTime } from "../lib/time.js";
import { bookingCode, normalizePhone, personName } from "../lib/util.js";
import { seatsOf } from "./fleet.service.js";
import { releaseExpiredHolds, tripLabel } from "./trips.service.js";

const phone = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) ctx.addIssue({ code: "custom", message: "Số điện thoại không đúng" });
  return p ?? "";
});

export const bookingInput = z.object({
  tripId: z.number().int(),
  seats: z.array(z.string().trim().min(1)).min(1, "Chọn ít nhất một ghế").max(20),
  name: z.string().trim().min(2, "Nhập tên khách").max(80),
  /** xưng hô: anh / chị */
  salutation: z.enum(["ANH", "CHI"]).nullish(),
  phone,
  pickupStopId: z.number().int().nullish(),
  dropoffStopId: z.number().int().nullish(),
  note: z.string().trim().max(200).nullish(),
  channel: z.enum(["COUNTER", "PHONE", "PARTNER"]).default("COUNTER"),
  /** giá mỗi ghế, bỏ trống thì lấy giá chuyến */
  price: z.number().int().min(0).max(10_000_000).optional(),
  /** bán qua cộng tác viên (kênh PARTNER) */
  partnerId: z.number().int().nullish(),
  /** hoa hồng mỗi ghế, bỏ trống thì lấy mức của cộng tác viên */
  commission: z.number().int().min(0).max(10_000_000).optional(),
  /** thu tiền ngay */
  pay: z.enum(["CASH", "TRANSFER"]).nullish(),
});

type NewBooking = {
  orgId: number; tripId: number; seats: string[]; name: string; salutation?: "ANH" | "CHI" | null; phone: string; pickupStopId?: number | null; dropoffStopId?: number | null; note?: string | null;
  channel: "COUNTER" | "PHONE" | "ONLINE" | "PARTNER" | "ONBOARD"; price?: number; pay?: PayMethod | null; holdMinutes?: number; actor?: User;
  partnerId?: number | null; commission?: number;
};

const SEAT_TAKEN = "Ghế vừa có người khác đặt, hãy chọn ghế khác";

/**
 * Đặt vé (quầy, điện thoại, online). Mọi kiểm tra và ghi trong một transaction; hai người đặt cùng ghế cùng lúc
 * thì index "một vé còn hiệu lực mỗi ghế" chặn người sau (409).
 */
export async function place(b: NewBooking) {
  const seats = [...new Set(b.seats)];
  if (seats.length !== b.seats.length) throw new HttpError(400, "Chọn trùng ghế");
  try {
    return await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({ where: { id: b.tripId, orgId: b.orgId }, include: { layout: true, route: { include: { stops: true } } } });
      if (!trip) throw new HttpError(404, "Không tìm thấy chuyến");
      // khách vẫy dọc đường: tài xế bán được cả khi xe đã xuất bến
      const open = b.channel === "ONBOARD" ? ["SCHEDULED", "BOARDING", "DEPARTED"] : ["SCHEDULED", "BOARDING"];
      if (!open.includes(trip.status)) throw new HttpError(400, "Chuyến đã xuất bến hoặc đã hủy, không bán vé được");
      const codes = new Set(seatsOf(trip.layout).map((s) => s.code));
      const bad = seats.filter((s) => !codes.has(s));
      if (bad.length) throw new HttpError(400, `Xe không có ghế ${bad.join(", ")}`);
      const stops = new Map(trip.route.stops.map((s) => [s.id, s]));
      const pick = b.pickupStopId ? stops.get(b.pickupStopId) : undefined;
      const drop = b.dropoffStopId ? stops.get(b.dropoffStopId) : undefined;
      if ((b.pickupStopId && !pick) || (b.dropoffStopId && !drop)) throw new HttpError(400, "Điểm đón / trả không thuộc tuyến này");
      if (pick && drop && pick.position >= drop.position) throw new HttpError(400, "Điểm trả phải sau điểm đón");
      await releaseExpiredHolds(tx, { tripId: trip.id });
      const taken = await tx.ticket.findMany({ where: { tripId: trip.id, active: true, seatCode: { in: seats } }, select: { seatCode: true } });
      if (taken.length) throw new HttpError(409, `Ghế ${taken.map((t) => t.seatCode).join(", ")} đã có người đặt`);
      const price = b.price ?? trip.price;
      const total = price * seats.length;
      // bán qua cộng tác viên: CTV phải còn hợp tác; hoa hồng mỗi ghế không quá giá ghế
      let partner: { id: number; name: string } | null = null;
      let commission = 0;
      if (b.channel === "PARTNER") {
        if (!b.partnerId) throw new HttpError(400, "Chọn cộng tác viên");
        const p = await tx.partner.findFirst({ where: { id: b.partnerId, orgId: b.orgId, active: true } });
        if (!p) throw new HttpError(400, "Không tìm thấy cộng tác viên (hoặc đã ngừng hợp tác)");
        partner = p;
        commission = b.commission ?? p.commission;
        if (commission > price) throw new HttpError(400, "Hoa hồng không được lớn hơn giá vé");
      }
      let code = bookingCode();
      while (await tx.booking.count({ where: { code } })) code = bookingCode();
      const booking = await tx.booking.create({
        data: {
          orgId: b.orgId, tripId: trip.id, code, name: personName(b.name), salutation: b.salutation ?? null, phone: b.phone, note: b.note ?? null,
          pickupStopId: pick?.id ?? null, dropoffStopId: drop?.id ?? null, channel: b.channel, total, partnerId: partner?.id ?? null,
          status: b.pay ? "PAID" : b.channel === "ONLINE" ? "HOLD" : "BOOKED",
          holdUntil: b.channel === "ONLINE" ? new Date(Date.now() + (b.holdMinutes ?? 15) * 60_000) : null,
          paidAmount: b.pay ? total : 0, payMethod: b.pay ?? null, paidAt: b.pay ? new Date() : null, collectedById: b.pay ? b.actor?.id : null,
          createdById: b.actor?.id ?? null,
          tickets: { create: seats.map((s) => ({ tripId: trip.id, seatCode: s, price, commission, boardedAt: b.channel === "ONBOARD" ? new Date() : null })) },
        },
      });
      await audit(b.orgId, b.actor?.id ?? null, "booking.create",
        `${b.channel === "ONLINE" ? "Khách đặt online" : b.channel === "ONBOARD" ? `${b.actor?.name ?? "Tài xế"} bán trên xe` : "Bán"} ${seats.length} vé (${seats.join(", ")}) chuyến ${tripLabel(trip)} cho ${booking.name}${partner ? ` qua CTV ${partner.name}` : ""}${b.pay ? ", đã thu tiền" : ""}`, tx);
      return booking;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, SEAT_TAKEN);
    throw e;
  }
}

export async function create(actor: User, input: z.infer<typeof bookingInput>) {
  const b = await place({ ...input, orgId: actor.orgId, actor });
  return get(actor.orgId, b.id);
}

const bookingInclude = {
  tickets: { orderBy: { seatCode: "asc" } },
  pickup: true, dropoff: true,
  trip: { include: { route: true } },
  createdBy: { select: { name: true } }, collectedBy: { select: { name: true } },
  partner: { select: { id: true, name: true } },
} satisfies Prisma.BookingInclude;
type BookingFull = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

export function bookingView(b: BookingFull) {
  const expired = b.status === "HOLD" && !!b.holdUntil && b.holdUntil < new Date();
  return {
    id: b.id, code: b.code, name: b.name, salutation: b.salutation, phone: b.phone, note: b.note, channel: b.channel, status: expired ? ("CANCELLED" as const) : b.status,
    holdUntil: b.holdUntil?.toISOString() ?? null, total: b.total, paidAmount: b.paidAmount, refunded: b.refunded, payMethod: b.payMethod,
    paidAt: b.paidAt?.toISOString() ?? null, collectedBy: b.collectedBy?.name ?? null, createdBy: b.createdBy?.name ?? null, createdAt: b.createdAt.toISOString(),
    pickup: b.pickup ? { id: b.pickup.id, name: b.pickup.name } : null, dropoff: b.dropoff ? { id: b.dropoff.id, name: b.dropoff.name } : null,
    seats: b.tickets.filter((t) => t.active).map((t) => ({ ticketId: t.id, code: t.seatCode, price: t.price, commission: t.commission, boarded: !!t.boardedAt, noShow: !!t.noShowAt })),
    partner: b.partner, commission: b.tickets.filter((t) => t.active).reduce((s, t) => s + t.commission, 0),
    cancelledSeats: b.tickets.filter((t) => !t.active).map((t) => t.seatCode),
    trip: { id: b.trip.id, label: tripLabel(b.trip), date: vnDate(b.trip.departAt), departTime: vnTime(b.trip.departAt), route: b.trip.route.name, status: b.trip.status },
  };
}

export async function get(orgId: number, id: number) {
  return bookingView(await prisma.booking.findFirstOrThrow({ where: { id, orgId }, include: bookingInclude }));
}

/** Sơ đồ ghế của chuyến kèm vé từng ghế (khu vực quản lý). */
export async function seatMap(orgId: number, tripId: number) {
  const trip = await prisma.trip.findFirstOrThrow({ where: { id: tripId, orgId }, include: { layout: true } });
  await releaseExpiredHolds(prisma, { tripId });
  const tickets = await prisma.ticket.findMany({
    where: { tripId, active: true },
    include: { booking: { select: { id: true, code: true, name: true, salutation: true, phone: true, status: true, channel: true, holdUntil: true, pickup: { select: { name: true } }, note: true, partner: { select: { name: true } } } } },
  });
  const bySeat = new Map(tickets.map((t) => [t.seatCode, t]));
  return {
    layout: { id: trip.layout.id, name: trip.layout.name, floors: trip.layout.floors, rows: trip.layout.rows, cols: trip.layout.cols },
    seats: seatsOf(trip.layout).map((s) => {
      const t = bySeat.get(s.code);
      return {
        ...s,
        ticket: t ? {
          id: t.id, bookingId: t.booking.id, code: t.booking.code, name: t.booking.name, salutation: t.booking.salutation, phone: t.booking.phone, status: t.booking.status, channel: t.booking.channel,
          holdUntil: t.booking.holdUntil?.toISOString() ?? null, pickup: t.booking.pickup?.name ?? null, note: t.booking.note, boarded: !!t.boardedAt, noShow: !!t.noShowAt, price: t.price,
          partner: t.booking.partner?.name ?? null,
        } : null,
      };
    }),
  };
}

/** Danh sách lượt đặt của một chuyến (in danh sách khách, đối soát). */
export async function ofTrip(orgId: number, tripId: number) {
  const list = await prisma.booking.findMany({ where: { orgId, tripId }, include: bookingInclude, orderBy: { createdAt: "asc" } });
  return list.map(bookingView);
}

export const searchQuery = z.object({ q: z.string().trim().min(2).max(40) });

/** Tìm vé theo mã, SĐT hoặc tên khách (60 lượt gần nhất). */
export async function search(orgId: number, q: string) {
  const digits = q.replace(/\D/g, "");
  const list = await prisma.booking.findMany({
    where: {
      orgId,
      OR: [
        { code: q.toUpperCase() },
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
        { name: { contains: q, mode: "insensitive" as const } },
      ],
    },
    include: bookingInclude, orderBy: { createdAt: "desc" }, take: 60,
  });
  return list.map(bookingView);
}

/** Chỗ khách đang giữ online, chưa hết hạn: phòng vé gọi xác nhận. Sắp hết hạn xếp trước. */
export async function holds(orgId: number) {
  const list = await prisma.booking.findMany({
    where: { orgId, status: "HOLD", holdUntil: { gt: new Date() } },
    include: bookingInclude, orderBy: { holdUntil: "asc" }, take: 100,
  });
  return list.map(bookingView);
}

/** Khách quen: tên lần đặt gần nhất và số lần đi theo SĐT (điền sẵn khi bán vé). */
export async function customer(orgId: number, rawPhone: string) {
  const p = normalizePhone(rawPhone);
  if (!p) return null;
  const last = await prisma.booking.findFirst({ where: { orgId, phone: p }, orderBy: { createdAt: "desc" }, include: { pickup: true } });
  if (!last) return null;
  const trips = await prisma.booking.count({ where: { orgId, phone: p, status: { in: ["BOOKED", "PAID"] } } });
  return { name: last.name, salutation: last.salutation, phone: p, trips, lastPickup: last.pickup?.name ?? null };
}

async function bookingOf(orgId: number, id: number) {
  const b = await prisma.booking.findFirstOrThrow({ where: { id, orgId }, include: bookingInclude });
  if (bookingView(b).status === "CANCELLED") throw new HttpError(400, "Lượt đặt này đã hủy (hoặc hết hạn giữ chỗ)");
  return b;
}

export const payInput = z.object({ method: z.enum(["CASH", "TRANSFER"]) });

/** Thu đủ tiền một lượt đặt. Người thu được ghi lại để đối soát tiền mặt. */
export async function pay(actor: User, id: number, method: PayMethod) {
  const b = await bookingOf(actor.orgId, id);
  if (b.status === "PAID") throw new HttpError(400, "Lượt đặt này đã thu tiền");
  await prisma.$transaction(async (tx) => {
    await tx.booking.update({ where: { id }, data: { status: "PAID", paidAmount: b.total, payMethod: method, paidAt: new Date(), collectedById: actor.id, holdUntil: null } });
    await audit(actor.orgId, actor.id, "booking.pay", `Thu ${b.total.toLocaleString("vi-VN")}đ (${method === "CASH" ? "tiền mặt" : "chuyển khoản"}) vé ${b.code} của ${b.name}`, tx);
  });
  return get(actor.orgId, id);
}

/** Xác nhận giữ chỗ online (đã gọi lại khách): không còn hạn giữ chỗ, chờ thu tiền. */
export async function confirm(actor: User, id: number) {
  const b = await bookingOf(actor.orgId, id);
  if (b.status !== "HOLD") throw new HttpError(400, "Chỉ xác nhận được vé đang giữ chỗ");
  await prisma.$transaction(async (tx) => {
    await tx.booking.update({ where: { id }, data: { status: "BOOKED", holdUntil: null } });
    await audit(actor.orgId, actor.id, "booking.confirm", `Xác nhận vé online ${b.code} của ${b.name}`, tx);
  });
  return get(actor.orgId, id);
}

export const cancelInput = z.object({
  seats: z.array(z.string()).min(1).optional(),
  /** số tiền hoàn cho khách (vé đã thu tiền) */
  refund: z.number().int().min(0).default(0),
});

/** Hủy cả lượt đặt hoặc một số ghế. Vé đã thu tiền thì ghi số tiền hoàn (không quá số đã thu). */
export async function cancel(actor: User, id: number, input: z.infer<typeof cancelInput>) {
  const b = await bookingOf(actor.orgId, id);
  const active = b.tickets.filter((t) => t.active);
  const target = input.seats ? active.filter((t) => input.seats!.includes(t.seatCode)) : active;
  if (input.seats && target.length !== input.seats.length) throw new HttpError(400, "Có ghế không thuộc lượt đặt này");
  const refundable = b.paidAmount - b.refunded;
  if (input.refund > refundable) throw new HttpError(400, `Chỉ hoàn tối đa ${refundable.toLocaleString("vi-VN")}đ (số đã thu)`);
  const rest = active.filter((t) => !target.includes(t));
  const total = rest.reduce((s, t) => s + t.price, 0);
  await prisma.$transaction(async (tx) => {
    await tx.ticket.updateMany({ where: { id: { in: target.map((t) => t.id) } }, data: { active: false } });
    await tx.booking.update({
      where: { id },
      data: {
        total, refunded: { increment: input.refund },
        ...(rest.length ? {} : { status: "CANCELLED", cancelledAt: new Date() }),
      },
    });
    await audit(actor.orgId, actor.id, "booking.cancel",
      `Hủy ${rest.length ? `ghế ${target.map((t) => t.seatCode).join(", ")} của` : ""} vé ${b.code} (${b.name})${input.refund ? `, hoàn ${input.refund.toLocaleString("vi-VN")}đ` : ""}`, tx);
  });
  return get(actor.orgId, id);
}

export const moveInput = z.object({ tripId: z.number().int(), seats: z.array(z.string()).min(1) });

/** Chuyển khách sang chuyến khác (giữ giá đã bán, giữ tiền đã thu). Đổi tuyến thì bỏ điểm đón / trả cũ. */
export async function move(actor: User, id: number, input: z.infer<typeof moveInput>) {
  const b = await bookingOf(actor.orgId, id);
  const active = b.tickets.filter((t) => t.active);
  if (input.seats.length !== active.length) throw new HttpError(400, `Chọn đủ ${active.length} ghế trên chuyến mới`);
  if (new Set(input.seats).size !== input.seats.length) throw new HttpError(400, "Chọn trùng ghế");
  try {
    await prisma.$transaction(async (tx) => {
      const to = await tx.trip.findFirst({ where: { id: input.tripId, orgId: actor.orgId }, include: { layout: true, route: true } });
      if (!to) throw new HttpError(404, "Không tìm thấy chuyến mới");
      if (to.status !== "SCHEDULED" && to.status !== "BOARDING") throw new HttpError(400, "Chuyến mới đã xuất bến hoặc đã hủy");
      const codes = new Set(seatsOf(to.layout).map((s) => s.code));
      const bad = input.seats.filter((s) => !codes.has(s));
      if (bad.length) throw new HttpError(400, `Xe không có ghế ${bad.join(", ")}`);
      await releaseExpiredHolds(tx, { tripId: to.id });
      await tx.ticket.updateMany({ where: { id: { in: active.map((t) => t.id) } }, data: { active: false } });
      const taken = await tx.ticket.findMany({ where: { tripId: to.id, active: true, seatCode: { in: input.seats } }, select: { seatCode: true } });
      if (taken.length) throw new HttpError(409, `Ghế ${taken.map((t) => t.seatCode).join(", ")} đã có người đặt`);
      await tx.ticket.createMany({ data: input.seats.map((s, i) => ({ bookingId: id, tripId: to.id, seatCode: s, price: active[i].price, commission: active[i].commission })) });
      const sameRoute = to.routeId === b.trip.routeId;
      await tx.booking.update({ where: { id }, data: { tripId: to.id, ...(sameRoute ? {} : { pickupStopId: null, dropoffStopId: null }) } });
      await audit(actor.orgId, actor.id, "booking.move", `Chuyển vé ${b.code} (${b.name}) từ chuyến ${tripLabel(b.trip)} sang ${tripLabel(to)}, ghế ${input.seats.join(", ")}`, tx);
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, SEAT_TAKEN);
    throw e;
  }
  return get(actor.orgId, id);
}

export const infoInput = bookingInput.pick({ name: true, salutation: true, phone: true, pickupStopId: true, dropoffStopId: true, note: true }).partial();

export async function updateInfo(actor: User, id: number, input: z.infer<typeof infoInput>) {
  const b = await bookingOf(actor.orgId, id);
  const stops = await prisma.routeStop.findMany({ where: { routeId: b.trip.routeId } });
  const pos = (sid: number | null | undefined) => (sid ? stops.find((s) => s.id === sid)?.position : undefined);
  for (const sid of [input.pickupStopId, input.dropoffStopId]) if (sid && pos(sid) === undefined) throw new HttpError(400, "Điểm đón / trả không thuộc tuyến này");
  const p = input.pickupStopId !== undefined ? pos(input.pickupStopId) : pos(b.pickupStopId);
  const d = input.dropoffStopId !== undefined ? pos(input.dropoffStopId) : pos(b.dropoffStopId);
  if (p !== undefined && d !== undefined && p >= d) throw new HttpError(400, "Điểm trả phải sau điểm đón");
  await prisma.booking.update({ where: { id }, data: { ...input, name: input.name ? personName(input.name) : undefined } });
  await audit(actor.orgId, actor.id, "booking.update", `Sửa thông tin vé ${b.code} (${b.name})`);
  return get(actor.orgId, id);
}

/** Đánh dấu khách đã lên xe (hoặc bỏ). Người gọi đã kiểm tra quyền với chuyến. */
export async function setBoarded(orgId: number, ticketId: number, boarded: boolean) {
  const t = await prisma.ticket.findFirstOrThrow({ where: { id: ticketId, active: true, booking: { orgId } }, include: { booking: true } });
  if (t.booking.status === "HOLD") throw new HttpError(400, "Vé đang giữ chỗ chưa xác nhận, gọi phòng vé xác nhận trước");
  await prisma.ticket.update({ where: { id: ticketId }, data: { boardedAt: boarded ? new Date() : null, ...(boarded ? { noShowAt: null } : {}) } });
  return { ok: true };
}

