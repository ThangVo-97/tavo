import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { addDays, fmtDay, minutesText, money, today, type Salutation } from "../../lib/format";
import { NameField } from "../../components/NameField";
import { Icon } from "../../components/Icon";
import { SeatMap, type SeatCell } from "../../components/SeatMap";
import { Empty, ErrorBox, Field, Spinner } from "../../components/ui";
import type { OrgInfo, PublicSeats, PublicTicket, PublicTrip } from "./types";
import { PhoneInput } from "../../components/PhoneInput";

/** /book/:slug: khách tự đặt vé. Chọn tuyến, ngày → chuyến → ghế → điền tên, SĐT → giữ chỗ, xem vé. */
export function BookPage() {
  const { slug = "" } = useParams();
  const org = useQuery({ queryKey: ["pub", slug], queryFn: () => api.get<OrgInfo>(`/public/${slug}`) });
  const [routeId, setRouteId] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [tripId, setTripId] = useState<number | null>(null);
  if (org.isPending) return <Spinner full />;
  if (!org.data) return <div className="mx-auto max-w-lg p-4"><ErrorBox error={org.error} /></div>;
  const o = org.data;
  const route = o.routes.find((r) => r.id === (routeId ?? o.routes[0]?.id));
  return (
    <div className="min-h-dvh">
      <header className="brand-surface relative overflow-hidden px-4 pt-8 pb-20">
        <div className="brand-glow -top-16 right-0 size-64" aria-hidden />
        <div className="accent-glow -bottom-20 -left-10 size-56" aria-hidden />
        <div className="relative mx-auto max-w-2xl animate-fade-up">
          <h1 className="text-3xl font-bold tracking-tight">{o.name}</h1>
          <p className="mt-1 text-sm on-dark-muted">Đặt vé xe khách trực tuyến{o.phone ? ` · Tổng đài ${o.phone}` : ""}</p>
          <div className="road mt-5 opacity-50" aria-hidden />
        </div>
      </header>
      <main className="mx-auto -mt-12 max-w-2xl space-y-4 px-4 pb-10">
        {tripId ? <SeatStep slug={slug} tripId={tripId} onBack={() => setTripId(null)} /> : (
          <>
            <div className="card grid animate-scale-in gap-3 p-4 shadow-lift sm:grid-cols-[1fr_auto]">
              <Field label="Tuyến">
                <select className="input" value={route?.id ?? ""} onChange={(e) => setRouteId(Number(e.target.value))}>
                  {o.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </Field>
              <Field label="Ngày đi">
                <input type="date" className="input" value={date} min={today()} max={addDays(today(), o.maxAheadDays)} onChange={(e) => e.target.value && setDate(e.target.value)} />
              </Field>
            </div>
            {route ? <TripResults slug={slug} routeId={route.id} date={date} duration={route.durationMinutes} onPick={setTripId} /> : <Empty icon="route">Nhà xe chưa mở bán tuyến nào.</Empty>}
          </>
        )}
      </main>
    </div>
  );
}

function TripResults({ slug, routeId, date, duration, onPick }: { slug: string; routeId: number; date: string; duration: number; onPick: (id: number) => void }) {
  const q = useQuery({ queryKey: ["pubTrips", slug, routeId, date], queryFn: () => api.get<PublicTrip[]>(`/public/${slug}/trips?routeId=${routeId}&date=${date}`) });
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  if (!q.data.length) return <Empty icon="bus">{fmtDay(date)} không còn chuyến nào bán online. Chọn ngày khác hoặc gọi nhà xe.</Empty>;
  return (
    <ul className="stagger space-y-2">
      <li className="text-sm text-slate-600">{fmtDay(date)} · {q.data.length} chuyến · đi khoảng {minutesText(duration)}</li>
      {q.data.map((t) => (
        <li key={t.id}>
          <button type="button" disabled={t.free === 0} onClick={() => onPick(t.id)} className="card card-hover flex w-full items-center gap-4 p-4 text-left disabled:opacity-50 disabled:hover:translate-y-0">
            <div>
              <div className="text-2xl font-bold tracking-tight tabular-nums">{t.departTime} <span className="text-sm font-normal text-slate-500">→ {t.arriveTime}{t.arriveDate !== date ? " hôm sau" : ""}</span></div>
              <div className="text-sm text-slate-600">{t.layout}</div>
            </div>
            <div className="ml-auto text-right">
              <div className="text-lg font-bold text-brand-700">{money(t.price)}</div>
              <div className={`text-sm ${t.free <= 5 ? "font-medium text-accent-800" : "text-slate-500"}`}>{t.free === 0 ? "Hết chỗ" : `Còn ${t.free} chỗ`}</div>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SeatStep({ slug, tripId, onBack }: { slug: string; tripId: number; onBack: () => void }) {
  const q = useQuery({ queryKey: ["pubSeats", tripId], queryFn: () => api.get<PublicSeats>(`/public/${slug}/trips/${tripId}`) });
  const nav = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [salutation, setSalutation] = useState<Salutation | null>(null);
  const [phone, setPhone] = useState("");
  const [pickup, setPickup] = useState<number | "">("");
  const [dropoff, setDropoff] = useState<number | "">("");
  const [note, setNote] = useState("");
  const m = useMutation({
    mutationFn: () => api.post<PublicTicket>(`/public/${slug}/bookings`, { tripId, seats: picked, name, salutation, phone, pickupStopId: pickup || null, dropoffStopId: dropoff || null, note: note || null }),
    onSuccess: (t) => nav(`/ticket/${t.code}?phone=${t.phone}`),
    onError: () => q.refetch(),
  });
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <><button type="button" className="btn-ghost" onClick={onBack}><Icon name="left" />Chọn chuyến khác</button><ErrorBox error={q.error} /></>;
  const d = q.data;
  const cells: SeatCell[] = d.seats.map((s) => ({ ...s, state: s.taken ? "taken" : "free" }));
  const toggle = (s: SeatCell) => setPicked((p) => (p.includes(s.code) ? p.filter((x) => x !== s.code) : p.length >= 6 ? p : [...p, s.code]));
  const firstPick = pickup || d.stops[0]?.id;
  return (
    <>
      <div className="card flex animate-fade-up items-center gap-3 p-4">
        <button type="button" className="btn-ghost px-2" onClick={onBack} aria-label="Chọn chuyến khác"><Icon name="left" /></button>
        <div><div className="font-semibold">{d.trip.departTime} · {d.trip.route}</div><div className="text-sm text-slate-500">{fmtDay(d.trip.date)} · {d.layout.name} · {money(d.trip.price)}/chỗ</div></div>
      </div>
      <div className="card animate-fade-up space-y-3 p-3 [animation-delay:60ms] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <b>Chọn chỗ (tối đa 6)</b>
          <span className="flex gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1"><span className="size-3.5 rounded border border-slate-300 bg-seat-free" />Trống</span>
            <span className="inline-flex items-center gap-1"><span className="size-3.5 rounded bg-slate-200" />Đã có người</span>
            <span className="inline-flex items-center gap-1"><span className="size-3.5 rounded bg-seat-picked" />Bạn chọn</span>
          </span>
        </div>
        <SeatMap key={tripId} {...d.layout} seats={cells} selected={new Set(picked)} onSeat={toggle} />
      </div>
      {picked.length > 0 && (
        <form className="card animate-fade-up space-y-3 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <h2 className="font-semibold">Thông tin người đi · ghế {[...picked].sort().join(", ")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <NameField label="Họ tên" name={name} onName={setName} salutation={salutation} onSalutation={setSalutation} autoComplete="name" />
            <Field label="Số điện thoại" hint="Nhà xe gọi số này để xác nhận, báo giờ đón"><PhoneInput autoComplete="tel" value={phone} onChange={setPhone} required /></Field>
            <Field label="Điểm đón">
              <select className="input" value={pickup} onChange={(e) => { setPickup(e.target.value ? Number(e.target.value) : ""); setDropoff(""); }}>
                {d.stops.slice(0, -1).map((s) => <option key={s.id} value={s.id}>{s.name} · khoảng {s.time}</option>)}
              </select>
            </Field>
            <Field label="Điểm xuống">
              <select className="input" value={dropoff} onChange={(e) => setDropoff(e.target.value ? Number(e.target.value) : "")}>
                <option value="">{d.stops[d.stops.length - 1]?.name}</option>
                {d.stops.slice(d.stops.findIndex((s) => s.id === firstPick) + 1, -1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Ghi chú cho nhà xe"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: có hành lý lớn" /></Field>
          {m.error && <ErrorBox error={m.error} />}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="text-sm">Tổng <b className="text-lg tabular-nums">{money(d.trip.price * picked.length)}</b></div>
            <button className="btn-primary px-5" disabled={m.isPending}>{m.isPending ? "Đang giữ chỗ…" : "Giữ chỗ"}</button>
          </div>
          <p className="text-xs text-slate-500">Nhà xe giữ chỗ cho bạn {d.trip.holdMinutes} phút. Chuyển khoản theo mã QR ở bước sau hoặc chờ nhà xe gọi xác nhận; trả tiền khi lên xe nếu nhà xe đồng ý.</p>
        </form>
      )}
    </>
  );
}
