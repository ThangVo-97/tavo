import { z } from "zod";

/**
 * Giờ Việt Nam (UTC+7, không đổi giờ mùa hè). Ngày lưu ở cột @db.Date là nửa đêm UTC của ngày đó;
 * giờ xuất bến lưu thời điểm thật (timestamptz).
 */
const VN_MS = 7 * 3_600_000;

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải có dạng 2027-01-31");
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ phải có dạng 07:30");

/** Ngày (theo giờ VN) của một thời điểm, dạng "2027-01-31". */
export const vnDate = (d: Date = new Date()) => new Date(d.getTime() + VN_MS).toISOString().slice(0, 10);
/** Giờ:phút (theo giờ VN) của một thời điểm. */
export const vnTime = (d: Date) => new Date(d.getTime() + VN_MS).toISOString().slice(11, 16);
/** Thời điểm ứng với ngày + giờ theo giờ VN. */
export const atVn = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`);
/** Giá trị cho cột @db.Date. */
export const dbDate = (s: string) => new Date(`${s}T00:00:00Z`);
/** Đọc cột @db.Date ra chuỗi. */
export const dateStr = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(s: string, n: number) {
  const d = dbDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return dateStr(d);
}
/** Thứ trong tuần: 1 = thứ hai … 7 = chủ nhật. */
export function isoWeekday(s: string) {
  const w = dbDate(s).getUTCDay();
  return w === 0 ? 7 : w;
}
/** Số ngày từ hôm nay (giờ VN) tới ngày s; âm là đã qua. */
export const daysFromToday = (s: string, today = vnDate()) => Math.round((dbDate(s).getTime() - dbDate(today).getTime()) / 86_400_000);
/** Khoảng một tháng "2027-01": [ngày đầu, ngày cuối]. */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, "0")}`];
}
