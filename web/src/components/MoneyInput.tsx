/**
 * Ô nhập tiền: gõ số, tự chấm hàng nghìn. Giá trị là số đồng.
 * `thousands`: chỉ gõ số nghìn, ".000" hiện sẵn phía sau (gõ 480 là 480.000đ). Dùng cho giá vé.
 */
export function MoneyInput({ value, onChange, id, thousands, ...rest }: {
  value: number | ""; onChange: (n: number | "") => void; id?: string; thousands?: boolean; "aria-label"?: string; required?: boolean;
}) {
  const unit = thousands ? 1000 : 1;
  return (
    <div className="relative">
      <input
        id={id} inputMode="numeric" className={`input text-right tabular-nums ${thousands ? "pr-13" : "pr-7"}`} {...rest}
        value={value === "" ? "" : Math.round(value / unit).toLocaleString("vi-VN")}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "");
          onChange(d === "" ? "" : Math.min(Number(d) * unit, 9_999_999_999));
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400 tabular-nums">{thousands ? ".000 đ" : "đ"}</span>
    </div>
  );
}
