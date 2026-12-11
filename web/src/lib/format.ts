/** Định dạng hiển thị. Không có dữ liệu thì hiện "--". */
export const EMPTY = "--";

export const money = (n: number | null | undefined) => (n === null || n === undefined ? EMPTY : `${n.toLocaleString("vi-VN")}đ`);
/** Tiền gọn: 1,2 tr, 850k */
export function moneyShort(n: number) {
  const a = Math.abs(n);
  if (a >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tỷ`;
  if (a >= 1_000_000) return `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  if (a >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** "2027-01-31" → "31/01/2027" */
export const fmtDate = (s: string | null | undefined) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : EMPTY);

const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
/** "2027-01-31" → "Chủ nhật, 31/01" */
export const fmtDay = (s: string) => `${WEEKDAY[new Date(`${s}T00:00:00Z`).getUTCDay()]}, ${s.slice(8, 10)}/${s.slice(5, 7)}`;

/** Thời điểm ISO → "14:05" (giờ Việt Nam) */
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

/** Hôm nay theo giờ Việt Nam, "2027-01-31" */
export const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
export function addDays(s: string, n: number) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysUntil = (s: string) => Math.round((new Date(`${s}T00:00:00Z`).getTime() - new Date(`${today()}T00:00:00Z`).getTime()) / 86_400_000);

export const minutesText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ""}` : `${m} phút`);

/** 0912345678 → 0912 345 678 */
export const fmtPhone = (p: string) => p.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3");

export const WEEKDAYS = [
  { v: 1, short: "T2" }, { v: 2, short: "T3" }, { v: 3, short: "T4" }, { v: 4, short: "T5" }, { v: 5, short: "T6" }, { v: 6, short: "T7" }, { v: 7, short: "CN" },
];
export function weekdaysText(ds: number[]) {
  if (ds.length === 7) return "Hằng ngày";
  return ds.map((d) => WEEKDAYS.find((w) => w.v === d)?.short).join(", ");
}

export type Salutation = "ANH" | "CHI";
/** Cách gọi khách: "anh Nam", "chị Mai" (tên gọi là chữ cuối). `full`: "Anh Nguyễn Văn Nam". Vé cũ chưa có xưng hô thì chỉ có tên. */
export function callName(s: Salutation | null | undefined, name: string, full = false) {
  const n = full ? name : name.trim().split(/\s+/).slice(-1)[0];
  if (!s) return n;
  const w = s === "ANH" ? "anh" : "chị";
  return `${full ? w[0].toUpperCase() + w.slice(1) : w} ${n}`;
}

/** Viết hoa chữ đầu mỗi tiếng, giống cách máy chủ lưu tên khách ("trần văn a" → "Trần Văn A"). */
export const personName = (s: string) =>
  s.trim().replace(/\s+/g, " ").toLocaleLowerCase("vi").replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toLocaleUpperCase("vi"));
