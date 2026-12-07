import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { daysUntil, fmtDate, fmtDay, money } from "../../lib/format";
import { useCan, useMe } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { ErrorBox, PageTitle, Spinner, Stat } from "../../components/ui";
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
    <div className="space-y-4">
      <PageTitle title={`Chào ${me.name.split(" ").slice(-1)[0]}`} sub={`${fmtDay(d.date)} · ${me.org.name}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Chuyến hôm nay" value={d.trips} hint={`${d.running} đang chạy · ${d.done} đã tới`} />
        <Stat label="Lấp đầy" value={`${load}%`} hint={`${d.seats.sold}/${d.seats.total} ghế`} tone={load >= 70 ? "ok" : undefined} />
        <Stat label="Đã thu hôm nay" value={money(d.collectedToday)} />
        <Stat label="Giữ chỗ online" value={d.holds} hint={d.holds ? "chờ gọi xác nhận" : "không có"} tone={d.holds ? "warn" : undefined} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Chuyến sắp chạy</h2><Link to="/dispatch" className="text-sm text-brand-700 hover:underline">Điều xe</Link></div>
          {upcoming.length === 0 ? <p className="text-sm text-slate-500">Hôm nay không còn chuyến nào chờ chạy.</p> : (
            <ul className="divide-y divide-slate-100">
              {upcoming.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                  <b className="w-12 tabular-nums">{t.departTime}</b>
                  <span className="min-w-0 flex-1 truncate">{t.route.name}<span className="text-slate-500"> · {t.vehicle?.plate ?? "chưa xếp xe"}</span></span>
                  <span className="tabular-nums text-slate-600">{t.seats.sold}/{t.seats.total}</span>
                  <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-4">
          <h2 className="mb-3 font-semibold text-slate-900">Cần xử lý</h2>
          <ul className="space-y-2 text-sm">
            {d.holds > 0 && can("tickets") && <li className="flex gap-2"><Icon name="phone" className="size-4 text-accent-800" /><span><b>{d.holds}</b> chỗ khách giữ online, gọi xác nhận ở <Link to="/tickets" className="text-brand-700 hover:underline">Bán vé</Link> (ghế màu vàng).</span></li>}
            {problems.map((t) => <li key={t.id} className="flex gap-2"><Icon name="alert" className="size-4 text-accent-800" /><span><b>{t.departTime} {t.route.name}</b>: {t.warnings.join("; ")}</span></li>)}
            {d.expiring.map((x, i) => {
              const days = daysUntil(x.date);
              return (
                <li key={i} className="flex gap-2">
                  <Icon name={x.kind === "vehicle" ? "bus" : "users"} className={`size-4 ${days < 0 ? "text-red-600" : "text-accent-800"}`} />
                  <span><b>{x.name}</b>: {x.doc} {days < 0 ? <span className="text-red-600">đã hết hạn {fmtDate(x.date)}</span> : `hết hạn ${fmtDate(x.date)} (còn ${days} ngày)`}</span>
                </li>
              );
            })}
            {!d.holds && !problems.length && !d.expiring.length && <li className="text-slate-500">Không có việc gì cần xử lý.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
