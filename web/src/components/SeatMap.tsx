import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { fmtPhone } from "../lib/format";

export type SeatState = "free" | "hold" | "booked" | "paid" | "taken";
/** `tip`: các dòng hiện khi rê chuột vào ghế (tên khách, SĐT, điểm đón…). */
export type SeatCell = { code: string; floor: number; row: number; col: number; state: SeatState; sub?: string; phone?: string; boarded?: boolean; tip?: string[] };

const TONE: Record<SeatState, string> = {
  free: "bg-seat-free border-slate-300 text-slate-700 hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lift",
  hold: "bg-seat-hold border-accent-400 text-accent-800",
  booked: "bg-seat-booked border-sky-300 text-sky-900",
  paid: "bg-seat-paid border-ok-200 text-ok-800",
  taken: "bg-slate-100 border-slate-200 text-slate-400",
};
/** màu ô vuông nhỏ trong chú thích và thanh tổng hợp */
const DOT: Record<SeatState | "picked", string> = {
  free: "bg-white ring-1 ring-slate-300 ring-inset", hold: "bg-accent-400", booked: "bg-sky-400", paid: "bg-ok-500", taken: "bg-slate-300", picked: "bg-brand-500",
};
export const SEAT_LEGEND: { state: SeatState; label: string }[] = [
  { state: "free", label: "Trống" }, { state: "hold", label: "Giữ chỗ online" }, { state: "booked", label: "Đã đặt, chưa thu" }, { state: "paid", label: "Đã thu tiền" },
];

/** md: ghế lớn dần theo màn hình (bán vé, khách đặt); iPad nhỏ lại chút cho hai tầng nằm cạnh nhau bên danh sách chuyến. sm: xem trước trong card nhỏ, hộp thoại. */
const SIZE = {
  md: "gap-4 sm:gap-8 [--seat:3.4rem] [--seat-h:4rem] sm:[--seat:4.75rem] sm:[--seat-h:5.25rem] md:gap-6 md:[--seat:4.25rem] md:[--seat-h:4.75rem] xl:gap-8 xl:[--seat:5.5rem] xl:[--seat-h:5.5rem]",
  sm: "gap-3 [--seat:2.9rem] [--seat-h:2.9rem]",
} as const;

/**
 * Sơ đồ ghế vẽ như thân xe nhìn từ trên xuống: mỗi tầng một thân xe, đầu xe ở trên (kính lái; tầng dưới có vô lăng, cửa lên), cuối xe ở dưới.
 * Ghế đang chọn tô màu chính. `onSeat` bấm vào ghế (ghế "taken" không bấm được).
 * Hai tầng đặt cạnh nhau; cột co lại cho vừa điện thoại 390px.
 */
export function SeatMap({ floors, rows, cols, seats, selected, onSeat, highlight, size = "md" }: {
  floors: number; rows: number; cols: number; seats: SeatCell[]; selected?: Set<string>; onSeat?: (s: SeatCell) => void; highlight?: Set<string>; size?: keyof typeof SIZE;
}) {
  const at = new Map(seats.map((s) => [`${s.floor}-${s.row}-${s.col}`, s]));
  const small = size === "sm";
  const icon = small ? "size-4" : "size-5 sm:size-6";
  let n = 0; // thứ tự ghế, để ghế hiện lần lượt
  return (
    <div className={`flex flex-wrap items-start justify-center ${SIZE[size]}`}>
      {Array.from({ length: floors }, (_, f) => {
        const mine = seats.filter((s) => s.floor === f + 1);
        const free = mine.filter((s) => s.state === "free" && !selected?.has(s.code)).length;
        return (
          <div key={f} className="animate-scale-in" style={{ animationDelay: `${f * 90}ms` }}>
            <div className="mb-2 flex items-baseline justify-between gap-2 px-1 text-xs">
              <span className="font-semibold text-slate-700">{floors > 1 ? `Tầng ${f === 0 ? "dưới" : "trên"}` : "Sơ đồ ghế"}</span>
              <span className="text-slate-500">còn <b className="tabular-nums text-slate-700">{free}</b>/{mine.length}</span>
            </div>
            {/* thân xe */}
            <div className={`relative rounded-[1.75rem] border-2 border-slate-300 bg-slate-50 shadow-card ${small ? "px-2 pt-2 pb-3" : "px-2 pt-2 pb-4 sm:px-3.5 sm:pt-3 sm:pb-5"}`}>
              {/* gương chiếu hậu */}
              <span className="absolute top-7 -left-2 h-7 w-1.5 rounded-full bg-slate-300" aria-hidden />
              <span className="absolute top-7 -right-2 h-7 w-1.5 rounded-full bg-slate-300" aria-hidden />
              {/* đầu xe: kính lái, vô lăng, cửa */}
              <div className="mx-3 mb-1 h-1.5 rounded-full bg-slate-300/70" aria-hidden />
              <div className={`mb-2 flex items-center justify-between px-1 text-slate-400 ${small ? "h-6" : "h-7 sm:h-9"}`}>
                {f === 0 ? (
                  <>
                    <span className="flex items-center gap-1 text-xs font-medium" title="Ghế tài xế"><Icon name="wheel" className={icon} />{!small && <span className="hidden sm:inline">Tài xế</span>}</span>
                    <span className="flex items-center gap-1 text-xs font-medium" title="Cửa lên xe">{!small && <span className="hidden sm:inline">Cửa</span>}<Icon name="door" className={icon} /></span>
                  </>
                ) : null /* tầng trên: để trống, giữ cùng chiều cao để ghế hai tầng thẳng hàng */}
              </div>
              <div className={`grid ${small ? "gap-x-2 gap-y-1.5" : "gap-x-2 gap-y-1.5 sm:gap-x-4 sm:gap-y-2.5"}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, var(--seat)))` }}>
                {Array.from({ length: rows * cols }, (_, i) => {
                  const s = at.get(`${f + 1}-${Math.floor(i / cols)}-${i % cols}`);
                  if (!s) return <div key={i} className="h-(--seat-h)" />;
                  return <Seat key={i} s={s} order={n++} small={small} picked={!!selected?.has(s.code)} lit={!!highlight?.has(s.code)} onSeat={onSeat} />;
                })}
              </div>
              {/* cuối xe */}
              <div className="mx-6 mt-3 h-1 rounded-full bg-slate-200" aria-hidden />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Seat({ s, order, small, picked, lit, onSeat }: { s: SeatCell; order: number; small: boolean; picked: boolean; lit: boolean; onSeat?: (s: SeatCell) => void }) {
  const label = SEAT_LEGEND.find((l) => l.state === s.state)?.label;
  const mark = picked || s.state === "paid" ? "check" : s.state === "hold" ? "clock" : null;
  // ghế vừa có người (bán xong, hoặc máy khác vừa bán): lật như tấm thẻ sang màu mới, dấu tích bật vào sau
  const [last, setLast] = useState(s.state);
  const [flips, setFlips] = useState(0);
  if (last !== s.state) {
    setLast(s.state);
    if (s.state !== "free") setFlips((n) => n + 1);
  }
  return (
    <div className="group relative animate-scale-in" style={{ animationDelay: `${120 + order * 12}ms` }}>
      <button
        key={flips} type="button" disabled={!onSeat || s.state === "taken"} onClick={() => onSeat?.(s)}
        aria-pressed={picked} aria-label={`Ghế ${s.code}${s.state !== "free" ? `, ${label ?? "đã có người"}` : ""}${s.sub ? `, ${s.sub}` : ""}`}
        className={`pressable relative flex h-(--seat-h) w-full flex-col items-center justify-center overflow-hidden rounded-xl border-[1.5px] pt-1.5 leading-tight font-semibold disabled:cursor-default ${flips ? "animate-seat-flip" : ""}
          ${small ? "text-[11px]" : "text-xs sm:text-sm"}
          ${picked ? "animate-pop border-brand-600 bg-seat-picked text-white shadow-glow" : TONE[s.state]}
          ${lit ? "ring-2 ring-accent-400 ring-offset-2" : ""}`}
      >
        {/* gối nằm */}
        <span className={`absolute top-1 left-2 rounded-md ${mark && !small ? "right-2 sm:right-6" : "right-2"} ${small ? "h-1.5" : "h-1.5 sm:h-2.5"} ${picked ? "bg-white/35" : "bg-current opacity-12"}`} aria-hidden />
        <span>{s.code}</span>
        {s.sub && !small && <span className="w-full truncate px-1 text-[10px] font-medium sm:text-xs">{s.sub}</span>}
        {/* điện thoại hẹp: 4 số cuối; màn rộng: đủ số */}
        {s.phone && !small && (
          <span className="w-full truncate px-1 text-[9px] font-normal tabular-nums opacity-75 sm:text-[11px]">
            <span className="sm:hidden">…{s.phone.slice(-4)}</span><span className="hidden xl:inline">{fmtPhone(s.phone)}</span><span className="hidden sm:inline xl:hidden">{s.phone}</span>
          </span>
        )}
        {mark && !small && (
          <span className={`absolute top-0.5 right-1 hidden size-4 items-center justify-center rounded-full sm:flex ${picked ? "bg-white text-brand-600" : s.state === "paid" ? `bg-ok-500 text-white ${flips ? "animate-check-in [animation-delay:380ms]" : ""}` : "animate-pulse-ring bg-accent-400 text-white"}`} aria-hidden>
            <Icon name={mark} className="size-3" />
          </span>
        )}
      </button>
      {s.boarded && <span className="absolute -top-1 -right-1 z-[1] size-3.5 rounded-full border-2 border-white bg-ok-500" title="Đã lên xe" />}
      {s.tip && s.tip.length > 0 && (
        <div role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-max max-w-52 -translate-x-1/2 animate-fade-in rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-lift group-hover:block">
          <div className="font-semibold">Ghế {s.code}{label ? ` · ${label}` : ""}</div>
          {s.tip.map((t, i) => <div key={i} className="text-slate-300">{t}</div>)}
          {s.boarded && <div className="text-ok-200">Đã lên xe</div>}
          <span className="absolute top-full left-1/2 -mt-1 size-2 -translate-x-1/2 rotate-45 bg-slate-900" aria-hidden />
        </div>
      )}
    </div>
  );
}

/** Thanh tổng hợp ghế theo trạng thái: một vạch chia màu và số đếm từng loại. */
export function SeatSummary({ seats, picked = 0 }: { seats: SeatCell[]; picked?: number }) {
  const count = (st: SeatState) => seats.filter((s) => s.state === st).length;
  const parts: { key: SeatState | "picked"; label: string; n: number }[] = [
    { key: "paid", label: "Đã thu tiền", n: count("paid") },
    { key: "booked", label: "Đã đặt, chưa thu", n: count("booked") },
    { key: "hold", label: "Giữ chỗ online", n: count("hold") },
    { key: "picked", label: "Đang chọn", n: picked },
    { key: "free", label: "Trống", n: count("free") - picked },
  ];
  const total = seats.length || 1;
  return (
    <div className="space-y-2">
      <div className="flex h-2.5 gap-px overflow-hidden rounded-full bg-slate-100" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(", ")}>
        {parts.filter((p) => p.n > 0 && p.key !== "free").map((p) => (
          <div key={p.key} className={`h-full origin-left animate-grow-x transition-[width] duration-500 ${DOT[p.key]}`} style={{ width: `${(p.n / total) * 100}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${DOT[p.key]}`} />{p.label} <b className="tabular-nums text-slate-900">{p.n}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export function SeatLegend({ extra }: { extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      {SEAT_LEGEND.map((l) => (
        <span key={l.state} className="inline-flex items-center gap-1.5"><span className={`size-3 rounded-sm ${DOT[l.state]}`} />{l.label}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className={`size-3 rounded-sm ${DOT.picked}`} />Đang chọn</span>
      {extra}
    </div>
  );
}
