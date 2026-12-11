import { randomInt } from "node:crypto";

/** Bỏ dấu tiếng Việt (để tìm kiếm, nội dung chuyển khoản). */
export const unaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");

/** SĐT Việt Nam về dạng 0xxxxxxxxx. Sai định dạng thì null. */
export function normalizePhone(raw: string): string | null {
  let s = raw.replace(/[\s.\-()]/g, "");
  if (s.startsWith("+84")) s = "0" + s.slice(3);
  else if (s.startsWith("84") && s.length === 11) s = "0" + s.slice(2);
  return /^0\d{9}$/.test(s) ? s : null;
}

/** Mã đặt vé 6 ký tự, bỏ chữ dễ nhầm (0/O, 1/I/L). */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const bookingCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/** Viết hoa chữ đầu mỗi từ (tên người). */
export const personName = (s: string) =>
  s.trim().replace(/\s+/g, " ").toLocaleLowerCase("vi").replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toLocaleUpperCase("vi"));

/** Giới hạn số lần trong một khoảng thời gian, theo khóa (IP…). Lưu trong bộ nhớ: đủ cho một máy chủ. */
export function rateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) return false;
    list.push(now);
    hits.set(key, list);
    return true;
  };
}

/** Đếm lần làm sai theo khóa (SĐT…): sai đủ `max` lần trong `windowMs` thì chặn; làm đúng thì xóa đếm. Lần đúng không bị tính. */
export function failLimiter(max: number, windowMs: number) {
  const fails = new Map<string, number[]>();
  const recent = (key: string) => (fails.get(key) ?? []).filter((t) => Date.now() - t < windowMs);
  return {
    blocked: (key: string) => recent(key).length >= max,
    fail: (key: string) => fails.set(key, [...recent(key), Date.now()]),
    reset: (key: string) => fails.delete(key),
  };
}
