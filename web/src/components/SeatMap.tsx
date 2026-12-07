import type { ReactNode } from "react";

export type SeatState = "free" | "hold" | "booked" | "paid" | "taken";
export type SeatCell = { code: string; floor: number; row: number; col: number; state: SeatState; sub?: string; boarded?: boolean };

const TONE: Record<SeatState, string> = {
  free: "bg-seat-free border-slate-300 text-slate-700 hover:border-brand-500",
  hold: "bg-seat-hold border-accent-400 text-accent-800",
  booked: "bg-seat-booked border-sky-300 text-sky-900",
  paid: "bg-seat-paid border-brand-200 text-brand-900",
  taken: "bg-slate-200 border-slate-200 text-slate-400",
};
export const SEAT_LEGEND: { state: SeatState; label: string }[] = [
  { state: "free", label: "Trống" }, { state: "hold", label: "Giữ chỗ online" }, { state: "booked", label: "Đã đặt, chưa thu" }, { state: "paid", label: "Đã thu tiền" },
];

/**
 * Sơ đồ ghế theo tầng. Ghế đang chọn tô màu chính. `onSeat` bấm vào ghế (ghế "taken" không bấm được).
 * Hai tầng đặt cạnh nhau (điện thoại vẫn vừa vì xe giường nằm chỉ 3 cột mỗi tầng).
 */
export function SeatMap({ floors, rows, cols, seats, selected, onSeat, highlight }: {
  floors: number; rows: number; cols: number; seats: SeatCell[]; selected?: Set<string>; onSeat?: (s: SeatCell) => void; highlight?: Set<string>;
}) {
  const at = new Map(seats.map((s) => [`${s.floor}-${s.row}-${s.col}`, s]));
  return (
    <div className="flex flex-wrap justify-center gap-4">
      {Array.from({ length: floors }, (_, f) => (
        <div key={f} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
          {floors > 1 && <div className="mb-1.5 text-center text-xs font-medium text-slate-500">Tầng {f === 0 ? "dưới" : "trên"}</div>}
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 3.25rem))` }}>
            {Array.from({ length: rows * cols }, (_, i) => {
              const s = at.get(`${f + 1}-${Math.floor(i / cols)}-${i % cols}`);
              if (!s) return <div key={i} className="h-12" />;
              const picked = selected?.has(s.code);
              const lit = highlight?.has(s.code);
              return (
                <button
                  key={i} type="button" disabled={!onSeat || s.state === "taken"} onClick={() => onSeat?.(s)}
                  aria-pressed={picked} aria-label={`Ghế ${s.code}${s.state !== "free" ? `, ${SEAT_LEGEND.find((l) => l.state === s.state)?.label ?? "đã có người"}` : ""}${s.sub ? `, ${s.sub}` : ""}`}
                  className={`relative flex h-12 flex-col items-center justify-center rounded-lg border text-xs font-semibold leading-tight transition disabled:cursor-default
                    ${picked ? "border-seat-picked bg-seat-picked text-white" : TONE[s.state]} ${lit ? "ring-2 ring-accent-400 ring-offset-1" : ""}`}
                >
                  <span>{s.code}</span>
                  {s.sub && <span className="w-full truncate px-0.5 text-[10px] font-normal">{s.sub}</span>}
                  {s.boarded && <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-white bg-brand-500" title="Đã lên xe" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SeatLegend({ extra }: { extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      {SEAT_LEGEND.map((l) => (
        <span key={l.state} className="inline-flex items-center gap-1.5"><span className={`size-3.5 rounded border ${TONE[l.state]}`} />{l.label}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className="size-3.5 rounded bg-seat-picked" />Đang chọn</span>
      {extra}
    </div>
  );
}
