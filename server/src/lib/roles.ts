import type { Role } from "@prisma/client";

/** Việc được làm trong khu vực quản lý. Tài xế, phụ xe không vào khu vực này mà dùng app tài xế. */
export type Perm = "fleet" | "dispatch" | "tickets" | "finance" | "expenses" | "staff" | "settings";

const ALL: Perm[] = ["fleet", "dispatch", "tickets", "finance", "expenses", "staff", "settings"];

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

export const isCrew = (r: Role) => r === "DRIVER" || r === "ASSISTANT";
export const can = (r: Role, p: Perm) => ROLE_PERMS[r].includes(p);
