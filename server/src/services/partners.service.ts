import bcrypt from "bcryptjs";
import type { Partner, User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { dateSchema, dbDate, vnDate, vnTime } from "../lib/time.js";
import { normalizePhone, personName } from "../lib/util.js";
import { bookingInput, cancel as cancelBooking, place } from "./bookings.service.js";
import { seatsOf } from "./fleet.service.js";
import { ensureTrips, releaseExpiredHolds, tripLabel } from "./trips.service.js";
import { notify, who } from "./notify.service.js";

/*
 * Cộng tác viên (CTV) bán vé ăn hoa hồng cố định mỗi vé. Nhà xe thu hết tiền vé.
 * Hoa hồng "đã tính" = ghế còn hiệu lực của lượt đặt đã thu tiền; "chờ thu" = ghế của lượt đặt chưa thu.
 * Còn nợ CTV = đã tính − đã trả (PartnerPayout).
 */

const phone = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) ctx.addIssue({ code: "custom", message: "Số điện thoại không đúng" });
  return p ?? "";
});

export const partnerInput = z.object({
  name: z.string().trim().min(2, "Nhập tên cộng tác viên").max(80),
  phone,
  commission: z.number().int().min(0).max(5_000_000),
  note: z.string().trim().max(200).nullish(),
  active: z.boolean().optional(),
  /** cho CTV tự đặt vé: bật tài khoản (đăng nhập bằng SĐT ở trên) */
  account: z.boolean().optional(),
  /** mật khẩu khi tạo tài khoản hoặc đặt lại */
  password: z.string().min(6, "Mật khẩu ít nhất 6 ký tự").optional(),
});
export const partnerPatch = partnerInput.partial();
export const payoutInput = z.object({ amount: z.number().int().min(1000, "Số tiền ít nhất 1.000đ"), note: z.string().trim().max(200).nullish() });

type Money = { seats: number; earned: number; pending: number; paidOut: number; owed: number };

/** Số liệu hoa hồng của các CTV trong nhà xe. */
async function money(orgId: number, partnerIds?: number[]): Promise<Map<number, Money>> {
  const where = { orgId, partnerId: partnerIds ? { in: partnerIds } : { not: null } };
  const tickets = await prisma.ticket.findMany({
    where: { active: true, booking: { ...where, status: { in: ["HOLD", "BOOKED", "PAID"] } } },
    select: { commission: true, booking: { select: { partnerId: true, status: true, holdUntil: true } } },
  });
  const payouts = await prisma.partnerPayout.groupBy({ by: ["partnerId"], where: { orgId, ...(partnerIds ? { partnerId: { in: partnerIds } } : {}) }, _sum: { amount: true } });
  const m = new Map<number, Money>();
  const get = (id: number) => m.get(id) ?? m.set(id, { seats: 0, earned: 0, pending: 0, paidOut: 0, owed: 0 }).get(id)!;
  const now = new Date();
  for (const t of tickets) {
    const b = t.booking;
    if (b.status === "HOLD" && b.holdUntil && b.holdUntil < now) continue;
    const x = get(b.partnerId!);
    x.seats += 1;
    if (b.status === "PAID") x.earned += t.commission;
    else x.pending += t.commission;
  }
  for (const p of payouts) get(p.partnerId).paidOut = p._sum.amount ?? 0;
  for (const x of m.values()) x.owed = x.earned - x.paidOut;
  return m;
}

const EMPTY: Money = { seats: 0, earned: 0, pending: 0, paidOut: 0, owed: 0 };

const view = (p: Partner & { user: { phone: string; active: boolean } | null }, mo: Money | undefined) => ({
  id: p.id, name: p.name, phone: p.phone, commission: p.commission, note: p.note, active: p.active,
  account: p.user ? { phone: p.user.phone, active: p.user.active } : null,
  ...(mo ?? EMPTY),
});

/** Danh sách CTV kèm hoa hồng: đang hợp tác trước, nợ nhiều trước. */
export async function list(orgId: number) {
  const ps = await prisma.partner.findMany({ where: { orgId }, include: { user: { select: { phone: true, active: true } } } });
  const mo = await money(orgId);
  return ps.map((p) => view(p, mo.get(p.id))).sort((a, b) => Number(b.active) - Number(a.active) || b.owed - a.owed || a.name.localeCompare(b.name, "vi"));
}

/** CTV đang hợp tác, để chọn khi bán vé. */
export async function options(orgId: number) {
  const ps = await prisma.partner.findMany({ where: { orgId, active: true }, orderBy: { name: "asc" } });
  return ps.map((p) => ({ id: p.id, name: p.name, phone: p.phone, commission: p.commission }));
}

/** Chi tiết một CTV: số liệu, 60 lượt đặt gần nhất, các lần trả hoa hồng. */
export async function detail(orgId: number, id: number) {
  const p = await prisma.partner.findFirstOrThrow({ where: { id, orgId }, include: { user: { select: { phone: true, active: true } } } });
  const mo = (await money(orgId, [id])).get(id);
  const bookings = await prisma.booking.findMany({
    where: { orgId, partnerId: id }, orderBy: { createdAt: "desc" }, take: 60,
    include: { tickets: true, trip: { include: { route: true } } },
  });
  const payouts = await prisma.partnerPayout.findMany({ where: { orgId, partnerId: id }, orderBy: { paidAt: "desc" }, include: { createdBy: { select: { name: true } } } });
  return {
    ...view(p, mo),
    bookings: bookings.map((b) => partnerBookingView(b)),
    payouts: payouts.map((x) => ({ id: x.id, amount: x.amount, note: x.note, paidAt: x.paidAt.toISOString(), by: x.createdBy?.name ?? null })),
  };
}

type PB = { id: number; code: string; name: string; salutation: "ANH" | "CHI" | null; phone: string; status: string; holdUntil: Date | null; total: number; createdAt: Date; tickets: { seatCode: string; active: boolean; commission: number }[]; trip: { departAt: Date; status: string; route: { name: string } } };
function partnerBookingView(b: PB) {
  const live = b.tickets.filter((t) => t.active);
  const expired = b.status === "HOLD" && !!b.holdUntil && b.holdUntil < new Date();
  return {
    id: b.id, code: b.code, name: b.name, salutation: b.salutation, phone: b.phone, status: expired ? "CANCELLED" : b.status, total: b.total, createdAt: b.createdAt.toISOString(),
    seats: live.map((t) => t.seatCode), commission: live.reduce((s, t) => s + t.commission, 0),
    trip: { label: tripLabel(b.trip), date: vnDate(b.trip.departAt), departTime: vnTime(b.trip.departAt), route: b.trip.route.name, status: b.trip.status },
  };
}

/** Tạo / bật / tắt tài khoản đăng nhập cho CTV (vai trò PARTNER, SĐT của CTV). */
async function syncAccount(actor: User, p: Partner, input: { account?: boolean; password?: string; active?: boolean }) {
  const user = p.userId ? await prisma.user.findUnique({ where: { id: p.userId } }) : null;
  const want = input.account ?? !!user?.active;
  if (want && !user) {
    if (!input.password) throw new HttpError(400, "Nhập mật khẩu cho tài khoản cộng tác viên");
    if (await prisma.user.findUnique({ where: { phone: p.phone } })) throw new HttpError(409, "Số điện thoại này đã có tài khoản khác");
    const u = await prisma.user.create({ data: { orgId: actor.orgId, name: p.name, phone: p.phone, roles: ["PARTNER"], passwordHash: await bcrypt.hash(input.password, 10), active: p.active } });
    await prisma.partner.update({ where: { id: p.id }, data: { userId: u.id } });
    return;
  }
  if (user) {
    if (p.phone !== user.phone && (await prisma.user.findFirst({ where: { phone: p.phone, NOT: { id: user.id } } }))) throw new HttpError(409, "Số điện thoại này đã có tài khoản khác");
    await prisma.user.update({
      where: { id: user.id },
      data: { name: p.name, phone: p.phone, active: want && p.active, passwordHash: input.password ? await bcrypt.hash(input.password, 10) : undefined },
    });
  }
}

export async function create(actor: User, input: z.infer<typeof partnerInput>) {
  const p = await prisma.partner.create({
    data: { orgId: actor.orgId, name: personName(input.name), phone: input.phone, commission: input.commission, note: input.note ?? null, active: input.active ?? true },
  });
  try {
    await syncAccount(actor, p, input);
  } catch (e) {
    await prisma.partner.delete({ where: { id: p.id } });
    throw e;
  }
  await audit(actor.orgId, actor.id, "partner.create", `Thêm cộng tác viên ${p.name}, hoa hồng ${p.commission.toLocaleString("vi-VN")}đ/vé${input.account ? ", có tài khoản" : ""}`);
  return detail(actor.orgId, p.id);
}

export async function update(actor: User, id: number, input: z.infer<typeof partnerPatch>) {
  const before = await prisma.partner.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  const p = await prisma.partner.update({
    where: { id },
    data: { name: input.name ? personName(input.name) : undefined, phone: input.phone, commission: input.commission, note: input.note, active: input.active },
  });
  await syncAccount(actor, p, input);
  const changes = [
    input.commission !== undefined && input.commission !== before.commission ? `hoa hồng ${p.commission.toLocaleString("vi-VN")}đ/vé (vé bán sau)` : "",
    input.active === false && before.active ? "ngừng hợp tác" : input.active && !before.active ? "hợp tác lại" : "",
    input.account === true ? "bật tài khoản" : input.account === false ? "tắt tài khoản" : "",
    input.password ? "đặt lại mật khẩu" : "",
  ].filter(Boolean);
  await audit(actor.orgId, actor.id, "partner.update", `Sửa cộng tác viên ${p.name}${changes.length ? `: ${changes.join(", ")}` : ""}`);
  return detail(actor.orgId, id);
}

/** Ghi một lần trả hoa hồng. Không trả quá số còn nợ. */
export async function payout(actor: User, id: number, input: z.infer<typeof payoutInput>) {
  const p = await prisma.partner.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  const owed = (await money(actor.orgId, [id])).get(id)?.owed ?? 0;
  if (input.amount > owed) throw new HttpError(400, `Chỉ còn nợ ${Math.max(owed, 0).toLocaleString("vi-VN")}đ hoa hồng`);
  await prisma.$transaction(async (tx) => {
    await tx.partnerPayout.create({ data: { orgId: actor.orgId, partnerId: id, amount: input.amount, note: input.note ?? null, createdById: actor.id } });
    await audit(actor.orgId, actor.id, "partner.payout", `Trả hoa hồng ${input.amount.toLocaleString("vi-VN")}đ cho cộng tác viên ${p.name}`, tx);
  });
  return detail(actor.orgId, id);
}

// ---------------- app cộng tác viên (/api/partner) ----------------

async function mine(u: User) {
  const p = await prisma.partner.findFirst({ where: { userId: u.id, orgId: u.orgId, active: true } });
  if (!p) throw new HttpError(403, "Tài khoản cộng tác viên đã ngừng, liên hệ nhà xe");
  return p;
}

/** Thông tin CTV đang đăng nhập và hoa hồng của mình. */
export async function me(u: User) {
  const p = await mine(u);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: u.orgId } });
  return { id: p.id, name: p.name, commission: p.commission, org: { name: org.name, phone: org.phone }, ...((await money(u.orgId, [p.id])).get(p.id) ?? EMPTY) };
}

const onSale = (t: { status: string; departAt: Date }) => (t.status === "SCHEDULED" || t.status === "BOARDING") && t.departAt.getTime() > Date.now();

/** Chuyến còn bán trong một ngày (mọi tuyến), kèm chỗ trống. */
export async function trips(u: User, date: string) {
  await mine(u);
  await ensureTrips(u.orgId, date);
  await releaseExpiredHolds(prisma, { orgId: u.orgId });
  const list = await prisma.trip.findMany({
    where: { orgId: u.orgId, date: dbDate(date) },
    include: { layout: true, route: true, _count: { select: { tickets: { where: { active: true } } } } },
    orderBy: { departAt: "asc" },
  });
  return list.filter(onSale).map((t) => ({
    id: t.id, route: t.route.name, departTime: vnTime(t.departAt), arriveTime: vnTime(t.arriveAt), price: t.price, layout: t.layout.name,
    total: seatsOf(t.layout).length, free: seatsOf(t.layout).length - t._count.tickets,
  }));
}
export const dayQuery = z.object({ date: dateSchema.default(() => vnDate()) });

/** Sơ đồ ghế cho CTV: ghế trống / đã có người; ghế khách của mình thì kèm tên. */
export async function seats(u: User, tripId: number) {
  const p = await mine(u);
  const t = await prisma.trip.findFirst({ where: { id: tripId, orgId: u.orgId }, include: { layout: true, route: { include: { stops: { orderBy: { position: "asc" } } } } } });
  if (!t || !onSale(t)) throw new HttpError(404, "Chuyến này không còn bán");
  await releaseExpiredHolds(prisma, { tripId });
  const tickets = await prisma.ticket.findMany({ where: { tripId, active: true }, select: { seatCode: true, booking: { select: { partnerId: true, name: true, salutation: true, phone: true } } } });
  const by = new Map(tickets.map((x) => [x.seatCode, x.booking]));
  return {
    trip: { id: t.id, route: t.route.name, date: vnDate(t.departAt), departTime: vnTime(t.departAt), price: t.price },
    commission: p.commission,
    stops: t.route.stops.map((s) => ({ id: s.id, name: s.name, time: vnTime(new Date(t.departAt.getTime() + s.offsetMinutes * 60_000)) })),
    layout: { name: t.layout.name, floors: t.layout.floors, rows: t.layout.rows, cols: t.layout.cols },
    seats: seatsOf(t.layout).map((s) => {
      const b = by.get(s.code);
      return { ...s, taken: !!b, mine: b?.partnerId === p.id ? { name: b.name, salutation: b.salutation, phone: b.phone } : null };
    }),
  };
}

export const partnerBookInput = bookingInput.pick({ tripId: true, seats: true, name: true, salutation: true, phone: true, pickupStopId: true, dropoffStopId: true, note: true });

/** CTV đặt vé cho khách: đã đặt, chưa thu (khách trả nhà xe), hoa hồng theo mức của CTV. */
export async function book(u: User, input: z.infer<typeof partnerBookInput>) {
  const p = await mine(u);
  const t = await prisma.trip.findFirst({ where: { id: input.tripId, orgId: u.orgId } });
  if (!t || !onSale(t)) throw new HttpError(400, "Chuyến này không còn bán");
  const b = await place({ ...input, orgId: u.orgId, channel: "PARTNER", partnerId: p.id, commission: p.commission, actor: u });
  const trip = await prisma.trip.findUniqueOrThrow({ where: { id: t.id }, include: { route: true } });
  await notify(u.orgId, { perms: ["tickets"], except: u.id }, {
    kind: "partnerBooking", title: `CTV ${p.name} đặt ${input.seats.length} vé`,
    body: `${who(b)} · ghế ${input.seats.join(", ")} chuyến ${tripLabel(trip)}. Khách chưa trả tiền.`,
    link: `/tickets?date=${vnDate(trip.departAt)}&trip=${trip.id}`,
  });
  return { id: b.id, code: b.code };
}

/** Vé CTV đã đặt (100 lượt gần nhất). */
export async function myBookings(u: User) {
  const p = await mine(u);
  const list = await prisma.booking.findMany({ where: { orgId: u.orgId, partnerId: p.id }, orderBy: { createdAt: "desc" }, take: 100, include: { tickets: true, trip: { include: { route: true } } } });
  return list.map((b) => ({ ...partnerBookingView(b), canCancel: b.status !== "PAID" && b.status !== "CANCELLED" && onSale(b.trip) }));
}

/** CTV hủy vé mình đặt khi khách chưa trả tiền và xe chưa chạy. */
export async function cancel(u: User, bookingId: number) {
  const p = await mine(u);
  const b = await prisma.booking.findFirst({ where: { id: bookingId, orgId: u.orgId, partnerId: p.id }, include: { trip: true } });
  if (!b) throw new HttpError(404, "Không tìm thấy vé");
  if (b.status === "PAID") throw new HttpError(400, "Khách đã trả tiền, liên hệ nhà xe để hủy");
  if (!onSale(b.trip)) throw new HttpError(400, "Xe đã chạy, không hủy được");
  await cancelBooking(u, bookingId, { refund: 0 });
  return { ok: true };
}
