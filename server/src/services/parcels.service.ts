import type { PayMethod, Prisma, User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, dateSchema, dbDate, vnDate, vnTime } from "../lib/time.js";
import { bookingCode, normalizePhone, personName } from "../lib/util.js";
import { tripLabel } from "./trips.service.js";

/**
 * Hàng gửi theo xe (ký gửi). Văn phòng nhận hàng ở bến, hoặc tài xế, phụ xe nhận dọc đường.
 * Chờ lên xe → tài xế báo đã lên xe → giao cho người nhận (dọc đường hoặc ở bến tới).
 * Người gửi trả cước thì thu khi nhận hàng; người nhận trả thì thu lúc giao, không thu chưa giao được.
 */

const phone = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) ctx.addIssue({ code: "custom", message: "Số điện thoại không đúng" });
  return p ?? "";
});
const name = z.string().trim().min(2, "Nhập tên").max(80);

export const parcelInput = z.object({
  tripId: z.number().int(),
  description: z.string().trim().min(2, "Nhập hàng gửi là gì").max(120),
  pieces: z.number().int().min(1).max(99).default(1),
  senderName: name,
  senderPhone: phone,
  receiverName: name,
  receiverPhone: phone,
  fromStopId: z.number().int().nullish(),
  toStopId: z.number().int().nullish(),
  fee: z.number().int().min(0).max(5_000_000, "Cước gửi hàng tối đa 5.000.000đ, kiểm tra lại số tiền"),
  payer: z.enum(["SENDER", "RECEIVER"]),
  /** người gửi trả: thu ngay bằng tiền mặt hay chuyển khoản */
  pay: z.enum(["CASH", "TRANSFER"]).nullish(),
  note: z.string().trim().max(200).nullish(),
});
export const payInput = z.object({ method: z.enum(["CASH", "TRANSFER"]) });
export const deliverInput = z.object({ method: z.enum(["CASH", "TRANSFER"]).nullish() });
export const loadInput = z.object({ loaded: z.boolean() });
export const moveInput = z.object({ tripId: z.number().int() });
export const listQuery = z.object({ date: dateSchema });
export const searchQuery = z.object({ q: z.string().trim().min(3, "Nhập ít nhất 3 ký tự").max(40) });

const include = {
  trip: { include: { route: true, vehicle: { select: { plate: true } } } },
  from: true, to: true, collectedBy: { select: { name: true } }, createdBy: { select: { name: true } },
} satisfies Prisma.ParcelInclude;
type Full = Prisma.ParcelGetPayload<{ include: typeof include }>;

export function view(p: Full) {
  const at = (offset: number) => vnTime(new Date(p.trip.departAt.getTime() + offset * 60_000));
  return {
    id: p.id, code: p.code, description: p.description, pieces: p.pieces, note: p.note,
    sender: { name: p.senderName, phone: p.senderPhone }, receiver: { name: p.receiverName, phone: p.receiverPhone },
    from: p.from ? { id: p.from.id, name: p.from.name, time: at(p.from.offsetMinutes), position: p.from.position } : null,
    to: p.to ? { id: p.to.id, name: p.to.name, time: at(p.to.offsetMinutes), position: p.to.position } : null,
    fee: p.fee, payer: p.payer, status: p.status, paid: p.paidAmount > 0, refunded: p.refunded, payMethod: p.payMethod,
    /** còn phải thu của người nhận khi giao */
    toCollect: p.status !== "CANCELLED" && p.paidAmount === 0 ? p.fee : 0,
    collectedBy: p.collectedBy?.name ?? null, createdBy: p.createdBy?.name ?? null,
    loadedAt: p.loadedAt?.toISOString() ?? null, deliveredAt: p.deliveredAt?.toISOString() ?? null, createdAt: p.createdAt.toISOString(),
    trip: { id: p.tripId, label: tripLabel(p.trip), date: vnDate(p.trip.departAt), departTime: vnTime(p.trip.departAt), route: p.trip.route.name, routeId: p.trip.routeId, status: p.trip.status, plate: p.trip.vehicle?.plate ?? null },
  };
}

async function load(orgId: number, id: number) {
  const p = await prisma.parcel.findFirst({ where: { id, orgId }, include });
  if (!p) throw new HttpError(404, "Không tìm thấy đơn hàng");
  return p;
}

/** Nhận hàng gửi cho một chuyến. `onboard`: tài xế nhận dọc đường, người gửi trả thì chỉ thu tiền mặt. */
export async function create(actor: User, input: z.infer<typeof parcelInput>, onboard = false) {
  const trip = await prisma.trip.findFirst({ where: { id: input.tripId, orgId: actor.orgId }, include: { route: { include: { stops: true } } } });
  if (!trip) throw new HttpError(404, "Không tìm thấy chuyến");
  if (trip.status === "CANCELLED" || trip.status === "ARRIVED") throw new HttpError(400, "Chuyến đã hủy hoặc đã tới bến, chọn chuyến khác");
  if (!onboard && trip.status === "DEPARTED") throw new HttpError(400, "Xe đã xuất bến, chọn chuyến sau");
  const stop = (sid: number | null | undefined) => {
    if (!sid) return null;
    const s = trip.route.stops.find((x) => x.id === sid);
    if (!s) throw new HttpError(400, "Điểm nhận, điểm giao không thuộc tuyến này");
    return s;
  };
  const from = stop(input.fromStopId), to = stop(input.toStopId);
  if (from && to && from.position >= to.position) throw new HttpError(400, "Điểm giao phải sau điểm nhận hàng");
  const method: PayMethod | null = input.payer === "SENDER" ? (onboard ? "CASH" : input.pay ?? null) : null;
  if (input.payer === "SENDER" && !method && input.fee > 0) throw new HttpError(400, "Người gửi trả cước: chọn thu tiền mặt hay chuyển khoản");
  let code = "H" + bookingCode().slice(1);
  while (await prisma.parcel.count({ where: { code } })) code = "H" + bookingCode().slice(1);
  const paid = input.payer === "SENDER" && input.fee > 0;
  const p = await prisma.$transaction(async (tx) => {
    const p = await tx.parcel.create({
      data: {
        orgId: actor.orgId, tripId: trip.id, code, description: input.description, pieces: input.pieces,
        senderName: personName(input.senderName), senderPhone: input.senderPhone, receiverName: personName(input.receiverName), receiverPhone: input.receiverPhone,
        fromStopId: from?.id ?? null, toStopId: to?.id ?? null, fee: input.fee, payer: input.payer, note: input.note ?? null,
        // tài xế nhận dọc đường thì hàng đã ở trên xe
        status: onboard ? "LOADED" : "WAITING", loadedAt: onboard ? new Date() : null,
        paidAmount: paid ? input.fee : 0, payMethod: paid ? method : null, paidAt: paid ? new Date() : null, collectedById: paid ? actor.id : null,
        createdById: actor.id,
      },
    });
    await audit(actor.orgId, actor.id, "parcel.create", `${actor.name} nhận hàng ${code} (${input.description}) chuyến ${tripLabel(trip)}`, tx);
    return p;
  });
  return view(await load(actor.orgId, p.id));
}

/** Hàng của một chuyến, xếp theo điểm giao. */
export async function ofTrip(orgId: number, tripId: number) {
  const list = await prisma.parcel.findMany({ where: { orgId, tripId, status: { not: "CANCELLED" } }, include, orderBy: { createdAt: "asc" } });
  return list.map(view).sort((a, b) => (a.to?.position ?? 99) - (b.to?.position ?? 99));
}

/** Hàng gửi theo các chuyến chạy trong ngày (cả đơn đã hủy để đối chiếu). */
export async function ofDay(orgId: number, date: string) {
  const list = await prisma.parcel.findMany({ where: { orgId, trip: { date: dbDate(date) } }, include, orderBy: [{ trip: { departAt: "asc" } }, { createdAt: "asc" }] });
  return list.map(view);
}

/** Tìm theo mã đơn hoặc số điện thoại người gửi, người nhận (60 ngày gần nhất). */
export async function search(orgId: number, q: string) {
  const code = q.toUpperCase();
  const tel = normalizePhone(q);
  const digits = q.replace(/\D/g, "");
  const or: Prisma.ParcelWhereInput[] = [{ code }];
  if (tel) or.push({ senderPhone: tel }, { receiverPhone: tel });
  else if (digits.length >= 4) or.push({ senderPhone: { endsWith: digits } }, { receiverPhone: { endsWith: digits } });
  // ở quầy hay chỉ đọc mấy ký tự cuối của mã đơn
  if (/^[A-Z0-9]{3,}$/.test(code)) or.push({ code: { endsWith: code } });
  const list = await prisma.parcel.findMany({
    where: { orgId, OR: or, createdAt: { gte: dbDate(addDays(vnDate(), -60)) } },
    include, orderBy: { createdAt: "desc" }, take: 30,
  });
  return list.map(view);
}

export async function get(orgId: number, id: number) {
  return view(await load(orgId, id));
}

/** Tài xế báo hàng đã lên xe (hoặc bỏ đánh dấu khi bấm nhầm). */
export async function setLoaded(actor: User, id: number, loaded: boolean) {
  const p = await load(actor.orgId, id);
  if (p.status === "DELIVERED" || p.status === "CANCELLED") throw new HttpError(400, "Đơn hàng đã giao hoặc đã hủy");
  if (p.trip.status === "CANCELLED") throw new HttpError(400, "Chuyến đã hủy");
  if (!loaded && p.status === "LOADED" && p.trip.status !== "SCHEDULED" && p.trip.status !== "BOARDING") throw new HttpError(400, "Xe đã xuất bến, hàng đang trên xe");
  await prisma.parcel.update({ where: { id }, data: { status: loaded ? "LOADED" : "WAITING", loadedAt: loaded ? new Date() : null } });
  return view(await load(actor.orgId, id));
}

/** Thu cước (người nhận trả trước khi lấy, hoặc văn phòng thu hộ). */
export async function pay(actor: User, id: number, method: PayMethod) {
  const p = await load(actor.orgId, id);
  if (p.status === "CANCELLED") throw new HttpError(400, "Đơn hàng đã hủy");
  if (p.paidAmount > 0) throw new HttpError(400, "Đơn hàng đã trả cước");
  await prisma.$transaction(async (tx) => {
    await tx.parcel.update({ where: { id }, data: { paidAmount: p.fee, payMethod: method, paidAt: new Date(), collectedById: actor.id } });
    await audit(actor.orgId, actor.id, "parcel.pay", `${actor.name} thu cước ${p.fee.toLocaleString("vi-VN")}đ đơn hàng ${p.code}`, tx);
  });
  return view(await load(actor.orgId, id));
}

/** Giao hàng cho người nhận. Chưa trả cước thì thu luôn (`method`), không thì không giao được. */
export async function deliver(actor: User, id: number, method: PayMethod | null | undefined) {
  const p = await load(actor.orgId, id);
  if (p.status === "DELIVERED") throw new HttpError(400, "Đơn hàng đã giao");
  if (p.status === "CANCELLED") throw new HttpError(400, "Đơn hàng đã hủy");
  if (p.status === "WAITING") throw new HttpError(400, "Hàng chưa lên xe, chưa giao được");
  const collect = p.paidAmount === 0 && p.fee > 0;
  if (collect && !method) throw new HttpError(400, `Người nhận còn phải trả ${p.fee.toLocaleString("vi-VN")}đ cước`);
  await prisma.$transaction(async (tx) => {
    await tx.parcel.update({
      where: { id },
      data: { status: "DELIVERED", deliveredAt: new Date(), ...(collect ? { paidAmount: p.fee, payMethod: method!, paidAt: new Date(), collectedById: actor.id } : {}) },
    });
    await audit(actor.orgId, actor.id, "parcel.deliver", `${actor.name} giao đơn hàng ${p.code} cho ${p.receiverName}${collect ? `, thu ${p.fee.toLocaleString("vi-VN")}đ` : ""}`, tx);
  });
  return view(await load(actor.orgId, id));
}

/** Hủy đơn khi hàng chưa lên xe; đã thu cước thì hoàn lại đủ. */
export async function cancel(actor: User, id: number) {
  const p = await load(actor.orgId, id);
  if (p.status !== "WAITING") throw new HttpError(400, p.status === "CANCELLED" ? "Đơn hàng đã hủy" : "Hàng đã lên xe, không hủy được");
  await prisma.$transaction(async (tx) => {
    await tx.parcel.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), refunded: p.paidAmount } });
    await audit(actor.orgId, actor.id, "parcel.cancel", `${actor.name} hủy đơn hàng ${p.code}${p.paidAmount ? `, hoàn ${p.paidAmount.toLocaleString("vi-VN")}đ` : ""}`, tx);
  });
  return view(await load(actor.orgId, id));
}

/** Chuyển hàng chưa lên xe sang chuyến khác cùng tuyến (xe trước đầy, lỡ chuyến). */
export async function move(actor: User, id: number, tripId: number) {
  const p = await load(actor.orgId, id);
  if (p.status !== "WAITING") throw new HttpError(400, "Chỉ chuyển được hàng chưa lên xe");
  const t = await prisma.trip.findFirst({ where: { id: tripId, orgId: actor.orgId }, include: { route: true } });
  if (!t) throw new HttpError(404, "Không tìm thấy chuyến");
  if (t.routeId !== p.trip.routeId) throw new HttpError(400, "Chỉ chuyển sang chuyến cùng tuyến");
  if (t.status !== "SCHEDULED" && t.status !== "BOARDING") throw new HttpError(400, "Chuyến này đã chạy hoặc đã hủy");
  await prisma.$transaction(async (tx) => {
    await tx.parcel.update({ where: { id }, data: { tripId } });
    await audit(actor.orgId, actor.id, "parcel.move", `${actor.name} chuyển đơn hàng ${p.code} sang chuyến ${tripLabel(t)}`, tx);
  });
  return view(await load(actor.orgId, id));
}
