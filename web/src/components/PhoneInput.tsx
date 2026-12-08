import type { InputHTMLAttributes } from "react";

/** Chỉ giữ chữ số; dán "+84 905 …" hoặc "84905…" thì đổi đầu số thành 0. */
export const phoneDigits = (raw: string) => {
  const s = raw.trim();
  const d = s.replace(/\D/g, "");
  return (s.startsWith("+84") || (d.startsWith("84") && d.length === 11) ? "0" + d.slice(2) : d).slice(0, 10);
};

/** Ô số điện thoại: chỉ nhập được số, tối đa 10 số, bắt đầu bằng 0 (trình duyệt nhắc khi sai). */
export function PhoneInput({ value, onChange, className = "input", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onChange: (v: string) => void }) {
  return (
    <input
      {...rest} className={`${className} tabular-nums`} type="tel" inputMode="numeric" pattern="0[0-9]{9}" title="Số điện thoại gồm 10 chữ số, bắt đầu bằng 0"
      value={value} onChange={(e) => onChange(phoneDigits(e.target.value))}
    />
  );
}
