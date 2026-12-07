import { unaccent } from "./util.js";

/**
 * Mã VietQR chuyển khoản (chuẩn EMVCo của NAPAS 247): app ngân hàng nào ở Việt Nam cũng quét được,
 * điền sẵn ngân hàng, số tài khoản, số tiền, nội dung. Tạo ngay trong app, không gọi dịch vụ ngoài.
 */

/** Ngân hàng hay dùng (mã BIN của NAPAS). */
export const BANKS: { bin: string; name: string }[] = [
  { bin: "970436", name: "Vietcombank" }, { bin: "970415", name: "VietinBank" }, { bin: "970418", name: "BIDV" },
  { bin: "970405", name: "Agribank" }, { bin: "970407", name: "Techcombank" }, { bin: "970422", name: "MB Bank" },
  { bin: "970416", name: "ACB" }, { bin: "970432", name: "VPBank" }, { bin: "970423", name: "TPBank" },
  { bin: "970403", name: "Sacombank" }, { bin: "970441", name: "VIB" }, { bin: "970437", name: "HDBank" },
  { bin: "970443", name: "SHB" }, { bin: "970448", name: "OCB" }, { bin: "970426", name: "MSB" },
  { bin: "970440", name: "SeABank" }, { bin: "970449", name: "LPBank" }, { bin: "970431", name: "Eximbank" },
];
export const bankName = (bin: string) => BANKS.find((b) => b.bin === bin)?.name ?? bin;

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE (đa thức 0x1021, giá trị đầu 0xFFFF) theo chuẩn EMVCo. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(s, "utf8")) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Nội dung chuyển khoản: không dấu, chữ hoa, chỉ chữ và số (ngân hàng hay cắt ký tự lạ), tối đa 25 ký tự. */
export function transferMemo(...parts: (string | number)[]) {
  return unaccent(parts.join(" ")).toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 25).trim();
}

/** Chuỗi VietQR chuyển tiền tới tài khoản, kèm số tiền và nội dung. */
export function vietQrPayload(o: { bin: string; account: string; amount: number; memo: string }) {
  const merchant = tlv("00", "A000000727") + tlv("01", tlv("00", o.bin) + tlv("01", o.account)) + tlv("02", "QRIBFTTA");
  const body =
    tlv("00", "01") + tlv("01", "12") + tlv("38", merchant) + tlv("53", "704") +
    (o.amount > 0 ? tlv("54", String(Math.round(o.amount))) : "") + tlv("58", "VN") + tlv("62", tlv("08", o.memo)) + "6304";
  return body + crc16(body);
}
