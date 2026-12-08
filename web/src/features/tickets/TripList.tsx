import type { Trip } from "../trips/types";
import { STATUS_LABEL, STATUS_TONE } from "../trips/types";

/** Danh sách chuyến của ngày để chọn bán vé: giờ, tuyến, xe, thanh ghế đã bán. */
export function TripList({ trips, value, onChange }: { trips: Trip[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <ul className="stagger space-y-2">
      {trips.map((t) => {
        const pct = t.seats.total ? Math.round((t.seats.sold / t.seats.total) * 100) : 0;
        const on = t.id === value;
        return (
          <li key={t.id}>
            <button type="button" onClick={() => onChange(t.id)} aria-current={on}
              className={`relative w-full overflow-hidden rounded-2xl border p-3 text-left transition duration-200 ${on ? "border-brand-500 bg-brand-50 shadow-lift ring-1 ring-brand-500" : "border-slate-200 bg-white shadow-card hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift"}`}>
              <span className={`absolute inset-y-3 left-0 w-1 rounded-r-full bg-brand-500 transition duration-300 ${on ? "opacity-100" : "scale-y-0 opacity-0"}`} aria-hidden />
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold tracking-tight tabular-nums text-slate-900">{t.departTime}</span>
                <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
              </div>
              <div className="truncate text-sm text-slate-700">{t.route.name}</div>
              <div className="mt-0.5 text-xs text-slate-500">{t.vehicle?.plate ?? "Chưa xếp xe"} · {t.layout.name}</div>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-linear-to-r from-brand-400 to-brand-600" style={{ width: `${pct}%` }} /></div>
                <span className="text-xs tabular-nums text-slate-600">{t.seats.sold}/{t.seats.total}</span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
