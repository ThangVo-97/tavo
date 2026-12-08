import { useId } from "react";
import type { Salutation } from "../lib/format";

const OPTIONS: { v: Salutation; label: string }[] = [{ v: "ANH", label: "Anh" }, { v: "CHI", label: "Chị" }];

/**
 * Ô tên khách: nút chọn xưng hô Anh / Chị nằm ngay đầu ô, cùng một khung với ô gõ tên.
 * Xưng hô bắt buộc (radio required: trình duyệt tự nhắc khi chưa chọn).
 */
export function NameField({ label, name, onName, salutation, onSalutation, autoComplete, autoFocus }: {
  label: string; name: string; onName: (v: string) => void; salutation: Salutation | null; onSalutation: (v: Salutation) => void; autoComplete?: string; autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="input-group">
        <div role="radiogroup" aria-label="Xưng hô" className="flex shrink-0 gap-0.5 py-1 pl-1">
          {OPTIONS.map((o) => {
            const on = salutation === o.v;
            return (
              <label key={o.v} className={`relative flex min-h-8 cursor-pointer items-center rounded-lg px-2.5 text-sm font-medium transition duration-200 has-focus-visible:ring-2 has-focus-visible:ring-brand-300
                ${on ? "bg-brand-500 text-white shadow-glow" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}>
                <input type="radio" name={`${id}-sal`} value={o.v} checked={on} onChange={() => onSalutation(o.v)} required className="absolute inset-0 cursor-pointer opacity-0" />
                {o.label}
              </label>
            );
          })}
        </div>
        <span className="h-5 w-px shrink-0 bg-slate-200" aria-hidden />
        <input id={id} value={name} onChange={(e) => onName(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} placeholder="Họ tên" required />
      </div>
    </div>
  );
}
