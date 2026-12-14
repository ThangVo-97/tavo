import { z } from "zod";
import { HttpError, prisma } from "../lib/db.js";
import { dateSchema, daysFromToday, dbDate, vnDate, vnTime } from "../lib/time.js";
import { normalizePhone, rateLimiter } from "../lib/util.js";
import { bankName, transferMemo, vietQrPayload } from "../lib/vietqr.js";
import { bookingInput, place } from "./bookings.service.js";
import { seatsOf } from "./fleet.service.js";
import { ensureTrips, MAX_AHEAD_DAYS, releaseExpiredHolds, tripLabel } from "./trips.service.js";
import { notify, who } from "./notify.service.js";
import { photos } from "./settings.service.js";

/** Khách đặt online phải đặt trước giờ xuất bến ít nhất chừng này phút. */
export const ONLINE_CUTOFF_MIN = 30;
const holdLimit = rateLimiter(5, 10 * 60_000);

async function orgOf(slug: string) {
  const org = await prisma.organization.findUnique({ where: { publicSlug: slug } });
  if (!org) throw new HttpError(404, "Không tìm thấy nhà xe");
  return org;
}

/** Trang giới thiệu, đặt vé của nhà xe: tên, liên hệ, ảnh xe, tuyến đang chạy kèm giờ chạy cố định và giá thấp nhất. */
export async function info(slug: string) {
  const org = await orgOf(slug);
  const routes = await prisma.route.findMany({
    where: { orgId: org.id, active: true },
    include: { stops: { orderBy: { position: "asc" } }, schedules: { where: { active: true }, select: { departTime: true, price: true } } },
    orderBy: { name: "asc" },
  });
  return {
    name: org.name, phone: org.phone, address: org.address, maxAheadDays: MAX_AHEAD_DAYS, holdMinutes: org.holdMinutes,
    photos: await photos(org.id, org.publicSlug),
    routes: routes.map((r) => ({
      id: r.id, name: r.name, durationMinutes: r.durationMinutes,
      stops: r.stops.map((s) => ({ id: s.id, name: s.name, offsetMinutes: s.offsetMinutes })),
      departTimes: [...new Set(r.schedules.map((s) => s.departTime))].sort(),
      fromPrice: r.schedules.length ? Math.min(...r.schedules.map((s) => s.price)) : null,
    })),
  };
}

/** Một ảnh xe của nhà xe (byte ảnh). */
export async function photo(slug: string, id: number) {
  const org = await orgOf(slug);
  const p = Number.isInteger(id) ? await prisma.orgPhoto.findFirst({ where: { id, orgId: org.id }, select: { mime: true, data: true } }) : null;
  if (!p) throw new HttpError(404, "Không tìm thấy ảnh");
  return { mime: p.mime, data: Buffer.from(p.data) };
}

const onSale = (t: { status: string; departAt: Date }) =>
  (t.status === "SCHEDULED" || t.status === "BOARDING") && t.departAt.getTime() > Date.now() + ONLINE_CUTOFF_MIN * 60_000;

export const searchQuery = z.object({ routeId: z.coerce.number().int(), date: dateSchema });

/** Chuyến còn bán online của một tuyến trong một ngày, kèm số chỗ trống. */
export async function search(slug: string, q: z.infer<typeof searchQuery>) {
  const org = await orgOf(slug);
  if (daysFromToday(q.date) > MAX_AHEAD_DAYS) throw new HttpError(400, `Chỉ đặt trước tối đa ${MAX_AHEAD_DAYS} ngày`);
  await ensureTrips(org.id, q.date);
  await releaseExpiredHolds(prisma, { orgId: org.id });
  const trips = await prisma.trip.findMany({
    where: { orgId: org.id, routeId: q.routeId, date: dbDate(q.date) },
    include: { layout: true, _count: { select: { tickets: { where: { active: true } } } } },
    orderBy: { departAt: "asc" },
  });
  return trips.filter(onSale).map((t) => ({
    id: t.id, departTime: vnTime(t.departAt), arriveTime: vnTime(t.arriveAt), arriveDate: vnDate(t.arriveAt), price: t.price, layout: t.layout.name,
    free: seatsOf(t.layout).length - t._count.tickets,
  }));
}

/** Sơ đồ ghế cho khách: chỉ biết ghế trống hay đã có người, không lộ thông tin người đặt. */
export async function seats(slug: string, tripId: number) {
  const org = await orgOf(slug);
  const t = await prisma.trip.findFirst({ where: { id: tripId, orgId: org.id }, include: { layout: true, route: { include: { stops: { orderBy: { position: "asc" } } } } } });
  if (!t || !onSale(t)) throw new HttpError(404, "Chuyến này không còn bán online");
  await releaseExpiredHolds(prisma, { tripId });
  const taken = new Set((await prisma.ticket.findMany({ where: { tripId, active: true }, select: { seatCode: true } })).map((x) => x.seatCode));
  return {
    trip: { id: t.id, route: t.route.name, date: vnDate(t.departAt), departTime: vnTime(t.departAt), price: t.price, holdMinutes: org.holdMinutes },
    stops: t.route.stops.map((s) => ({ id: s.id, name: s.name, time: vnTime(new Date(t.departAt.getTime() + s.offsetMinutes * 60_000)) })),
    layout: { name: t.layout.name, floors: t.layout.floors, rows: t.layout.rows, cols: t.layout.cols },
    seats: seatsOf(t.layout).map((s) => ({ ...s, taken: taken.has(s.code) })),
  };
}

export const holdInput = bookingInput.pick({ tripId: true, name: true, salutation: true, phone: true, pickupStopId: true, dropoffStopId: true, note: true })
  .extend({ seats: z.array(z.string().trim().min(1)).min(1, "Chọn ít nhất một ghế").max(6, "Đặt online tối đa 6 ghế mỗi lần") });

/** Khách giữ chỗ online. Giữ trong `holdMinutes` phút; nhà xe gọi xác nhận hoặc khách chuyển khoản. Giới hạn 5 lần / 10 phút mỗi máy. */
export async function hold(slug: string, input: z.infer<typeof holdInput>, ip: string) {
  const org = await orgOf(slug);
  if (!holdLimit(`${ip}`)) throw new HttpError(429, "Bạn đặt quá nhiều lần, thử lại sau ít phút hoặc gọi nhà xe");
  const t = await prisma.trip.findFirst({ where: { id: input.tripId, orgId: org.id } });
  if (!t || !onSale(t)) throw new HttpError(400, "Chuyến này không còn bán online, hãy gọi nhà xe");
  const b = await place({ ...input, orgId: org.id, channel: "ONLINE", holdMinutes: org.holdMinutes });
  const trip = await prisma.trip.findUniqueOrThrow({ where: { id: t.id }, include: { route: true } });
  await notify(org.id, { perms: ["tickets"] }, {
    kind: "hold", title: "Khách giữ chỗ online, cần gọi xác nhận",
    body: `${who(b)} giữ ${input.seats.length} ghế (${input.seats.join(", ")}) chuyến ${tripLabel(trip)}. Giữ tới ${vnTime(b.holdUntil!)}.`,
    link: `/tickets?date=${vnDate(trip.departAt)}&trip=${trip.id}`,
  });
  return lookup(b.code, b.phone);
}

export const lookupQuery = z.object({ phone: z.string() });

/** Khách xem lại vé bằng mã + SĐT đặt. Chưa thanh toán thì kèm mã VietQR chuyển khoản (nếu nhà xe đã nhập tài khoản). */
export async function lookup(code: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  const b = await prisma.booking.findFirst({
    where: { code: code.toUpperCase(), phone: phone ?? "-" },
    include: { tickets: { where: { active: true }, orderBy: { seatCode: "asc" } }, pickup: true, dropoff: true, trip: { include: { route: true, vehicle: true } }, org: true },
  });
  if (!b) throw new HttpError(404, "Không tìm thấy vé. Kiểm tra lại mã vé và số điện thoại.");
  const expired = b.status === "HOLD" && !!b.holdUntil && b.holdUntil < new Date();
  const status = expired ? "CANCELLED" : b.status;
  const owe = b.total - b.paidAmount;
  const org = b.org;
  const payment = status !== "CANCELLED" && owe > 0 && org.bankBin && org.bankAccount
    ? { bank: bankName(org.bankBin), account: org.bankAccount, accountName: org.bankAccountName, amount: owe, memo: transferMemo("VE", b.code), qr: vietQrPayload({ bin: org.bankBin, account: org.bankAccount, amount: owe, memo: transferMemo("VE", b.code) }) }
    : null;
  return {
    code: b.code, name: b.name, phone: b.phone, status, holdUntil: status === "HOLD" ? b.holdUntil!.toISOString() : null,
    total: b.total, paidAmount: b.paidAmount, seats: b.tickets.map((t) => t.seatCode),
    pickup: b.pickup ? { name: b.pickup.name, time: vnTime(new Date(b.trip.departAt.getTime() + b.pickup.offsetMinutes * 60_000)) } : null,
    dropoff: b.dropoff?.name ?? null,
    trip: { route: b.trip.route.name, date: vnDate(b.trip.departAt), departTime: vnTime(b.trip.departAt), plate: b.trip.vehicle?.plate ?? null, status: b.trip.status },
    org: { name: org.name, phone: org.phone },
    payment,
  };
}
