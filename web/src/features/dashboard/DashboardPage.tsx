import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { daysUntil, fmtDate, fmtDay, money } from "../../lib/format";
import { useCan, useMe } from "../../lib/session";
import { Icon, type IconName } from "../../components/Icon";
import { CountUp, ErrorBox, Spinner, Stat } from "../../components/ui";
import { useBoard } from "../trips/hooks";
import { STATUS_LABEL, STATUS_TONE } from "../trips/types";

type Dash = {
  date: string; trips: number; running: number; done: number; seats: { total: number; sold: number }; collectedToday: number; holds: number;
  expiring: { kind: "vehicle" | "driver"; id: number; name: string; doc: string; date: string }[];
};

/** /: tổng quan hôm nay: chuyến, ghế bán, tiền thu, việc cần xử lý (giữ chỗ online, chuyến thiếu xe / tài xế, giấy tờ sắp hết hạn). */
export function DashboardPage() {
  const me = useMe().data!;
  const can = useCan();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dash>("/admin/dashboard"), refetchInterval: 60_000 });
  const board = useBoard(q.data?.date ?? "");
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const d = q.data;
  const problems = board.data?.trips.filter((t) => t.warnings.length && t.status !== "CANCELLED" && t.status !== "ARRIVED") ?? [];
  const upcoming = board.data?.trips.filter((t) => t.status === "SCHEDULED" || t.status === "BOARDING").slice(0, 6) ?? [];
  const load = d.seats.total ? Math.round((d.seats.sold / d.seats.total) * 100) : 0;
  return (
    <div className="space-y-5">
      <section className="brand-surface relative animate-fade-up overflow-hidden rounded-3xl p-5 shadow-lift sm:p-7">
        <div className="brand-glow -top-20 right-10 size-64" aria-hidden />
        <div className="accent-glow -bottom-24 -left-10 size-56" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm on-dark-faint">{fmtDay(d.date)} · {me.org.name}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Chào {me.name.split(" ").slice(-1)[0]}</h1>
            <p className="mt-1 text-sm on-dark-muted">
              {d.running > 0 ? <><span className="mr-1.5 inline-block size-2 animate-pulse-ring rounded-full bg-brand-400 align-middle" />{d.running} chuyến đang chạy trên đường</> : "Chưa có chuyến nào đang chạy"}
            </p>
          </div>
          {can("tickets") && <Link to="/tickets" className="btn-primary"><Icon name="ticket" />Bán vé</Link>}
        </div>
        <div className="road relative mt-5 opacity-40" aria-hidden />
      </section>
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="bus" label="Chuyến hôm nay" value={<CountUp value={d.trips} />} hint={`${d.running} đang chạy · ${d.done} đã tới`} />
        <Stat icon="seat" label="Lấp đầy" value={<CountUp value={load} format={(n) => `${n}%`} />} hint={`${d.seats.sold}/${d.seats.total} ghế`} tone={load >= 70 ? "ok" : undefined} />
        <Stat icon="wallet" label="Đã thu hôm nay" value={<CountUp value={d.collectedToday} format={money} />} />
        <Stat icon="phone" label="Giữ chỗ online" value={<CountUp value={d.holds} />} hint={d.holds ? "chờ gọi xác nhận" : "không có"} tone={d.holds ? "warn" : undefined} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        <section className="card animate-fade-up p-4 [animation-delay:120ms] sm:p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Chuyến sắp chạy</h2><Link to="/dispatch" className="group inline-flex items-center gap-0.5 text-sm font-medium text-brand-700">Điều xe<Icon name="right" className="size-4 transition group-hover:translate-x-0.5" /></Link></div>
          {upcoming.length === 0 ? <p className="text-sm text-slate-500">Hôm nay không còn chuyến nào chờ chạy.</p> : (
            <ul className="stagger space-y-1">
              {upcoming.map((t) => {
                const pct = t.seats.total ? (t.seats.sold / t.seats.total) * 100 : 0;
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl px-2 py-2 text-sm transition hover:bg-slate-50">
                    <b className="w-12 text-base tabular-nums text-slate-900">{t.departTime}</b>
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{t.route.name}<span className="text-slate-500"> · {t.vehicle?.plate ?? "chưa xếp xe"}</span></div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
                    </div>
                    <span className="tabular-nums text-slate-600">{t.seats.sold}/{t.seats.total}</span>
                    <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="card animate-fade-up p-4 [animation-delay:180ms] sm:p-5">
          <h2 className="mb-3 font-semibold text-slate-900">Cần xử lý</h2>
          <ul className="stagger space-y-2 text-sm">
            {d.holds > 0 && can("tickets") && <Todo icon="phone" tone="warn"><b>{d.holds}</b> chỗ khách giữ online, gọi xác nhận ở <Link to="/tickets" className="font-medium text-brand-700 hover:underline">Bán vé</Link> (ghế màu vàng).</Todo>}
            {problems.map((t) => <Todo key={t.id} icon="alert" tone="warn"><b>{t.departTime} {t.route.name}</b>: {t.warnings.join("; ")}</Todo>)}
            {d.expiring.map((x, i) => {
              const days = daysUntil(x.date);
              return (
                <Todo key={i} icon={x.kind === "vehicle" ? "bus" : "users"} tone={days < 0 ? "bad" : "warn"}>
                  <b>{x.name}</b>: {x.doc} {days < 0 ? <span className="font-medium text-red-600">đã hết hạn {fmtDate(x.date)}</span> : `hết hạn ${fmtDate(x.date)} (còn ${days} ngày)`}
                </Todo>
              );
            })}
            {!d.holds && !problems.length && !d.expiring.length && <li className="flex items-center gap-2 text-slate-500"><Icon name="check" className="text-ok-500" />Không có việc gì cần xử lý.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Todo({ icon, tone, children }: { icon: IconName; tone: "warn" | "bad"; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-xl p-1.5 transition hover:bg-slate-50">
      <span className={`icon-chip size-8 ${tone === "bad" ? "bg-red-50 text-red-600" : "bg-accent-100 text-accent-800"}`}><Icon name={icon} className="size-4" /></span>
      <span className="pt-1">{children}</span>
    </li>
  );
}
