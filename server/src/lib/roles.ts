import type { Role } from "@prisma/client";

/** Việc được làm trong khu vực quản lý. Tài xế, phụ xe dùng app tài xế; quyền ở đây đến từ các vai trò quản lý. */
export type Perm = "fleet" | "dispatch" | "tickets" | "finance" | "expenses" | "staff" | "settings";

const ALL: Perm[] = ["fleet", "dispatch", "tickets", "finance", "expenses", "staff", "settings"];

export const ROLES: Role[] = ["OWNER", "DISPATCHER", "AGENT", "ACCOUNTANT", "DRIVER", "ASSISTANT"];

export const ROLE_PERMS: Record<Role, Perm[]> = {
  OWNER: ALL,
  DISPATCHER: ["fleet", "dispatch", "tickets", "expenses"],
  AGENT: ["tickets"],
  ACCOUNTANT: ["finance", "expenses"],
  DRIVER: [],
  ASSISTANT: [],
};

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Chủ nhà xe",
  DISPATCHER: "Điều hành",
  AGENT: "Phòng vé",
  ACCOUNTANT: "Kế toán",
  DRIVER: "Tài xế",
  ASSISTANT: "Phụ xe",
};

export const PERM_LABEL: Record<Perm, string> = {
  fleet: "Quản lý xe, tuyến, lịch chạy",
  dispatch: "Điều xe",
  tickets: "Bán vé",
  finance: "Xem thu chi, lãi lỗ",
  expenses: "Ghi chi phí",
  staff: "Quản lý nhân viên",
  settings: "Cài đặt nhà xe",
};

const CREW: Role[] = ["DRIVER", "ASSISTANT"];

/** Sắp theo thứ tự cố định, bỏ trùng. */
export const sortRoles = (rs: Role[]) => ROLES.filter((r) => rs.includes(r));
/** Có vai trò tài xế hoặc phụ xe: vào được app tài xế. */
export const isCrew = (rs: Role[]) => rs.some((r) => CREW.includes(r));
/** Có ít nhất một vai trò quản lý: vào được khu vực quản lý. */
export const isStaff = (rs: Role[]) => rs.some((r) => !CREW.includes(r));
export const permsOf = (rs: Role[]): Perm[] => ALL.filter((p) => rs.some((r) => ROLE_PERMS[r].includes(p)));
export const can = (rs: Role[], p: Perm) => rs.some((r) => ROLE_PERMS[r].includes(p));
export const rolesLabel = (rs: Role[]) => sortRoles(rs).map((r) => ROLE_LABEL[r]).join(" · ");

/** Kiểm tra một bộ vai trò hợp lệ; trả về bộ đã chuẩn hóa hoặc thông báo lỗi. */
export function checkRoles(rs: Role[]): Role[] | string {
  const out = sortRoles(rs);
  if (!out.length) return "Chọn ít nhất một vai trò";
  if (out.includes("DRIVER") && out.includes("ASSISTANT")) return "Tài xế đã làm được phụ xe, chỉ chọn một trong hai";
  if (out.includes("OWNER") && out.some((r) => r !== "OWNER" && !CREW.includes(r))) return "Chủ nhà xe đã có toàn quyền quản lý, chỉ ghép thêm tài xế hoặc phụ xe";
  return out;
}
