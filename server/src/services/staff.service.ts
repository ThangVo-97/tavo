import bcrypt from "bcryptjs";
import type { User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { ROLE_LABEL } from "../lib/roles.js";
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
  role: z.enum(["OWNER", "DISPATCHER", "AGENT", "ACCOUNTANT", "DRIVER", "ASSISTANT"]),
  password: z.string().min(6, "Mật khẩu ít nhất 6 ký tự").optional(),
  licenseNo: z.string().trim().max(30).nullish(),
  licenseClass: z.string().trim().max(10).nullish(),
  licenseExpiry: dateSchema.nullish(),
  tripPay: z.number().int().min(0).default(0),
  active: z.boolean().optional(),
});
export const staffPatch = staffInput.partial();

const view = (u: User) => ({
  id: u.id, name: u.name, phone: u.phone, role: u.role, roleLabel: ROLE_LABEL[u.role], active: u.active,
  licenseNo: u.licenseNo, licenseClass: u.licenseClass, licenseExpiry: u.licenseExpiry ? dateStr(u.licenseExpiry) : null, tripPay: u.tripPay,
});

export async function list(orgId: number) {
  const users = await prisma.user.findMany({ where: { orgId }, orderBy: [{ active: "desc" }, { role: "asc" }, { name: "asc" }] });
  return users.map(view);
}

/** Tài xế, phụ xe đang làm (để chọn khi điều xe). */
export async function crewOptions(orgId: number) {
  const users = await prisma.user.findMany({ where: { orgId, active: true, role: { in: ["DRIVER", "ASSISTANT"] } }, orderBy: { name: "asc" } });
  return users.map(view);
}

export async function create(actor: User, input: z.infer<typeof staffInput>) {
  if (!input.password) throw new HttpError(400, "Nhập mật khẩu ban đầu cho nhân viên");
  if (await prisma.user.findUnique({ where: { phone: input.phone } })) throw new HttpError(409, "Số điện thoại này đã có tài khoản");
  const u = await prisma.user.create({
    data: {
      orgId: actor.orgId, name: personName(input.name), phone: input.phone, role: input.role, passwordHash: await bcrypt.hash(input.password, 10),
      licenseNo: input.licenseNo ?? null, licenseClass: input.licenseClass ?? null, licenseExpiry: input.licenseExpiry ? dbDate(input.licenseExpiry) : null, tripPay: input.tripPay,
    },
  });
  await audit(actor.orgId, actor.id, "staff.create", `Thêm ${ROLE_LABEL[u.role].toLowerCase()} ${u.name}`);
  return view(u);
}

/** Không tự khóa, tự hạ quyền mình; luôn còn ít nhất một chủ nhà xe đang hoạt động. */
export async function update(actor: User, id: number, input: z.infer<typeof staffPatch>) {
  const u = await prisma.user.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  if (id === actor.id && (input.active === false || (input.role && input.role !== u.role))) throw new HttpError(400, "Không tự khóa hoặc đổi vai trò của chính mình");
  if (u.role === "OWNER" && (input.active === false || (input.role && input.role !== "OWNER"))) {
    const owners = await prisma.user.count({ where: { orgId: actor.orgId, role: "OWNER", active: true } });
    if (owners <= 1) throw new HttpError(400, "Nhà xe phải còn ít nhất một chủ nhà xe");
  }
  if (input.phone && input.phone !== u.phone && (await prisma.user.findUnique({ where: { phone: input.phone } }))) throw new HttpError(409, "Số điện thoại này đã có tài khoản");
  const after = await prisma.user.update({
    where: { id },
    data: {
      name: input.name ? personName(input.name) : undefined, phone: input.phone, role: input.role, active: input.active,
      passwordHash: input.password ? await bcrypt.hash(input.password, 10) : undefined,
      licenseNo: input.licenseNo, licenseClass: input.licenseClass, tripPay: input.tripPay,
      licenseExpiry: input.licenseExpiry === undefined ? undefined : input.licenseExpiry ? dbDate(input.licenseExpiry) : null,
    },
  });
  await audit(actor.orgId, actor.id, "staff.update", `Sửa nhân viên ${after.name}${input.active === false ? " (khóa)" : input.active ? " (mở khóa)" : ""}${input.password ? ", đặt lại mật khẩu" : ""}`);
  return view(after);
}
