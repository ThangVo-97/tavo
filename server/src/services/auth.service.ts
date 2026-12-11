import bcrypt from "bcryptjs";
import type { User } from "@prisma/client";
import { z } from "zod";
import { HttpError, prisma } from "../lib/db.js";
import { isCrew, isPartner, isStaff, permsOf, rolesLabel } from "../lib/roles.js";
import { failLimiter, normalizePhone } from "../lib/util.js";

export const loginInput = z.object({ phone: z.string().trim(), password: z.string().min(1) });
export const passwordInput = z.object({ current: z.string().min(1), next: z.string().min(6, "Mật khẩu mới ít nhất 6 ký tự") });

const loginFails = failLimiter(10, 15 * 60_000);

/** Đăng nhập bằng SĐT + mật khẩu. Sai quá 10 lần trong 15 phút (theo SĐT) thì tạm khóa. */
export async function login(input: z.infer<typeof loginInput>) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new HttpError(400, "Số điện thoại không đúng");
  if (loginFails.blocked(phone)) throw new HttpError(429, "Sai quá nhiều lần, thử lại sau 15 phút");
  const u = await prisma.user.findUnique({ where: { phone } });
  if (!u || !(await bcrypt.compare(input.password, u.passwordHash))) {
    loginFails.fail(phone);
    throw new HttpError(401, "Sai số điện thoại hoặc mật khẩu");
  }
  loginFails.reset(phone);
  if (!u.active) throw new HttpError(403, "Tài khoản đã bị khóa, liên hệ chủ nhà xe");
  return u;
}

export async function me(u: User) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: u.orgId } });
  return {
    id: u.id, name: u.name, phone: u.phone, roles: u.roles, roleLabel: rolesLabel(u.roles),
    crew: isCrew(u.roles), staff: isStaff(u.roles), partner: isPartner(u.roles), perms: permsOf(u.roles),
    org: { id: org.id, name: org.name, publicSlug: org.publicSlug },
  };
}

export async function changePassword(u: User, input: z.infer<typeof passwordInput>) {
  if (!(await bcrypt.compare(input.current, u.passwordHash))) throw new HttpError(400, "Mật khẩu hiện tại không đúng");
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(input.next, 10) } });
  return { ok: true };
}
