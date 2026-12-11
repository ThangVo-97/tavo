import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { callName, fmtDay, fmtPhone, money, today } from "../../lib/format";
import { Icon } from "../../components/Icon";
import { SeatMap, SeatSummary, type SeatCell } from "../../components/SeatMap";
import { DateNav, Empty, ErrorBox, PageTitle, Segmented, Spinner, useToast, CountUp } from "../../components/ui";
import { useBoard, useSeatMap, useTripBookings } from "../trips/hooks";
import { BOOKING_LABEL, BOOKING_TONE, STATUS_LABEL, type Booking, type Trip } from "../trips/types";
import { BookingModal } from "./BookingModal";
import { MultiDay } from "./MultiDay";
import { SellPanel } from "./SellPanel";
import { TripList } from "./TripList";

/** /tickets: quầy vé. Chọn ngày → chuyến → bấm ghế trống để bán, bấm ghế đã bán để xem vé. */
export function TicketsPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? today();
  const board = useBoard(date);
  const trips = board.data?.trips.filter((t) => t.status !== "CANCELLED") ?? [];
  const tripId = Number(params.get("trip")) || trips.find((t) => t.status === "SCHEDULED" || t.status === "BOARDING")?.id || trips[0]?.id || null;
  const trip = trips.find((t) => t.id === tripId) ?? null;
  const set = (k: string, v: string | null) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v) n.set(k, v); else n.delete(k);
    if (k === "date") n.delete("trip");
    return n;
  }, { replace: true });
  const [open, setOpen] = useState<number | null>(null);
  const multi = params.get("view") === "days";
  const setView = (v: "day" | "days") => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v === "days") n.set("view", "days"); else n.delete("view");
    return n;
  }, { replace: true });
  /** bấm một ô ở bảng nhiều ngày: mở ngày đó, chọn chuyến đó */
  const pick = (d: string, id: number) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.delete("view");
    n.set("date", d);
    n.set("trip", String(id));
    return n;
  });
  return (
    <div>
      <PageTitle title="Bán vé" sub={multi ? "Chỗ trống nhiều ngày: bấm một ô để mở sơ đồ ghế" : fmtDay(date)} actions={<BookingSearch onOpen={setOpen} />} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented value={multi ? "days" : "day"} onChange={setView} options={[{ value: "day", label: "Theo ngày" }, { value: "days", label: "Nhiều ngày" }]} />
        {!multi && <DateNav value={date} onChange={(d) => set("date", d)} />}
      </div>
      {multi ? <MultiDay from={date} onFrom={(d) => set("date", d)} onPick={pick} /> : board.isPending ? <Spinner full /> : !board.data ? <ErrorBox error={board.error} /> : trips.length === 0 ? (
        <Empty icon="ticket">Ngày này chưa có chuyến nào. Thêm lịch chạy ở mục Tuyến, lịch chạy hoặc thêm chuyến tăng cường ở Điều xe.</Empty>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto">
            <TripList trips={trips} value={tripId} onChange={(id) => set("trip", String(id))} />
          </div>
          {trip && <TripDesk key={trip.id} trip={trip} onOpen={setOpen} />}
        </div>
      )}
      {open && <BookingModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function TripDesk({ trip, onOpen }: { trip: Trip; onOpen: (bookingId: number) => void }) {
  const map = useSeatMap(trip.id);
  const [picked, setPicked] = useState<string[]>([]);
  const [tab, setTab] = useState<"seats" | "list">("seats");
  const toast = useToast();
  const onSale = trip.status === "SCHEDULED" || trip.status === "BOARDING";
  if (map.isPending) return <Spinner full />;
  if (!map.data) return <ErrorBox error={map.error} />;
  const cells: SeatCell[] = map.data.seats.map((s) => ({
    ...s,
    state: !s.ticket ? "free" : s.ticket.status === "HOLD" ? "hold" : s.ticket.status === "PAID" ? "paid" : "booked",
    sub: s.ticket ? (s.ticket.noShow ? "không có mặt" : callName(s.ticket.salutation, s.ticket.name)) : undefined, phone: s.ticket?.phone || undefined, boarded: s.ticket?.boarded,
    tip: s.ticket ? [callName(s.ticket.salutation, s.ticket.name, true), ...(s.ticket.phone ? [fmtPhone(s.ticket.phone)] : []), ...(s.ticket.noShow ? ["Tài xế báo không có mặt ở điểm đón"] : []), `Đón: ${s.ticket.pickup ?? "bến xuất phát"}`, ...(s.ticket.partner ? [`Qua CTV: ${s.ticket.partner}`] : []), ...(s.ticket.note ? [s.ticket.note] : [])] : undefined,
  }));
  const tap = (s: SeatCell) => {
    const t = map.data.seats.find((x) => x.code === s.code)?.ticket;
    if (t) return onOpen(t.bookingId);
    if (!onSale) return toast(`Chuyến ${STATUS_LABEL[trip.status].toLowerCase()}, không bán thêm vé`, "error");
    setPicked((p) => (p.includes(s.code) ? p.filter((x) => x !== s.code) : [...p, s.code]));
  };
  const free = trip.seats.total - trip.seats.sold;
  return (
    <div className="min-w-0 space-y-4">
      <div className="card animate-fade-up p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xl font-bold tracking-tight text-slate-900"><span className="text-brand-700">{trip.departTime}</span> · {trip.route.name}</div>
            <div className="text-sm text-slate-500">
              {trip.vehicle?.plate ?? "Chưa xếp xe"} · {trip.crew.filter((c) => c.role === "DRIVER").map((c) => c.name).join(", ") || "chưa có tài xế"} · giá {money(trip.price)}
            </div>
          </div>
          <div className="text-right text-sm">
            <div><b className="text-2xl tabular-nums text-slate-900"><CountUp value={free} /></b> chỗ trống / {trip.seats.total}</div>
            {trip.seats.held > 0 && <div className="text-accent-800">{trip.seats.held} chỗ giữ online chờ xác nhận</div>}
          </div>
        </div>
        {trip.warnings.length > 0 && (
          <ul className="mt-3 animate-fade-up space-y-1 rounded-xl bg-accent-100 px-3 py-2 text-sm text-accent-800">
            {trip.warnings.map((w) => <li key={w} className="flex gap-2"><Icon name="alert" className="mt-0.5 size-4" />{w}</li>)}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={tab} onChange={setTab} options={[{ value: "seats", label: "Sơ đồ ghế" }, { value: "list", label: `Danh sách khách (${trip.seats.sold})` }]} />
      </div>
      {tab === "seats" ? (
        <>
          <div className="card animate-fade-up space-y-5 p-3 sm:p-6 md:p-4 xl:p-6">
            <SeatSummary seats={cells} picked={picked.length} />
            <SeatMap key={trip.id} {...map.data.layout} seats={cells} selected={new Set(picked)} onSeat={tap} />
          </div>
          {picked.length > 0 && <div className="animate-fade-up"><SellPanel key={picked.join()} trip={trip} seats={[...picked].sort()} onClear={() => setPicked([])} onDone={(b) => {
            setPicked([]);
            // bán xong chỉ báo, không mở vé (đặt chỗ thu sau thì thu khi lên xe hoặc khách chuyển khoản sau); muốn xem thì bấm vào ghế
            const who = `ghế ${b.seats.map((s) => s.code).join(", ")} cho ${callName(b.salutation, b.name)}`;
            toast(b.status === "PAID" ? `Đã bán ${who}, đã thu ${b.payMethod === "TRANSFER" ? "chuyển khoản" : "tiền mặt"}` : `Đã đặt ${who}, thu sau`);
          }} /></div>}
          {picked.length === 0 && onSale && <p className="text-center text-sm text-slate-500">Bấm ghế trống để bán, bấm ghế đã có người để xem vé.</p>}
        </>
      ) : <PassengerList tripId={trip.id} onOpen={onOpen} />}
    </div>
  );
}

function PassengerList({ tripId, onOpen }: { tripId: number; onOpen: (id: number) => void }) {
  const q = useTripBookings(tripId);
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const live = q.data.filter((b) => b.status !== "CANCELLED");
  if (!live.length) return <Empty icon="users">Chuyến chưa có khách.</Empty>;
  const rows = live.flatMap((b) => b.seats.map((s) => ({ b, s }))).sort((x, y) => (x.b.pickup?.name ?? "").localeCompare(y.b.pickup?.name ?? "") || x.s.code.localeCompare(y.s.code));
  const owe = live.reduce((s, b) => s + b.total - b.paidAmount, 0);
  return (
    <div className="card overflow-x-auto">
      <div className="flex items-center justify-between gap-2 px-4 py-3 print:hidden">
        <span className="text-sm text-slate-600">{rows.length} khách · còn phải thu <b className="tabular-nums">{money(owe)}</b></span>
        <button type="button" className="btn-ghost" onClick={() => window.print()}><Icon name="print" />In danh sách</button>
      </div>
      <table className="w-full min-w-[40rem] text-sm">
        <thead><tr><th className="th">Ghế</th><th className="th">Khách</th><th className="th">Đón</th><th className="th">Trả</th><th className="th">Vé</th><th className="th text-right">Còn thu</th></tr></thead>
        <tbody>
          {rows.map(({ b, s }) => (
            <tr key={s.ticketId} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(b.id)}>
              <td className="td font-semibold">{s.code}{s.boarded && <span className="ml-1 text-brand-600" title="Đã lên xe">✓</span>}</td>
              <td className="td">{b.name}<div className="text-xs text-slate-500">{fmtPhone(b.phone)}</div></td>
              <td className="td">{b.pickup?.name ?? "--"}</td>
              <td className="td">{b.dropoff?.name ?? "--"}</td>
              <td className="td"><span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span><div className="text-xs text-slate-500">{b.code}</div></td>
              <td className="td text-right tabular-nums">{b.status === "PAID" ? "--" : money(s.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tìm vé theo mã, SĐT, tên khách. */
function BookingSearch({ onOpen }: { onOpen: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const r = useQuery({ queryKey: ["searchBookings", term], queryFn: () => api.get<Booking[]>(`/admin/bookings?q=${encodeURIComponent(term)}`), enabled: term.length >= 2 });
  return (
    <div className="relative w-full sm:w-80">
      <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }}>
        <Icon name="search" className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
        <input className="input pl-9" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setTerm(""); }} placeholder="Tìm vé: mã, SĐT, tên khách" aria-label="Tìm vé" />
      </form>
      {term.length >= 2 && (
        <div className="absolute right-0 z-20 mt-1 max-h-96 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg sm:w-[28rem]">
          {r.isPending ? <div className="p-4"><Spinner /></div> : !r.data?.length ? <p className="p-4 text-sm text-slate-500">Không tìm thấy vé nào.</p> : (
            <ul className="divide-y divide-slate-100">
              {r.data.map((b) => (
                <li key={b.id}>
                  <button type="button" className="w-full px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => { onOpen(b.id); setTerm(""); }}>
                    <div className="flex justify-between gap-2 text-sm"><b>{b.name}</b><span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span></div>
                    <div className="text-xs text-slate-500">{b.code} · {fmtPhone(b.phone)} · {b.trip.label} · ghế {[...b.seats.map((s) => s.code), ...b.cancelledSeats].join(", ")}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
