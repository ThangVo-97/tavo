import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { addDays, today } from "../lib/format";

/** `full`: khối chờ lấp lánh thay cho cả vùng nội dung; không thì vòng xoay nhỏ. */
export function Spinner({ full }: { full?: boolean }) {
  if (full) {
    return (
      <div className="space-y-3 py-2" role="status" aria-label="Đang tải">
        <div className="skeleton h-20" />
        <div className="grid grid-cols-2 gap-3"><div className="skeleton h-28" /><div className="skeleton h-28" /></div>
        <div className="skeleton h-40" />
      </div>
    );
  }
  return <span className="inline-block size-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" role="status" aria-label="Đang tải" />;
}

/** Số chạy từ giá trị cũ lên giá trị mới (tắt khi người dùng không muốn chuyển động). */
export function CountUp({ value, format = (n: number) => n.toLocaleString("vi-VN") }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    if (start === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 800);
      const v = Math.round(start + (value - start) * (1 - (1 - k) ** 3));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}

export function ErrorBox({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : "Có lỗi, thử lại sau";
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{msg}</div>;
}

export function Empty({ icon = "board", children }: { icon?: IconName; children: ReactNode }) {
  return (
    <div className="card flex animate-fade-up flex-col items-center gap-3 px-6 py-12 text-center text-sm text-slate-500">
      <span className="icon-chip size-14 animate-float bg-brand-50 text-brand-400"><Icon name={icon} className="size-7" /></span>
      <div className="max-w-md">{children}</div>
    </div>
  );
}

export function PageTitle({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "ok" | "warn" | "bad"; icon?: IconName }) {
  const color = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-accent-800" : tone === "ok" ? "text-ok-700" : "text-slate-900";
  const chip = tone === "bad" ? "bg-red-50 text-red-600" : tone === "warn" ? "bg-accent-100 text-accent-800" : "bg-brand-50 text-brand-600";
  return (
    <div className="card card-hover relative min-w-0 overflow-hidden p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-medium text-slate-500">{label}</div>
        {icon && <span className={`icon-chip -mr-1 -mt-1 ${chip}`}><Icon name={icon} className="size-4.5" /></span>}
      </div>
      <div className={`mt-1 truncate text-xl font-bold tracking-tight tabular-nums sm:text-3xl ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  // vẽ thẳng vào body: nằm trên mọi thứ (thanh tab điện thoại, vùng nội dung có stacking context riêng cho hiệu ứng chuyển trang)
  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className={`flex max-h-[92dvh] w-full animate-sheet-up flex-col rounded-t-3xl bg-white shadow-2xl sm:animate-scale-in sm:rounded-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 transition hover:rotate-90 hover:bg-slate-100" aria-label="Đóng"><Icon name="x" /></button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- thông báo nhỏ ----------
type Toast = { id: number; text: string; kind: "ok" | "error" };
const ToastCtx = createContext<(text: string, kind?: "ok" | "error") => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = ++n.current;
    setList((l) => [...l, { id, text, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === "error" ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--toast-lift,0px))] z-[60] flex flex-col items-center gap-2 px-4">
        {list.map((t) => (
          <div key={t.id} role="status" className={`pointer-events-auto flex max-w-md animate-toast-in items-center gap-2 rounded-xl px-4 py-2.5 text-sm text-white shadow-lift ${t.kind === "error" ? "bg-red-700" : "bg-slate-900"}`}>
            <Icon name={t.kind === "error" ? "alert" : "check"} className="size-4 shrink-0" />{t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Chọn ngày: lùi / tới một ngày, ô chọn ngày, nút Hôm nay. */
export function DateNav({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-ghost px-2" onClick={() => onChange(addDays(value, -1))} aria-label="Ngày trước"><Icon name="left" /></button>
      <input type="date" className="input w-auto" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label="Ngày" />
      <button type="button" className="btn-ghost px-2" onClick={() => onChange(addDays(value, 1))} aria-label="Ngày sau"><Icon name="right" /></button>
      {value !== today() && <button type="button" className="btn-ghost" onClick={() => onChange(today())}>Hôm nay</button>}
    </div>
  );
}

/** Tab dạng nút liền nhau. */
export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={`pressable rounded-lg px-3 py-1.5 text-sm font-medium ${value === o.value ? "bg-white text-brand-800 shadow-card" : "text-slate-600 hover:text-slate-900"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
