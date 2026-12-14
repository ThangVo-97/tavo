import type { User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { addDays, dateStr, dbDate, vnDate } from "../lib/time.js";
import { imageInfo } from "../lib/image.js";
import { BANKS } from "../lib/vietqr.js";
import { DOC_WARN_DAYS } from "./fleet.service.js";

export const orgInput = z.object({
  name: z.string().trim().min(2, "Nhập tên nhà xe").max(80),
  phone: z.string().trim().max(20).nullish(),
  address: z.string().trim().max(200).nullish(),
  holdMinutes: z.number().int().min(5).max(24 * 60),
  bankBin: z.string().nullish(),
  bankAccount: z.string().trim().regex(/^\d{4,20}$/, "Số tài khoản chỉ gồm số").nullish().or(z.literal("")),
  bankAccountName: z.string().trim().max(60).nullish(),
});

export async function get(orgId: number) {
  const o = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  return {
    name: o.name, phone: o.phone, address: o.address, holdMinutes: o.holdMinutes, publicSlug: o.publicSlug,
    bankBin: o.bankBin, bankAccount: o.bankAccount, bankAccountName: o.bankAccountName, banks: BANKS,
    photos: await photos(orgId, o.publicSlug),
  };
}

// ---------- ảnh xe (trang đặt vé) ----------

export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/** Ảnh xe của nhà xe, ảnh bìa đứng đầu. url là đường dẫn công khai (ảnh không đổi nên được cache lâu). */
export async function photos(orgId: number, slug: string) {
  const list = await prisma.orgPhoto.findMany({ where: { orgId }, select: { id: true, width: true, height: true }, orderBy: [{ position: "asc" }, { id: "asc" }] });
  return list.map((p) => ({ ...p, url: `/api/public/${slug}/photos/${p.id}` }));
}

export async function addPhoto(actor: User, data: Buffer) {
  if (!data.length) throw new HttpError(400, "Chưa chọn ảnh");
  if (data.length > MAX_PHOTO_BYTES) throw new HttpError(400, "Ảnh quá lớn (tối đa 3 MB)");
  const img = imageInfo(data);
  if (!img) throw new HttpError(400, "Chỉ nhận ảnh JPG, PNG hoặc WebP");
  if (img.width < 640 || img.height < 360) throw new HttpError(400, "Ảnh quá nhỏ, cần rộng ít nhất 640 điểm ảnh");
  const count = await prisma.orgPhoto.count({ where: { orgId: actor.orgId } });
  if (count >= MAX_PHOTOS) throw new HttpError(400, `Tối đa ${MAX_PHOTOS} ảnh, xóa bớt ảnh cũ trước`);
  const last = await prisma.orgPhoto.findFirst({ where: { orgId: actor.orgId }, orderBy: { position: "desc" } });
  await prisma.orgPhoto.create({ data: { orgId: actor.orgId, mime: img.mime, data, width: img.width, height: img.height, position: (last?.position ?? -1) + 1 } });
  await audit(actor.orgId, actor.id, "org.photo", "Thêm ảnh xe cho trang đặt vé");
  return get(actor.orgId);
}

export async function removePhoto(actor: User, id: number) {
  const { count } = await prisma.orgPhoto.deleteMany({ where: { id, orgId: actor.orgId } });
  if (!count) throw new HttpError(404, "Không tìm thấy ảnh");
  await audit(actor.orgId, actor.id, "org.photo", "Xóa ảnh xe trên trang đặt vé");
  return get(actor.orgId);
}

/** Đưa ảnh lên đầu: thành ảnh bìa ở đầu trang đặt vé. */
export async function coverPhoto(actor: User, id: number) {
  const first = await prisma.orgPhoto.findFirst({ where: { orgId: actor.orgId }, orderBy: { position: "asc" } });
  const { count } = await prisma.orgPhoto.updateMany({ where: { id, orgId: actor.orgId }, data: { position: (first?.position ?? 0) - 1 } });
  if (!count) throw new HttpError(404, "Không tìm thấy ảnh");
  await audit(actor.orgId, actor.id, "org.photo", "Đổi ảnh bìa trang đặt vé");
  return get(actor.orgId);
}

export async function update(actor: User, input: z.infer<typeof orgInput>) {
  if (input.bankBin && !BANKS.some((b) => b.bin === input.bankBin)) throw new HttpError(400, "Chọn ngân hàng trong danh sách");
  await prisma.organization.update({ where: { id: actor.orgId }, data: { ...input, bankAccount: input.bankAccount || null, bankAccountName: input.bankAccountName?.toUpperCase() || null } });
  await audit(actor.orgId, actor.id, "org.update", "Sửa thông tin nhà xe");
  return get(actor.orgId);
}

export async function logs(orgId: number) {
  const list = await prisma.auditLog.findMany({ where: { orgId }, include: { user: { select: { name: true } } }, orderBy: { id: "desc" }, take: 200 });
  return list.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), user: l.user?.name ?? "Khách / hệ thống", action: l.action, summary: l.summary }));
}

/** Giấy tờ xe, GPLX hết hạn hoặc còn dưới 30 ngày. */
export async function expiring(orgId: number) {
  const limit = dbDate(addDays(vnDate(), DOC_WARN_DAYS));
  const vs = await prisma.vehicle.findMany({
    where: { orgId, status: { not: "RETIRED" }, OR: [{ registrationExpiry: { lte: limit } }, { insuranceExpiry: { lte: limit } }, { badgeExpiry: { lte: limit } }] },
  });
  const out: { kind: "vehicle" | "driver"; id: number; name: string; doc: string; date: string }[] = [];
  for (const v of vs) {
    for (const [k, doc] of [["registrationExpiry", "Đăng kiểm"], ["insuranceExpiry", "Bảo hiểm"], ["badgeExpiry", "Phù hiệu"]] as const) {
      const d = v[k];
      if (d && d <= limit) out.push({ kind: "vehicle", id: v.id, name: v.plate, doc, date: dateStr(d) });
    }
  }
  const ds = await prisma.user.findMany({ where: { orgId, active: true, roles: { has: "DRIVER" }, licenseExpiry: { lte: limit } } });
  for (const d of ds) out.push({ kind: "driver", id: d.id, name: d.name, doc: "Giấy phép lái xe", date: dateStr(d.licenseExpiry!) });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
