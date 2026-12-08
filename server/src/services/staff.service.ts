import bcrypt from "bcryptjs";
import type { Role, User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { checkRoles, rolesLabel, ROLES, STAFF_ROLES } from "../lib/roles.js";
import { dateSchema, dateStr, dbDate } from "../lib/time.js";
import { normalizePhone, personName } from "../lib/util.js";

const phone = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) ctx.addIssue({ code: "custom", message: "Số điện thoại không đúng" });
  return p ?? "";
});

export const staffInput = z.object({
  name: z.string().trim().min(2, "Nhập họ tên"),
  phone,
  roles: z.array(z.enum(STAFF_ROLES as [Role, ...Role[]])).transform((rs, ctx) => {
    const r = checkRoles(rs);
    if (typeof r === "string") ctx.addIssue({ code: "custom", message: r });
    return typeof r === "string" ? rs : r;
  }),
  password: z.string().min(6, "Mật khẩu ít nhất 6 ký tự").optional(),
  licenseNo: z.string().trim().max(30).nullish(),
  licenseClass: z.string().trim().max(10).nullish(),
  licenseExpiry: dateSchema.nullish(),
  tripPay: z.number().int().min(0).default(0),
  active: z.boolean().optional(),
});
export const staffPatch = staffInput.partial();

const view = (u: User) => ({
  id: u.id, name: u.name, phone: u.phone, roles: u.roles, roleLabel: rolesLabel(u.roles), active: u.active,
  licenseNo: u.licenseNo, licenseClass: u.licenseClass, licenseExpiry: u.licenseExpiry ? dateStr(u.licenseExpiry) : null, tripPay: u.tripPay,
});

export async function list(orgId: number) {
  const users = await prisma.user.findMany({ where: { orgId, NOT: { roles: { has: "PARTNER" } } }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  const rank = (u: User) => Math.min(...u.roles.map((r) => ROLES.indexOf(r)));
  return users.sort((a, b) => Number(b.active) - Number(a.active) || rank(a) - rank(b) || a.name.localeCompare(b.name, "vi")).map(view);
}

/** Tài xế, phụ xe đang làm (để chọn khi điều xe). */
export async function crewOptions(orgId: number) {
  const users = await prisma.user.findMany({ where: { orgId, active: true, roles: { hasSome: ["DRIVER", "ASSISTANT"] } }, orderBy: { name: "asc" } });
  return users.map(view);
}

export async function create(actor: User, input: z.infer<typeof staffInput>) {
  if (!input.password) throw new HttpError(400, "Nhập mật khẩu ban đầu cho nhân viên");
  if (await prisma.user.findUnique({ where: { phone: input.phone } })) throw new HttpError(409, "Số điện thoại này đã có tài khoản");
  const u = await prisma.user.create({
    data: {
      orgId: actor.orgId, name: personName(input.name), phone: input.phone, roles: input.roles, passwordHash: await bcrypt.hash(input.password, 10),
      licenseNo: input.licenseNo ?? null, licenseClass: input.licenseClass ?? null, licenseExpiry: input.licenseExpiry ? dbDate(input.licenseExpiry) : null, tripPay: input.tripPay,
    },
  });
  await audit(actor.orgId, actor.id, "staff.create", `Thêm nhân viên ${u.name} (${rolesLabel(u.roles).toLowerCase()})`);
  return view(u);
}

const sameRoles = (a: Role[], b: Role[]) => a.length === b.length && a.every((r) => b.includes(r));

/** Không tự khóa, tự đổi vai trò của mình; luôn còn ít nhất một chủ nhà xe đang hoạt động. */
export async function update(actor: User, id: number, input: z.infer<typeof staffPatch>) {
  const u = await prisma.user.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  const rolesChanged = !!input.roles && !sameRoles(input.roles, u.roles);
  if (id === actor.id && (input.active === false || rolesChanged)) throw new HttpError(400, "Không tự khóa hoặc đổi vai trò của chính mình");
  if (u.roles.includes("OWNER") && (input.active === false || (input.roles && !input.roles.includes("OWNER")))) {
    const owners = await prisma.user.count({ where: { orgId: actor.orgId, roles: { has: "OWNER" }, active: true } });
    if (owners <= 1) throw new HttpError(400, "Nhà xe phải còn ít nhất một chủ nhà xe");
  }
  if (input.phone && input.phone !== u.phone && (await prisma.user.findUnique({ where: { phone: input.phone } }))) throw new HttpError(409, "Số điện thoại này đã có tài khoản");
  const after = await prisma.user.update({
    where: { id },
    data: {
      name: input.name ? personName(input.name) : undefined, phone: input.phone, roles: input.roles, active: input.active,
      passwordHash: input.password ? await bcrypt.hash(input.password, 10) : undefined,
      licenseNo: input.licenseNo, licenseClass: input.licenseClass, tripPay: input.tripPay,
      licenseExpiry: input.licenseExpiry === undefined ? undefined : input.licenseExpiry ? dbDate(input.licenseExpiry) : null,
    },
  });
  await audit(actor.orgId, actor.id, "staff.update", `Sửa nhân viên ${after.name}${input.active === false ? " (khóa)" : input.active ? " (mở khóa)" : ""}${rolesChanged ? `, vai trò ${rolesLabel(after.roles).toLowerCase()}` : ""}${input.password ? ", đặt lại mật khẩu" : ""}`);
  return view(after);
}
