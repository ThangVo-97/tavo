import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { fmtDay, fmtPhone, money, today } from "../../lib/format";
import { useLogout, useMe } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { Empty, ErrorBox, Field, Spinner, useToast } from "../../components/ui";
import { STATUS_LABEL, STATUS_TONE, type TripStatus } from "../trips/types";

type MyTrip = { id: number; date: string; departTime: string; arriveTime: string; route: string; status: TripStatus; plate: string | null; myRole: "DRIVER" | "ASSISTANT"; crew: { name: string; phone: string; role: string }[]; passengers: number; boarded: number };
type Passenger = { ticketId: number; bookingId: number; code: string; seat: string; name: string; phone: string; note: string | null; pickup: string | null; pickupTime: string; dropoff: string | null; status: "HOLD" | "BOOKED" | "PAID"; toCollect: number; boarded: boolean };
type Manifest = { trip: { id: number; route: string; date: string; departTime: string; status: TripStatus; plate: string | null }; passengers: Passenger[]; expenses: { id: number; category: string; amount: number; note: string | null; by: string | null }[] };

const EXP = { FUEL: "Đổ dầu", TOLL: "Cầu đường", PARKING: "Bến bãi", REPAIR: "Sửa xe dọc đường", OTHER: "Khác" } as const;

function DriverFrame({ title, back, children }: { title: string; back?: boolean; children: React.ReactNode }) {
  const me = useMe().data!;
  const logout = useLogout();
  return (
    <div className="mx-auto min-h-dvh max-w-lg pb-8">
      <header className="brand-surface sticky top-0 z-20 flex items-center gap-2 px-3 py-3 shadow-lift">
        {back && <Link to="/driver" className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Về danh sách chuyến"><Icon name="left" /></Link>}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{title}</div>
          <div className="truncate text-xs on-dark-faint">{me.name} · {me.roleLabel}</div>
        </div>
        {!back && me.staff && <Link to="/" className="rounded-lg px-2.5 py-1.5 text-sm font-medium on-dark-muted hover:bg-white/10">Quản lý</Link>}
        {!back && <button type="button" className="rounded-lg p-2 hover:bg-white/10" onClick={() => logout.mutate()} aria-label="Đăng xuất"><Icon name="logout" /></button>}
      </header>
      <div className="space-y-3 p-3">{children}</div>
    </div>
  );
}

/** /driver: chuyến của tài xế / phụ xe, hôm qua tới 7 ngày tới. */
export function DriverHome() {
  const q = useQuery({ queryKey: ["driverTrips"], queryFn: () => api.get<MyTrip[]>("/driver/trips"), refetchInterval: 60_000 });
  const days = [...new Set(q.data?.map((t) => t.date))];
  return (
    <DriverFrame title="Chuyến của tôi">
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : q.data.length === 0 ? <Empty icon="bus">Bạn chưa được xếp chuyến nào trong 7 ngày tới.</Empty> : days.map((d) => (
        <section key={d}>
          <h2 className="mb-2 mt-2 text-sm font-semibold text-slate-600">{d === today() ? "Hôm nay · " : ""}{fmtDay(d)}</h2>
          <ul className="stagger space-y-2">
            {q.data.filter((t) => t.date === d).map((t) => (
              <li key={t.id}>
                <Link to={`/driver/trips/${t.id}`} className="card card-hover block p-4 active:scale-[0.99]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900">{t.departTime}</span>
                    <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                  </div>
                  <div className="font-medium">{t.route}</div>
                  <div className="mt-1 text-sm text-slate-600">{t.plate ?? "Chưa xếp xe"} · {t.passengers} khách{t.boarded ? ` · ${t.boarded} đã lên` : ""} · {t.myRole === "DRIVER" ? "lái xe" : "phụ xe"}</div>
                  {t.crew.length > 0 && <div className="text-sm text-slate-500">Cùng chuyến: {t.crew.map((c) => c.name).join(", ")}</div>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </DriverFrame>
  );
}

/** /driver/trips/:id: danh sách khách theo điểm đón, đánh dấu lên xe, thu tiền mặt, báo xuất bến / tới nơi, ghi chi phí dọc đường. */
export function DriverTrip() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["manifest", id], queryFn: () => api.get<Manifest>(`/driver/trips/${id}`), refetchInterval: 30_000 });
  const act = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) => api.post(`/driver/trips/${id}${url}`, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["manifest", id] }); qc.invalidateQueries({ queryKey: ["driverTrips"] }); },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const [filter, setFilter] = useState<"all" | "waiting">("all");
  if (q.isPending) return <DriverFrame title="Chuyến" back><Spinner full /></DriverFrame>;
  if (!q.data) return <DriverFrame title="Chuyến" back><ErrorBox error={q.error} /></DriverFrame>;
  const { trip, passengers, expenses } = q.data;
  const confirmed = passengers.filter((p) => p.status !== "HOLD");
  const boarded = confirmed.filter((p) => p.boarded).length;
  const toCollect = passengers.reduce((s, p) => s + p.toCollect, 0);
  const list = filter === "waiting" ? passengers.filter((p) => !p.boarded) : passengers;
  const groups = [...new Set(list.map((p) => p.pickup ?? "Bến xuất phát"))];
  const next: Partial<Record<TripStatus, { to: TripStatus; label: string }>> = {
    SCHEDULED: { to: "BOARDING", label: "Bắt đầu đón khách" }, BOARDING: { to: "DEPARTED", label: "Xuất bến" }, DEPARTED: { to: "ARRIVED", label: "Đã tới bến cuối" },
  };
  const n = next[trip.status];
  return (
    <DriverFrame title={`${trip.departTime} · ${trip.route}`} back>
      <div className="card p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm text-slate-600">{fmtDay(trip.date)} · {trip.plate ?? "chưa xếp xe"}</div>
          <span className={`badge ${STATUS_TONE[trip.status]}`}>{STATUS_LABEL[trip.status]}</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-center">
          <div className="rounded-xl bg-ok-50 py-2"><div className="text-2xl font-semibold tabular-nums text-ok-800">{boarded}/{confirmed.length}</div><div className="text-xs text-slate-600">khách đã lên</div></div>
          <div className="rounded-lg bg-accent-100 py-2"><div className="text-2xl font-semibold tabular-nums text-accent-800">{money(toCollect)}</div><div className="text-xs text-slate-600">còn phải thu</div></div>
        </div>
        {n && <button type="button" className="btn-primary mt-3 w-full py-3 text-base" disabled={act.isPending} onClick={() => act.mutate({ url: "/status", body: { status: n.to } })}>{n.label}</button>}
      </div>
      <div className="flex gap-2">
        {(["all", "waiting"] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`btn flex-1 ${filter === f ? "bg-brand-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>
            {f === "all" ? `Tất cả (${passengers.length})` : `Chưa lên (${passengers.filter((p) => !p.boarded).length})`}
          </button>
        ))}
      </div>
      {list.length === 0 ? <Empty icon="users">{filter === "waiting" ? "Khách đã lên đủ." : "Chuyến chưa có khách."}</Empty> : groups.map((g) => (
        <section key={g}>
          <h2 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Icon name="pin" className="size-4" />{g} · {list.find((p) => (p.pickup ?? "Bến xuất phát") === g)?.pickupTime}</h2>
          <ul className="stagger space-y-2">
            {list.filter((p) => (p.pickup ?? "Bến xuất phát") === g).map((p) => (
              <li key={p.ticketId} className={`card p-3 transition-colors duration-300 ${p.boarded ? "border-ok-200 bg-ok-50" : ""}`}>
                <div className="flex items-start gap-3">
                  <div className={`flex size-11 shrink-0 items-center justify-center rounded-xl font-semibold transition-colors duration-300 ${p.boarded ? "bg-ok-600 text-white" : "bg-slate-100"}`}>{p.seat}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.name}</div>
                    <a href={`tel:${p.phone}`} className="text-sm text-brand-700">{fmtPhone(p.phone)}</a>
                    <div className="text-xs text-slate-500">Xuống: {p.dropoff ?? "bến cuối"}{p.note ? ` · ${p.note}` : ""}</div>
                    {p.status === "HOLD" && <div className="text-xs font-medium text-accent-800">Giữ chỗ online, chưa xác nhận</div>}
                  </div>
                  {p.status !== "HOLD" && (
                    <button type="button" aria-pressed={p.boarded} disabled={act.isPending} onClick={() => act.mutate({ url: `/tickets/${p.ticketId}/board`, body: { boarded: !p.boarded } })}
                      className={`btn min-w-24 ${p.boarded ? "animate-pop bg-ok-600 text-white" : "border border-slate-300 bg-white text-slate-700 shadow-xs"}`}>
                      {p.boarded ? "✓ Đã lên" : "Lên xe"}
                    </button>
                  )}
                </div>
                {p.toCollect > 0 && p.status === "BOOKED" && (
                  <button type="button" className="btn-soft mt-2 w-full" disabled={act.isPending}
                    onClick={() => window.confirm(`Đã thu ${money(passengers.filter((x) => x.bookingId === p.bookingId).reduce((s, x) => s + x.toCollect, 0))} tiền mặt của ${p.name} (vé ${p.code})?`) && act.mutate({ url: `/bookings/${p.bookingId}/collect` })}>
                    Thu tiền mặt {money(passengers.filter((x) => x.bookingId === p.bookingId).reduce((s, x) => s + x.toCollect, 0))}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Expenses tripId={id} list={expenses} />
    </DriverFrame>
  );
}

function Expenses({ tripId, list }: { tripId: number; list: Manifest["expenses"] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [category, setCategory] = useState<keyof typeof EXP>("FUEL");
  const [amount, setAmount] = useState<number | "">("");
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: () => api.post(`/driver/trips/${tripId}/expenses`, { category, amount: amount || 0, note: note || null }),
    onSuccess: () => { setAmount(""); setNote(""); qc.invalidateQueries({ queryKey: ["manifest", tripId] }); toast("Đã ghi khoản chi"); },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/driver/trips/${tripId}/expenses/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["manifest", tripId] }),
    onError: (e: Error) => toast(e.message, "error"),
  });
  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">Chi phí dọc đường</h2>
      {list.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {list.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>{EXP[e.category as keyof typeof EXP] ?? e.category}{e.note ? ` · ${e.note}` : ""}<span className="text-xs text-slate-500"> · {e.by}</span></span>
              <span className="flex items-center gap-1 tabular-nums">{money(e.amount)}<button type="button" className="p-1.5 text-slate-400" onClick={() => del.mutate(e.id)} aria-label="Xóa khoản chi"><Icon name="x" className="size-4" /></button></span>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Loại"><select className="input" value={category} onChange={(e) => setCategory(e.target.value as keyof typeof EXP)}>{Object.entries(EXP).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Số tiền"><MoneyInput value={amount} onChange={setAmount} aria-label="Số tiền" required /></Field>
        </div>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (trạm, số lít…)" aria-label="Ghi chú" />
        <button className="btn-soft w-full" disabled={add.isPending || !amount}>Ghi khoản chi</button>
      </form>
    </section>
  );
}
