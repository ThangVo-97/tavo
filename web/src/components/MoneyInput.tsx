/** Ô nhập tiền: gõ số, tự chấm hàng nghìn. Giá trị là số đồng. */
export function MoneyInput({ value, onChange, id, ...rest }: { value: number | ""; onChange: (n: number | "") => void; id?: string; "aria-label"?: string; required?: boolean }) {
  return (
    <div className="relative">
      <input
        id={id} inputMode="numeric" className="input pr-7 text-right tabular-nums" {...rest}
        value={value === "" ? "" : value.toLocaleString("vi-VN")}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "");
          onChange(d === "" ? "" : Math.min(Number(d), 9_999_999_999));
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">đ</span>
    </div>
  );
}
