import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { addDays, money, moneyShort, today } from "../../lib/format";
import { ErrorBox, Field, PageTitle, Segmented, Spinner, Stat } from "../../components/ui";
import type { Report } from "./types";

const PRESETS = {
  month: () => [`${today().slice(0, 7)}-01`, today()],
  last30: () => [addDays(today(), -29), today()],
  last7: () => [addDays(today(), -6), today()],
} as const;

const tone = (n: number) => (n < 0 ? "text-red-600" : "text-slate-900");

/** /report: lãi lỗ theo khoảng ngày; theo tuyến, xe, chuyến; cơ cấu chi; tiền chưa thu; tiền ai đang giữ. */
export function ReportPage() {
  const [preset, setPreset] = useState<keyof typeof PRESETS | "custom">("last30");
  const [range, setRange] = useState<readonly string[]>(PRESETS.last30());
  const [view, setView] = useState<"route" | "vehicle" | "trip">("route");
  const [from, to] = range;
  const q = useQuery({ queryKey: ["report", from, to], queryFn: () => api.get<Report>(`/admin/report?from=${from}&to=${to}`) });
  const pick = (p: keyof typeof PRESETS | "custom") => { setPreset(p); if (p !== "custom") setRange(PRESETS[p]()); };
  const r = q.data;
  const rows = !r ? [] : view === "route" ? r.byRoute.map((x) => ({ k: x.name, n: x.trips, ...x })) : view === "vehicle" ? r.byVehicle.map((x) => ({ k: x.plate, n: x.trips, ...x })) : r.trips.map((x) => ({ k: `${x.label}${x.plate ? ` · ${x.plate}` : ""}`, n: x.seats, ...x }));
  return (
    <div>
      <PageTitle title="Lãi lỗ" sub="Doanh thu là tiền vé đã thu trừ tiền hoàn, tính theo ngày chạy của chuyến."
        actions={<Segmented value={preset} onChange={pick} options={[{ value: "last7", label: "7 ngày" }, { value: "last30", label: "30 ngày" }, { value: "month", label: "Tháng này" }, { value: "custom", label: "Tự chọn" }]} />} />
      {preset === "custom" && (
        <div className="mb-4 flex flex-wrap gap-3">
          <Field label="Từ ngày"><input type="date" className="input" value={from} onChange={(e) => e.target.value && setRange([e.target.value, to])} /></Field>
          <Field label="Đến ngày"><input type="date" className="input" value={to} onChange={(e) => e.target.value && setRange([from, e.target.value])} /></Field>
        </div>
      )}
      {q.isPending ? <Spinner full /> : !r ? <ErrorBox error={q.error} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Doanh thu" value={moneyShort(r.totals.revenue)} hint={money(r.totals.revenue)} />
            <Stat label="Chi phí" value={moneyShort(r.totals.expenses)} hint={money(r.totals.expenses)} />
            <Stat label="Lãi" value={moneyShort(r.totals.profit)} tone={r.totals.profit < 0 ? "bad" : "ok"} hint={r.totals.revenue ? `${Math.round((r.totals.profit / r.totals.revenue) * 100)}% doanh thu` : undefined} />
            <Stat label="Chuyến đã chạy" value={r.totals.trips} hint={`${r.totals.seats.toLocaleString("vi-VN")} ghế bán · chưa thu ${money(r.unpaid.amount)}`} tone={r.unpaid.amount ? "warn" : undefined} />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section className="card overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
                <h2 className="font-semibold text-slate-900">Lãi lỗ theo</h2>
                <Segmented value={view} onChange={setView} options={[{ value: "route", label: "Tuyến" }, { value: "vehicle", label: "Xe" }, { value: "trip", label: "Chuyến" }]} />
              </div>
              {/* điện thoại: mỗi dòng một khối, lãi nổi bật bên phải */}
              <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 md:hidden">
                {rows.map((x, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{x.k}</div>
                      <div className="flex flex-wrap gap-x-1.5 text-xs text-slate-500 tabular-nums"><span>{x.n} {view === "trip" ? "ghế" : "chuyến"}</span><span>· thu {money(x.revenue)}</span><span>· chi {money(x.expenses + x.crewPay)}</span></div>
                    </div>
                    <div className={`shrink-0 font-semibold tabular-nums ${tone(x.profit)}`}>{money(x.profit)}</div>
                  </li>
                ))}
              </ul>
              <table className="mt-3 hidden w-full min-w-[36rem] text-sm md:table">
                <thead><tr><th className="th">{view === "route" ? "Tuyến" : view === "vehicle" ? "Xe" : "Chuyến"}</th>{view !== "trip" && <th className="th text-right">Chuyến</th>}{view === "trip" && <th className="th text-right">Ghế</th>}<th className="th text-right">Doanh thu</th><th className="th text-right">Chi phí</th><th className="th text-right">Lãi</th></tr></thead>
                <tbody>
                  {rows.map((x, i) => (
                      <tr key={i}>
                        <td className="td">{x.k}</td>
                        <td className="td text-right tabular-nums">{x.n}</td>
                        <td className="td text-right tabular-nums">{money(x.revenue)}</td>
                        <td className="td text-right tabular-nums">{money(x.expenses + x.crewPay)}</td>
                        <td className={`td text-right font-medium tabular-nums ${tone(x.profit)}`}>{money(x.profit)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
            <div className="space-y-4">
              <section className="card p-4">
                <h2 className="mb-3 font-semibold text-slate-900">Cơ cấu chi phí</h2>
                {r.byCategory.length === 0 ? <p className="text-sm text-slate-500">Chưa có chi phí.</p> : (
                  <ul className="space-y-2.5">
                    {r.byCategory.map((c) => (
                      <li key={c.key} className="text-sm">
                        <div className="flex justify-between gap-2"><span>{c.label}</span><span className="tabular-nums">{money(c.amount)}</span></div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((c.amount / r.totals.expenses) * 100)}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="card p-4">
                <h2 className="font-semibold text-slate-900">Tiền đã thu theo người thu</h2>
                <p className="mb-3 text-xs text-slate-500">Theo ngày thu tiền, để đối soát tiền mặt tài xế, phòng vé đang giữ.</p>
                {r.collectors.length === 0 ? <p className="text-sm text-slate-500">Chưa thu khoản nào.</p> : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {r.collectors.map((c, i) => (
                      <li key={i} className="flex justify-between gap-2 py-1.5">
                        <span>{c.name} <span className="text-xs text-slate-500">· {c.method === "CASH" ? "tiền mặt" : c.method === "TRANSFER" ? "chuyển khoản" : "--"} · {[c.bookings && `${c.bookings} vé`, c.parcels && `${c.parcels} đơn hàng`].filter(Boolean).join(", ")}</span></span>
                        <span className="tabular-nums">{money(c.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
