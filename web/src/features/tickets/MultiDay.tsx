import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { addDays, fmtDay, money, today } from "../../lib/format";
import { Icon } from "../../components/Icon";
import { Empty, ErrorBox, Spinner } from "../../components/ui";
import type { TripStatus } from "../trips/types";

type Cell = { id: number; date: string; departTime: string; route: { id: number; name: string }; layout: string; price: number; status: TripStatus; total: number; sold: number; held: number };
type Avail = { dates: string[]; trips: Cell[] };

export const DAYS = 7;

/** Tình trạng một ô: còn nhiều chỗ / sắp hết / hết chỗ / đã chạy / đã hủy. */
function tone(c: Cell) {
  const free = c.total - c.sold;
  if (c.status === "CANCELLED") return { key: "cancel", cls: "border-dashed border-slate-200 bg-slate-50 text-slate-400", label: "Đã hủy" };
  if (c.status === "DEPARTED" || c.status === "ARRIVED") return { key: "ran", cls: "border-slate-200 bg-slate-100 text-slate-500", label: "Đã chạy" };
  if (free === 0) return { key: "full", cls: "border-red-200 bg-red-50 text-red-700", label: "Hết chỗ" };
  if (free <= Math.max(3, Math.round(c.total * 0.2))) return { key: "few", cls: "border-accent-400 bg-accent-50 text-accent-800", label: "Sắp hết" };
  return { key: "ok", cls: "border-ok-200 bg-ok-50 text-ok-800", label: "Còn chỗ" };
}

const LEGEND = [
  { cls: "bg-ok-50 ring-ok-200", label: "Còn nhiều chỗ" }, { cls: "bg-accent-50 ring-accent-400", label: "Sắp hết" },
  { cls: "bg-red-50 ring-red-200", label: "Hết chỗ" }, { cls: "bg-slate-100 ring-slate-200", label: "Đã chạy" },
];

/**
 * Bảng chỗ trống nhiều ngày ở quầy vé: cột là ngày, dòng là giờ chạy (theo tuyến). Mỗi ô: số chỗ trống, thanh lấp đầy,
 * số chỗ đang giữ online. Bấm ô để mở sơ đồ ghế của chuyến đó.
 */
export function MultiDay({ from, onFrom, onPick }: { from: string; onFrom: (d: string) => void; onPick: (date: string, tripId: number) => void }) {
  const q = useQuery({ queryKey: ["availability", from], queryFn: () => api.get<Avail>(`/admin/availability?from=${from}&days=${DAYS}`), refetchInterval: 30_000 });
  const t0 = today();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" className="btn-ghost px-2" onClick={() => onFrom(addDays(from, -DAYS))} aria-label={`${DAYS} ngày trước`}><Icon name="left" /></button>
          <span className="min-w-36 text-center text-sm font-semibold text-slate-700 tabular-nums">{fmtDay(from).split(", ")[1]} – {fmtDay(addDays(from, DAYS - 1)).split(", ")[1]}</span>
          <button type="button" className="btn-ghost px-2" onClick={() => onFrom(addDays(from, DAYS))} aria-label={`${DAYS} ngày sau`}><Icon name="right" /></button>
          {from !== t0 && <button type="button" className="btn-ghost" onClick={() => onFrom(t0)}>Hôm nay</button>}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
          {LEGEND.map((l) => <span key={l.label} className="inline-flex items-center gap-1.5"><span className={`size-3 rounded ring-1 ring-inset ${l.cls}`} />{l.label}</span>)}
        </div>
      </div>
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : q.data.trips.length === 0 ? (
        <Empty icon="ticket">{DAYS} ngày này chưa có chuyến nào. Thêm lịch chạy ở mục Tuyến, lịch chạy.</Empty>
      ) : <Grid data={q.data} today={t0} onPick={onPick} />}
    </div>
  );
}

function Grid({ data, today: t0, onPick }: { data: Avail; today: string; onPick: (date: string, tripId: number) => void }) {
  // dòng: mỗi tuyến một nhóm, trong nhóm mỗi giờ chạy một dòng
  const routes = [...new Map(data.trips.map((t) => [t.route.id, t.route.name]))];
  const rowsOf = (rid: number) => [...new Set(data.trips.filter((t) => t.route.id === rid).map((t) => t.departTime))].sort();
  const at = new Map(data.trips.map((t) => [`${t.route.id}|${t.departTime}|${t.date}`, t]));
  const cols = `5rem repeat(${data.dates.length}, minmax(6.75rem, 1fr))`;
  const dayFree = (d: string) => data.trips.filter((t) => t.date === d && (t.status === "SCHEDULED" || t.status === "BOARDING")).reduce((s, t) => s + t.total - t.sold, 0);
  let row = 0;
  return (
    <div className="card animate-fade-up overflow-x-auto p-2 sm:p-3">
      <div className="grid min-w-max gap-1.5 sm:min-w-0" style={{ gridTemplateColumns: cols }}>
        {/* đầu cột: ngày */}
        <div className="sticky left-0 z-10 bg-white" />
        {data.dates.map((d) => {
          const [wd, dm] = fmtDay(d).split(", ");
          const isToday = d === t0;
          const weekend = wd === "Thứ bảy" || wd === "Chủ nhật";
          return (
            <div key={d} className={`rounded-xl px-2 py-1.5 text-center ${isToday ? "bg-brand-500 text-white shadow-glow" : weekend ? "bg-brand-50 text-brand-800" : "text-slate-600"}`}>
              <div className="text-[11px] font-medium opacity-80">{isToday ? "Hôm nay" : wd}</div>
              <div className="text-sm font-bold tabular-nums">{dm}</div>
            </div>
          );
        })}
        {routes.map(([rid, name]) => (
          <RouteRows key={rid} name={name} multi={routes.length > 1} span={data.dates.length + 1}>
            {rowsOf(rid).map((time) => {
              const r = row++;
              return [
                <div key={`h${time}`} className="sticky left-0 z-10 flex items-center bg-white pr-1 text-base font-bold text-slate-900 tabular-nums">{time}</div>,
                ...data.dates.map((d, ci) => {
                  const c = at.get(`${rid}|${time}|${d}`);
                  if (!c) return <div key={d} className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-300">không chạy</div>;
                  return <TripCell key={d} c={c} delay={ci * 35 + r * 45} onPick={() => onPick(d, c.id)} />;
                }),
              ];
            })}
          </RouteRows>
        ))}
        {/* cuối cột: tổng chỗ trống còn bán trong ngày */}
        <div className="sticky left-0 z-10 flex items-center bg-white text-xs font-medium text-slate-500">Còn trống</div>
        {data.dates.map((d) => <div key={d} className="py-1 text-center text-xs text-slate-500"><b className="text-sm text-slate-800 tabular-nums">{dayFree(d)}</b> chỗ</div>)}
      </div>
    </div>
  );
}

function RouteRows({ name, multi, span, children }: { name: string; multi: boolean; span: number; children: React.ReactNode }) {
  return (
    <>
      {multi && <div className="sticky left-0 mt-2 text-sm font-semibold text-slate-700" style={{ gridColumn: `span ${span}` }}>{name}</div>}
      {children}
    </>
  );
}

function TripCell({ c, delay, onPick }: { c: Cell; delay: number; onPick: () => void }) {
  const t = tone(c);
  const free = c.total - c.sold;
  const live = t.key !== "ran" && t.key !== "cancel";
  const pct = (n: number) => `${(n / c.total) * 100}%`;
  return (
    <button
      type="button" onClick={onPick} style={{ animationDelay: `${delay}ms` }} title={`${c.layout} · ${money(c.price)}`}
      aria-label={`${c.departTime} ${fmtDay(c.date)} ${c.route.name}: ${t.label}, còn ${free}/${c.total} chỗ${c.held ? `, ${c.held} chỗ giữ online` : ""}`}
      className={`relative flex min-h-20 animate-scale-in flex-col justify-between rounded-xl border-[1.5px] p-2 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lift ${t.cls}`}
    >
      <div className="flex items-baseline justify-between gap-1">
        {live ? (
          <span className="leading-none"><b className="text-2xl font-bold tracking-tight tabular-nums">{free}</b><span className="ml-0.5 text-[11px] opacity-80">/{c.total}</span></span>
        ) : <span className="text-xs font-semibold">{t.label}</span>}
        {c.held > 0 && live && <span className="rounded-full bg-accent-400 px-1.5 text-[10px] font-bold text-white" title={`${c.held} chỗ giữ online chờ xác nhận`}>{c.held} giữ</span>}
      </div>
      <div>
        <div className="mb-1 text-[11px] leading-tight opacity-80">{live ? (free === 0 ? "Hết chỗ" : "chỗ trống") : `${c.sold}/${c.total} khách`}</div>
        <div className="flex h-1.5 overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5">
          <div className="h-full origin-left animate-grow-x bg-current opacity-60" style={{ width: pct(c.sold - c.held), animationDelay: `${delay + 150}ms` }} />
          <div className="h-full origin-left animate-grow-x bg-accent-400" style={{ width: pct(c.held), animationDelay: `${delay + 150}ms` }} />
        </div>
      </div>
    </button>
  );
}
