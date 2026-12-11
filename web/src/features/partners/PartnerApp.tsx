import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { callName, fmtDay, fmtPhone, money, today, type Salutation } from "../../lib/format";
import { useLogout, useMe } from "../../lib/session";
import { Logo } from "../../components/Shell";
import { Icon } from "../../components/Icon";
import { SeatMap, type SeatCell } from "../../components/SeatMap";
import { NameField } from "../../components/NameField";
import { CountUp, DateNav, Empty, ErrorBox, Field, Segmented, Spinner, useToast } from "../../components/ui";
import { BOOKING_LABEL, BOOKING_TONE } from "../trips/types";
import type { PartnerBooking, PartnerMoney } from "./types";
import { PhoneInput } from "../../components/PhoneInput";

type PMe = PartnerMoney & { id: number; name: string; commission: number; org: { name: string; phone: string | null } };
type PTrip = { id: number; route: string; departTime: string; arriveTime: string; price: number; layout: string; total: number; free: number };
type PSeats = {
  trip: { id: number; route: string; date: string; departTime: string; price: number }; commission: number;
  stops: { id: number; name: string; time: string }[];
  layout: { name: string; floors: number; rows: number; cols: number };
  seats: { code: string; floor: number; row: number; col: number; taken: boolean; mine: { name: string; salutation: Salutation | null; phone: string } | null }[];
};

/** Làm mới dữ liệu app CTV sau khi đặt / hủy, báo lỗi bằng toast. */
function useAct<B>(fn: (b: B) => Promise<unknown>, ok: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { for (const k of ["ctv"]) qc.invalidateQueries({ queryKey: [k] }); toast(ok); },
    onError: (e: Error) => toast(e.message, "error"),
  });
}

/** /ctv: app cộng tác viên trên điện thoại. Đặt vé cho khách, xem vé đã đặt và hoa hồng của mình. */
export function PartnerApp() {
  const me = useQuery({ queryKey: ["ctv", "me"], queryFn: () => api.get<PMe>("/partner/me") });
  const [tab, setTab] = useState<"book" | "mine">("book");
  const d = me.data;
  return (
    <Frame sub={d ? `${d.name} · hoa hồng ${money(d.commission)}/vé` : undefined}>
      {me.isPending ? <Spinner full /> : !d ? <ErrorBox error={me.error} /> : (
        <>
          <section className="brand-surface relative -mx-3 -mt-3 overflow-hidden px-4 pt-1 pb-5">
            <div className="brand-glow -top-10 right-0 size-40" aria-hidden />
            <div className="relative grid grid-cols-3 gap-2 text-center">
              <Mini label="Nhà xe còn nợ bạn" value={<CountUp value={d.owed} format={money} />} strong />
              <Mini label="Chờ khách trả" value={<CountUp value={d.pending} format={money} />} />
              <Mini label="Đã nhận" value={<CountUp value={d.paidOut} format={money} />} />
            </div>
          </section>
          <div className="flex justify-center"><Segmented value={tab} onChange={setTab} options={[{ value: "book", label: "Đặt vé" }, { value: "mine", label: "Vé đã đặt" }]} /></div>
          {tab === "book" ? <BookTab commission={d.commission} onBooked={() => setTab("mine")} /> : <MineTab />}
        </>
      )}
    </Frame>
  );
}

function Mini({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="animate-fade-up rounded-2xl bg-white/8 px-1.5 py-2.5 ring-1 ring-white/10">
      <div className={`truncate text-base font-bold tabular-nums ${strong ? "text-brand-300" : "text-white"}`}>{value}</div>
      <div className="on-dark-faint text-[11px] leading-tight">{label}</div>
    </div>
  );
}

function Frame({ sub, children }: { sub?: string; children: ReactNode }) {
  const logout = useLogout();
  const me = useMe().data;
  return (
    <div className="min-h-dvh pb-10">
      <header className="brand-surface sticky top-0 z-20">
        <div className="mx-auto flex max-w-lg items-center gap-2 px-3 py-3 md:max-w-2xl">
          <div className="min-w-0 flex-1"><Logo light sub={sub ?? me?.name} /></div>
          <button type="button" className="rounded-xl p-2 hover:bg-white/10" onClick={() => logout.mutate()} aria-label="Đăng xuất"><Icon name="logout" /></button>
        </div>
      </header>
      <div className="mx-auto max-w-lg space-y-4 p-3 md:max-w-2xl md:p-4">{children}</div>
    </div>
  );
}

function BookTab({ commission, onBooked }: { commission: number; onBooked: () => void }) {
  const [date, setDate] = useState(today());
  const [tripId, setTripId] = useState<number | null>(null);
  const trips = useQuery({ queryKey: ["ctv", "trips", date], queryFn: () => api.get<PTrip[]>(`/partner/trips?date=${date}`) });
  if (tripId) return <SeatStep tripId={tripId} commission={commission} onBack={() => setTripId(null)} onBooked={onBooked} />;
  return (
    <div className="space-y-3">
      <div className="flex justify-center"><DateNav value={date} onChange={(d) => { setDate(d); setTripId(null); }} /></div>
      {trips.isPending ? <Spinner full /> : !trips.data ? <ErrorBox error={trips.error} /> : trips.data.length === 0 ? (
        <Empty icon="bus">{fmtDay(date)} không còn chuyến nào để đặt.</Empty>
      ) : (
        <ul className="stagger space-y-2">
          {trips.data.map((t) => (
            <li key={t.id}>
              <button type="button" disabled={t.free === 0} onClick={() => setTripId(t.id)} className="card card-hover w-full p-4 text-left disabled:opacity-50">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tracking-tight tabular-nums">{t.departTime}<span className="ml-1.5 text-sm font-normal text-slate-500">→ {t.arriveTime}</span></span>
                  <span className="font-bold text-brand-600">{money(t.price)}</span>
                </div>
                <div className="font-medium">{t.route}</div>
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-brand-400" style={{ width: `${((t.total - t.free) / t.total) * 100}%` }} /></div>
                  <span className={t.free <= 5 ? "font-medium text-accent-800" : ""}>{t.free === 0 ? "Hết chỗ" : `Còn ${t.free} chỗ`}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SeatStep({ tripId, commission, onBack, onBooked }: { tripId: number; commission: number; onBack: () => void; onBooked: () => void }) {
  const q = useQuery({ queryKey: ["ctv", "seats", tripId], queryFn: () => api.get<PSeats>(`/partner/trips/${tripId}/seats`), refetchInterval: 20_000 });
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [salutation, setSalutation] = useState<Salutation | null>(null);
  const [phone, setPhone] = useState("");
  const [pickup, setPickup] = useState<number | "">("");
  const [note, setNote] = useState("");
  const book = useAct(() => api.post<{ code: string }>("/partner/bookings", { tripId, seats: picked, name, salutation, phone, pickupStopId: pickup || null, note: note || null }), "Đã đặt vé cho khách");
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <><button type="button" className="btn-ghost" onClick={onBack}><Icon name="left" />Chọn chuyến khác</button><ErrorBox error={q.error} /></>;
  const d = q.data;
  const cells: SeatCell[] = d.seats.map((s) => ({ ...s, state: s.mine ? "booked" : s.taken ? "taken" : "free",
    sub: s.mine ? callName(s.mine.salutation, s.mine.name) : undefined, phone: s.mine?.phone }));
  const toggle = (s: SeatCell) => s.state === "free" && setPicked((p) => (p.includes(s.code) ? p.filter((x) => x !== s.code) : [...p, s.code]));
  return (
    <div className="space-y-3">
      <div className="card flex animate-fade-up items-center gap-3 p-3">
        <button type="button" className="btn-ghost px-2" onClick={onBack} aria-label="Chọn chuyến khác"><Icon name="left" /></button>
        <div className="min-w-0"><div className="font-semibold">{d.trip.departTime} · {d.trip.route}</div><div className="text-sm text-slate-500">{fmtDay(d.trip.date)} · {d.layout.name} · {money(d.trip.price)}</div></div>
      </div>
      <div className="card animate-fade-up space-y-3 p-3">
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><span className="size-3 rounded-sm bg-white ring-1 ring-slate-300" />Trống</span>
          <span className="inline-flex items-center gap-1"><span className="size-3 rounded-sm bg-slate-300" />Đã có người</span>
          <span className="inline-flex items-center gap-1"><span className="size-3 rounded-sm bg-sky-400" />Khách của bạn</span>
          <span className="inline-flex items-center gap-1"><span className="size-3 rounded-sm bg-brand-500" />Đang chọn</span>
        </div>
        <SeatMap key={tripId} {...d.layout} seats={cells} selected={new Set(picked)} onSeat={toggle} />
      </div>
      {picked.length > 0 && (
        <form className="card animate-fade-up space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); book.mutate(undefined, { onSuccess: () => { setPicked([]); onBooked(); } }); }}>
          <h2 className="font-semibold">Khách đi ghế {[...picked].sort().join(", ")}</h2>
          <NameField label="Họ tên khách" name={name} onName={setName} salutation={salutation} onSalutation={setSalutation} />
          <Field label="Số điện thoại khách" hint="Nhà xe gọi số này báo giờ đón"><PhoneInput value={phone} onChange={setPhone} required /></Field>
          <Field label="Điểm đón">
            <select className="input" value={pickup} onChange={(e) => setPickup(e.target.value ? Number(e.target.value) : "")}>
              {d.stops.slice(0, -1).map((s) => <option key={s.id} value={s.id}>{s.name} · khoảng {s.time}</option>)}
            </select>
          </Field>
          <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: khách ở phòng 302" /></Field>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="text-sm">
              <div>Tiền vé <b className="tabular-nums">{money(d.trip.price * picked.length)}</b> <span className="text-slate-500">(khách trả nhà xe)</span></div>
              <div className="text-ok-700">Hoa hồng của bạn <b className="tabular-nums">{money(commission * picked.length)}</b></div>
            </div>
            <button className="btn-primary shrink-0 px-5 whitespace-nowrap" disabled={book.isPending}>{book.isPending ? "Đang đặt…" : "Đặt vé"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function MineTab() {
  const q = useQuery({ queryKey: ["ctv", "bookings"], queryFn: () => api.get<PartnerBooking[]>("/partner/bookings") });
  const cancel = useAct((id: number) => api.post(`/partner/bookings/${id}/cancel`), "Đã hủy vé");
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  if (!q.data.length) return <Empty icon="ticket">Bạn chưa đặt vé nào.</Empty>;
  return (
    <ul className="stagger space-y-2">
      {q.data.map((b) => (
        <li key={b.id} className="card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold">{callName(b.salutation, b.name, true)} <span className="font-normal text-slate-500">· {fmtPhone(b.phone)}</span></div>
              <div className="text-sm text-slate-600">{b.trip.label}</div>
              <div className="text-sm text-slate-500">Mã {b.code}{b.seats.length ? ` · ghế ${b.seats.join(", ")}` : ""}</div>
            </div>
            <span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span>
          </div>
          {b.status !== "CANCELLED" && (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm">
              <span className={b.status === "PAID" ? "text-ok-700" : "text-slate-500"}>Hoa hồng {money(b.commission)}{b.status === "PAID" ? "" : " (khi khách trả tiền)"}</span>
              {b.canCancel && <button type="button" className="btn-danger min-h-8 px-2.5 py-1" disabled={cancel.isPending} onClick={() => window.confirm(`Hủy vé của ${b.name}?`) && cancel.mutate(b.id)}>Hủy vé</button>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
