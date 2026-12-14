export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method, credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Lỗi ${res.status}`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => call<T>("GET", url),
  post: <T>(url: string, body?: unknown) => call<T>("POST", url, body ?? {}),
  put: <T>(url: string, body: unknown) => call<T>("PUT", url, body),
  patch: <T>(url: string, body: unknown) => call<T>("PATCH", url, body),
  del: <T>(url: string) => call<T>("DELETE", url),
};

export type Role = "OWNER" | "AGENT" | "DRIVER" | "PARTNER";
export type Perm = "fleet" | "dispatch" | "tickets" | "finance" | "expenses" | "staff" | "settings" | "partners";
/** crew: vào được app tài xế; staff: vào được khu vực quản lý (có thể cả hai); partner: tài khoản cộng tác viên, chỉ vào /ctv. */
export type Me = { id: number; name: string; phone: string; roles: Role[]; roleLabel: string; crew: boolean; staff: boolean; partner: boolean; perms: Perm[]; org: { id: number; name: string; publicSlug: string } };

/** Trang đầu của từng loại tài khoản. */
export const homeOf = (me: Me) => (me.staff ? (officePhone(me) ? "/m" : "/") : me.crew ? "/driver" : me.partner ? "/ctv" : "/login");

/** Màn hình hẹp kiểu điện thoại dọc (dưới 768px). Điện thoại xoay ngang, iPad là màn rộng. */
export const PHONE_QUERY = "(max-width: 767px)";
export const isNarrow = () => typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;

/**
 * Văn phòng, phòng vé (không phải chủ xe) trên màn hẹp dùng app bán vé điện thoại /m; màn rộng dùng bản đầy đủ.
 * Tự đổi theo bề rộng màn hình (xoay máy, kéo cửa sổ), không có nút chọn.
 */
export const officePhone = (me: Me, narrow = isNarrow()) => me.perms.includes("tickets") && !me.roles.includes("OWNER") && narrow;
