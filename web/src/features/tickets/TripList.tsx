import type { Trip } from "../trips/types";
import { STATUS_LABEL, STATUS_TONE } from "../trips/types";

/** Danh sách chuyến của ngày để chọn bán vé: giờ, tuyến, xe, thanh ghế đã bán. */
export function TripList({ trips, value, onChange }: { trips: Trip[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <ul className="space-y-2">
      {trips.map((t) => {
        const pct = t.seats.total ? Math.round((t.seats.sold / t.seats.total) * 100) : 0;
        const on = t.id === value;
        return (
          <li key={t.id}>
            <button type="button" onClick={() => onChange(t.id)} aria-current={on}
              className={`w-full rounded-xl border p-3 text-left transition ${on ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200 bg-white hover:border-brand-200"}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-semibold tabular-nums text-slate-900">{t.departTime}</span>
                <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
              </div>
              <div className="truncate text-sm text-slate-700">{t.route.name}</div>
              <div className="mt-0.5 text-xs text-slate-500">{t.vehicle?.plate ?? "Chưa xếp xe"} · {t.layout.name}</div>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
                <span className="text-xs tabular-nums text-slate-600">{t.seats.sold}/{t.seats.total}</span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
