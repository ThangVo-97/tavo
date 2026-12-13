import webpush from "web-push";
import { z } from "zod";
import type { User } from "@prisma/client";
import { HttpError, prisma } from "../lib/db.js";
import { ROLE_PERMS, type Perm } from "../lib/roles.js";
import { addDays, dateStr, daysFromToday, dbDate, vnDate } from "../lib/time.js";
import { DOC_WARN_DAYS, docWarnings } from "./fleet.service.js";

/**
 * Thông báo: lưu cho chuông trong app, rồi đẩy tới các máy người nhận đã bật thông báo (Web Push).
 * Gửi thông báo không bao giờ làm hỏng thao tác chính: lỗi chỉ ghi log.
 */

export type Note = { kind: string; title: string; body: string; link?: string | null; key?: string };
/** Người nhận: liệt kê id, hoặc mọi người còn hoạt động có một trong các quyền. Bỏ người vừa thao tác (tự mình làm thì không cần báo). */
export type Audience = { users?: number[]; perms?: Perm[]; except?: number | null };

/** "Anh Nguyễn Văn A": tên khách kèm xưng hô. */
export const who = (b: { name: string; salutation: string | null }) => `${b.salutation === "ANH" ? "Anh " : b.salutation === "CHI" ? "Chị " : ""}${b.name}`;

const ROLES_WITH = (perms: Perm[]) => (Object.keys(ROLE_PERMS) as (keyof typeof ROLE_PERMS)[]).filter((r) => ROLE_PERMS[r].some((p) => perms.includes(p)));

async function recipients(orgId: number, to: Audience) {
  const or = [];
  if (to.users?.length) or.push({ id: { in: to.users } });
  if (to.perms?.length) or.push({ roles: { hasSome: ROLES_WITH(to.perms) } });
  if (!or.length) return [];
  const list = await prisma.user.findMany({ where: { orgId, active: true, OR: or }, select: { id: true } });
  return list.map((u) => u.id).filter((id) => id !== to.except);
}

/** Gửi một thông báo. Trả về số người nhận mới (có key thì người đã nhận rồi không nhận lại). */
export async function notify(orgId: number, to: Audience, n: Note) {
  try {
    const users = await recipients(orgId, to);
    if (!users.length) return 0;
    // có key thì người đã nhận rồi bị bỏ qua (index userId + key); chỉ đẩy tới người vừa được lưu, kể cả khi hai lần quét chạy chồng nhau
    const made = await prisma.notification.createManyAndReturn({
      data: users.map((userId) => ({ orgId, userId, kind: n.kind, title: n.title, body: n.body, link: n.link ?? null, key: n.key ?? null })),
      skipDuplicates: true,
      select: { userId: true },
    });
    const ids = made.map((m) => m.userId);
    if (ids.length) push(ids, n).catch((e) => console.error("push", e));
    return ids.length;
  } catch (e) {
    console.error("notify", e);
    return 0;
  }
}

// ---------- Web Push ----------

const VAPID = { pub: process.env.VAPID_PUBLIC_KEY, key: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT ?? "mailto:admin@tavo.local" };
const pushOn = !!(VAPID.pub && VAPID.key);
if (pushOn) webpush.setVapidDetails(VAPID.subject, VAPID.pub!, VAPID.key!);

/** Khóa công khai cho trình duyệt đăng ký; null khi máy chủ chưa cấu hình VAPID (chỉ có chuông trong app). */
export const pushKey = () => (pushOn ? VAPID.pub! : null);

async function push(userIds: number[], n: Note) {
  if (!pushOn) return;
  const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  const payload = JSON.stringify({ title: n.title, body: n.body, link: n.link ?? "/", tag: n.key ?? n.kind });
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: "high" });
    } catch (e) {
      // máy đã tắt thông báo hoặc gỡ app: bỏ đăng ký
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await prisma.pushSubscription.deleteMany({ where: { id: s.id } });
      else console.error("push", code ?? e);
    }
  }));
}

export const subscribeInput = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/**
 * Bật thông báo đẩy trên máy này. Máy đã đăng ký cho người khác (đổi tài khoản) thì chuyển sang người đang đăng nhập,
 * nhưng chỉ khi gửi đúng khóa của máy đó: biết mỗi endpoint thì không giành được máy của người khác.
 */
export async function subscribe(u: User, input: z.infer<typeof subscribeInput>) {
  const data = { userId: u.id, p256dh: input.keys.p256dh, auth: input.keys.auth };
  const old = await prisma.pushSubscription.findUnique({ where: { endpoint: input.endpoint } });
  if (old && old.userId !== u.id && (old.p256dh !== data.p256dh || old.auth !== data.auth)) throw new HttpError(409, "Máy này đang nhận thông báo của tài khoản khác");
  await prisma.pushSubscription.upsert({ where: { endpoint: input.endpoint }, create: { endpoint: input.endpoint, ...data }, update: data });
  return { ok: true };
}

export const unsubscribeInput = z.object({ endpoint: z.string().max(1000) });
export async function unsubscribe(u: User, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: u.id } });
  return { ok: true };
}

// ---------- Chuông ----------

export async function list(u: User) {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: u.id }, orderBy: { id: "desc" }, take: 40 }),
    prisma.notification.count({ where: { userId: u.id, readAt: null } }),
  ]);
  return {
    unread,
    items: items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, read: !!n.readAt, at: n.createdAt.toISOString() })),
  };
}

export const readInput = z.object({ ids: z.array(z.number().int()).max(200).optional() });
/** Đánh dấu đã đọc: các id cho trước, bỏ trống là tất cả. */
export async function markRead(u: User, ids?: number[]) {
  const r = await prisma.notification.updateMany({ where: { userId: u.id, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
  return { updated: r.count };
}

// ---------- Nhắc giấy tờ ----------

/** Mốc nhắc: còn 30 ngày, còn 7 ngày, đã hết hạn. Mỗi mốc mỗi giấy tờ chỉ nhắc một lần. */
const stage = (days: number) => (days < 0 ? "expired" : days <= 7 ? "7" : "30");
const when = (days: number) => (days < 0 ? `đã hết hạn ${-days} ngày` : days === 0 ? "hết hạn hôm nay" : `còn ${days} ngày`);

/** Quét giấy tờ xe và bằng lái sắp hết hạn, báo người quản lý xe (bằng lái thì báo cả tài xế đó). Chạy định kỳ. */
export async function remindExpiring(orgId?: number) {
  const on = vnDate();
  const until = dbDate(addDays(on, DOC_WARN_DAYS));
  let sent = 0;
  const vehicles = await prisma.vehicle.findMany({
    where: { ...(orgId ? { orgId } : {}), status: { not: "RETIRED" }, OR: [{ registrationExpiry: { lte: until } }, { insuranceExpiry: { lte: until } }, { badgeExpiry: { lte: until } }] },
  });
  for (const v of vehicles) {
    for (const w of docWarnings(v, on)) {
      sent += await notify(v.orgId, { perms: ["fleet"] }, {
        kind: "docExpiry", title: `${w.doc} xe ${v.plate} ${when(w.days)}`,
        body: `Hạn ${w.date.split("-").reverse().join("/")}. Gia hạn rồi cập nhật ở trang Xe.`, link: "/vehicles",
        key: `doc:${v.id}:${w.doc}:${w.date}:${stage(w.days)}`,
      });
    }
  }
  const drivers = await prisma.user.findMany({ where: { ...(orgId ? { orgId } : {}), active: true, roles: { has: "DRIVER" }, licenseExpiry: { lte: until } } });
  for (const d of drivers) {
    const date = dateStr(d.licenseExpiry!);
    const days = daysFromToday(date, on);
    const key = `license:${d.id}:${date}:${stage(days)}`;
    sent += await notify(d.orgId, { perms: ["staff"] }, { kind: "licenseExpiry", title: `Bằng lái của ${d.name} ${when(days)}`, body: `Hạn ${date.split("-").reverse().join("/")}. Nhắc tài xế gia hạn rồi cập nhật ở trang Nhân viên.`, link: "/staff", key });
    sent += await notify(d.orgId, { users: [d.id] }, { kind: "licenseExpiry", title: `Bằng lái của bạn ${when(days)}`, body: `Hạn ${date.split("-").reverse().join("/")}. Gia hạn sớm rồi báo văn phòng cập nhật.`, link: "/driver", key });
  }
  return sent;
}
