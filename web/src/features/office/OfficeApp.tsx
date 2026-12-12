import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, chooseView } from "../../lib/api";
import { useLogout, useMe } from "../../lib/session";
import { addDays, callName, fmtDay, fmtPhone, money, today } from "../../lib/format";
import { Bubble } from "../../components/Bubble";
import { Icon, type IconName } from "../../components/Icon";
import { Logo } from "../../components/Shell";
import { SeatMap, SeatSummary, type SeatCell } from "../../components/SeatMap";
import { Empty, ErrorBox, Modal, Segmented, Spinner, useToast } from "../../components/ui";
import { useBoard, useSeatMap, useTicketAction, useTripBookings } from "../trips/hooks";
import { BOOKING_LABEL, BOOKING_TONE, STATUS_LABEL, STATUS_TONE, type Booking, type Trip } from "../trips/types";
import { BookingModal } from "../tickets/BookingModal";
import { Bell } from "../notifications/Bell";
import { useOpenFromPush, type Notice } from "../notifications/hooks";
import { useParcels, useParcelSearch } from "../parcels/hooks";
import { NewParcelModal, ParcelGroups, ParcelRow } from "../parcels/ParcelsPage";
import type { Parcel } from "../parcels/types";
import { SellPanel } from "../tickets/SellPanel";

type Tab = "sell" | "goods" | "find" | "holds" | "me";
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "sell", label: "Bán vé", icon: "ticket" },
  { id: "goods", label: "Hàng gửi", icon: "box" },
  { id: "find", label: "Tìm vé", icon: "search" },
  { id: "holds", label: "Giữ chỗ", icon: "clock" },
  { id: "me", label: "Tôi", icon: "users" },
];

/** Thông báo trỏ tới trang đầy đủ: mở tab tương ứng của app văn phòng. */
function officeLink(link: string, n?: Notice) {
  if (n?.kind === "hold") return "/m?tab=holds";
  const u = new URL(link, window.location.origin);
  if (u.pathname === "/tickets") return `/m${u.search}`;
  if (u.pathname === "/parcels") return `/m?tab=goods${u.search ? `&${u.search.slice(1)}` : ""}`;
  return link;
}

const useHolds = () => useQuery({ queryKey: ["holds"], queryFn: () => api.get<Booking[]>("/admin/holds"), refetchInterval: 30_000 });

/**
 * /m: app bán vé trên điện thoại cho văn phòng, phòng vé. Một tay dùng được: thanh tab dưới đáy, nút bán vé nổi ngay trên thanh tab,
 * form bán vé mở thành tấm trượt từ dưới lên. Tab giữ trong URL (?tab=) để tải lại trang vẫn ở đúng chỗ.
 */
export function OfficeApp() {
  const me = useMe().data;
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab | null) ?? "sell";
  const [open, setOpen] = useState<number | null>(null);
  const holds = useHolds();
  useOpenFromPush(officeLink);
  // thông báo nổi lên trên thanh tab
  useEffect(() => {
    document.documentElement.style.setProperty("--toast-lift", "calc(4.5rem + env(safe-area-inset-bottom))");
    return () => { document.documentElement.style.removeProperty("--toast-lift"); };
  }, []);
  const go = (t: Tab) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (t === "sell") n.delete("tab"); else n.set("tab", t);
    return n;
  }, { replace: true });
  if (!me) return null; // vừa đăng xuất
  const held = holds.data?.length ?? 0;
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="brand-surface sticky top-0 z-30 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <div className="mx-auto flex max-w-lg md:max-w-2xl items-center justify-between gap-3">
          <Logo light sub={me.org.name} />
          <div className="flex shrink-0 items-center gap-1">
          <Bell map={officeLink} />
          <button type="button" onClick={() => go("me")} aria-label="Tài khoản"
            className="pressable flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">
            {me.name.split(" ").slice(-1)[0]?.[0] ?? "?"}
          </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-lg md:max-w-2xl px-3 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <div key={tab} className="animate-fade-up">
          {tab === "sell" ? <SellTab onOpen={setOpen} /> : tab === "goods" ? <GoodsTab /> : tab === "find" ? <FindTab onOpen={setOpen} /> : tab === "holds" ? <HoldsTab onOpen={setOpen} /> : <MeTab />}
        </div>
      </main>
      <TabBar tab={tab} onTab={go} badge={{ holds: held }} />
      {open && <BookingModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Thanh tab dưới đáy, bong bóng nhảy theo tab vừa bấm. */
function TabBar({ tab, onTab, badge }: { tab: Tab; onTab: (t: Tab) => void; badge: Partial<Record<Tab, number>> }) {
  const bar = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = bar.current?.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
      if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab]);
  return (
    <nav aria-label="Chuyển mục" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div ref={bar} className="relative mx-auto grid max-w-lg md:max-w-2xl grid-cols-5 px-1 py-1.5">
        <div className="absolute inset-y-1.5 left-0" style={{ width: "100%" }}>
          <Bubble pos={box?.x ?? null} size={box?.w ?? 0} axis="x" className="bubble-light rounded-2xl" />
        </div>
        {TABS.map((t) => {
          const on = t.id === tab;
          const n = badge[t.id] ?? 0;
          return (
            <button key={t.id} type="button" data-tab={t.id} onClick={() => onTab(t.id)} aria-current={on ? "page" : undefined}
              className={`pressable relative flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-medium ${on ? "text-brand-700" : "text-slate-500"}`}>
              <span className="relative">
                <Icon name={t.icon} className="size-6" />
                {n > 0 && <span className="absolute -top-1 -right-2.5 min-w-4.5 rounded-full bg-brand-500 px-1 text-center text-[10px] leading-4.5 font-bold text-white tabular-nums">{n}</span>}
              </span>
              {t.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ---------- Bán vé ----------

const dayChip = (d: string) => {
  const n = Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${today()}T00:00:00Z`).getTime()) / 86_400_000);
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return n === 0 ? "Hôm nay" : n === 1 ? "Ngày mai" : `${w === 0 ? "CN" : `T${w + 1}`}, ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

function SellTab({ onOpen }: { onOpen: (id: number) => void }) {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? today();
  const tripId = Number(params.get("trip")) || null;
  const board = useBoard(date);
  const trips = board.data?.trips.filter((t) => t.status !== "CANCELLED") ?? [];
  const trip = trips.find((t) => t.id === tripId) ?? null;
  const set = (k: "date" | "trip", v: string | null, push = false) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v) n.set(k, v); else n.delete(k);
    if (k === "date") n.delete("trip");
    return n;
  }, { replace: !push });
  if (tripId && trip) return <TripScreen key={trip.id} trip={trip} onBack={() => set("trip", null)} onOpen={onOpen} />;
  return (
    <div className="space-y-3">
      <DayStrip date={date} onChange={(d) => set("date", d)} />
      {board.isPending ? <Spinner full /> : !board.data ? <ErrorBox error={board.error} /> : trips.length === 0 ? (
        <Empty icon="ticket">{fmtDay(date)} chưa có chuyến nào.</Empty>
      ) : (
        <ul className="space-y-2">
          {trips.map((t, i) => <li key={t.id} className="animate-fade-up" style={{ animationDelay: `${i * 30}ms` }}><TripCard trip={t} onPick={() => set("trip", String(t.id), true)} /></li>)}
        </ul>
      )}
    </div>
  );
}

/** Dải chọn ngày: 7 ngày tới, thêm ô chọn ngày khác. */
function DayStrip({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i));
  return (
    <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none]">
      {days.map((d) => (
        <button key={d} type="button" onClick={() => onChange(d)} aria-pressed={d === date}
          className={`pressable shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${d === date ? "bg-brand-500 text-white shadow-glow" : "border border-slate-200 bg-white text-slate-700"}`}>
          {dayChip(d)}
        </button>
      ))}
      <label className="relative shrink-0">
        <span className={`pressable flex items-center gap-1 rounded-full border px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${days.includes(date) ? "border-slate-200 bg-white text-slate-700" : "border-brand-500 bg-brand-500 text-white"}`}>
          {days.includes(date) ? "Ngày khác" : fmtDay(date)}
        </span>
        <input type="date" aria-label="Chọn ngày" className="absolute inset-0 opacity-0" value={date} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
    </div>
  );
}

function TripCard({ trip, onPick }: { trip: Trip; onPick: () => void }) {
  const free = trip.seats.total - trip.seats.sold;
  const pct = trip.seats.total ? Math.round((trip.seats.sold / trip.seats.total) * 100) : 0;
  return (
    <button type="button" onClick={onPick} className={`card pressable block w-full p-3.5 text-left ${trip.status === "DEPARTED" || trip.status === "ARRIVED" ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-bold tracking-tight text-slate-900"><span className="text-brand-700">{trip.departTime}</span> · <span className="text-base">{trip.route.name}</span></div>
          <div className="truncate text-xs text-slate-500">{trip.vehicle?.plate ?? "Chưa xếp xe"} · {money(trip.price)}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-xl font-bold tabular-nums ${free === 0 ? "text-slate-400" : "text-slate-900"}`}>{free}</div>
          <div className="text-[11px] text-slate-500">chỗ trống</div>
        </div>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {trip.status !== "SCHEDULED" && <span className={`badge ${STATUS_TONE[trip.status]}`}>{STATUS_LABEL[trip.status]}</span>}
        {trip.seats.held > 0 && <span className="badge bg-accent-100 text-accent-800">{trip.seats.held} giữ chỗ online</span>}
        {trip.seats.unpaid > 0 && <span className="badge bg-sky-100 text-sky-800">{trip.seats.unpaid} chưa thu</span>}
        {trip.warnings.length > 0 && <span className="badge bg-accent-100 text-accent-800"><Icon name="alert" className="size-3.5" />{trip.warnings.length} cảnh báo</span>}
      </div>
    </button>
  );
}

function TripScreen({ trip, onBack, onOpen }: { trip: Trip; onBack: () => void; onOpen: (id: number) => void }) {
  const map = useSeatMap(trip.id);
  const [picked, setPicked] = useState<string[]>([]);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useState<"seats" | "list">("seats");
  const toast = useToast();
  const onSale = trip.status === "SCHEDULED" || trip.status === "BOARDING";
  const head = (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onBack} className="pressable -ml-1 rounded-xl p-2 text-slate-600 hover:bg-slate-100" aria-label="Về danh sách chuyến"><Icon name="left" /></button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-lg font-bold tracking-tight text-slate-900"><span className="text-brand-700">{trip.departTime}</span> · {trip.route.name}</div>
        <div className="truncate text-xs text-slate-500">{fmtDay(trip.date)} · {trip.vehicle?.plate ?? "chưa xếp xe"} · {money(trip.price)}</div>
      </div>
    </div>
  );
  if (map.isPending) return <div className="space-y-3">{head}<Spinner full /></div>;
  if (!map.data) return <div className="space-y-3">{head}<ErrorBox error={map.error} /></div>;
  const cells: SeatCell[] = map.data.seats.map((s) => ({
    ...s,
    state: !s.ticket ? "free" : s.ticket.status === "HOLD" ? "hold" : s.ticket.status === "PAID" ? "paid" : "booked",
    sub: s.ticket ? (s.ticket.noShow ? "không có mặt" : callName(s.ticket.salutation, s.ticket.name)) : undefined, phone: s.ticket?.phone || undefined, boarded: s.ticket?.boarded,
  }));
  const tap = (s: SeatCell) => {
    const t = map.data.seats.find((x) => x.code === s.code)?.ticket;
    if (t) return onOpen(t.bookingId);
    if (!onSale) return toast(`Chuyến ${STATUS_LABEL[trip.status].toLowerCase()}, không bán thêm vé`, "error");
    setPicked((p) => (p.includes(s.code) ? p.filter((x) => x !== s.code) : [...p, s.code]));
  };
  const seats = [...picked].sort();
  return (
    <div className="space-y-3">
      {head}
      {trip.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl bg-accent-100 px-3 py-2 text-sm text-accent-800">
          {trip.warnings.map((w) => <li key={w} className="flex gap-2"><Icon name="alert" className="mt-0.5 size-4 shrink-0" />{w}</li>)}
        </ul>
      )}
      <Segmented value={view} onChange={setView} options={[{ value: "seats", label: "Sơ đồ ghế" }, { value: "list", label: `Khách (${trip.seats.sold})` }]} />
      {view === "seats" ? (
        <div className="card space-y-4 p-3">
          <SeatSummary seats={cells} picked={picked.length} />
          <SeatMap key={trip.id} {...map.data.layout} seats={cells} selected={new Set(picked)} onSeat={tap} />
          {onSale && picked.length === 0 && <p className="text-center text-xs text-slate-500">Chạm ghế trống để bán, chạm ghế có khách để xem vé.</p>}
        </div>
      ) : <Passengers tripId={trip.id} onOpen={onOpen} />}
      {/* nút bán nổi ngay trên thanh tab; chừa chỗ để hàng ghế cuối không bị che */}
      {picked.length > 0 && <div className="h-20" aria-hidden />}
      {picked.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 px-3">
          <div className="mx-auto flex max-w-lg md:max-w-2xl animate-sheet-up items-center gap-3 rounded-2xl bg-slate-900 p-2 pl-4 text-white shadow-lift">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">Ghế {seats.join(", ")}</div>
              <div className="text-xs text-white/70 tabular-nums">{picked.length} vé · {money(picked.length * trip.price)}</div>
            </div>
            <button type="button" className="pressable rounded-xl px-2 py-2 text-sm text-white/70" onClick={() => setPicked([])}>Bỏ chọn</button>
            <button type="button" className="btn-primary" onClick={() => setSheet(true)}>Bán vé</button>
          </div>
        </div>
      )}
      {sheet && picked.length > 0 && (
        <Modal title={`Bán ${seats.length} vé: ${seats.join(", ")}`} onClose={() => setSheet(false)}>
          <SellPanel bare trip={trip} seats={seats} onClear={() => { setPicked([]); setSheet(false); }} onDone={(b) => {
            setSheet(false);
            setPicked([]);
            const who = `ghế ${b.seats.map((s) => s.code).join(", ")} cho ${callName(b.salutation, b.name)}`;
            toast(b.status === "PAID" ? `Đã bán ${who}, đã thu ${b.payMethod === "TRANSFER" ? "chuyển khoản" : "tiền mặt"}` : `Đã đặt ${who}, thu sau`);
          }} />
        </Modal>
      )}
    </div>
  );
}

function Passengers({ tripId, onOpen }: { tripId: number; onOpen: (id: number) => void }) {
  const q = useTripBookings(tripId);
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const live = q.data.filter((b) => b.status !== "CANCELLED");
  if (!live.length) return <Empty icon="users">Chuyến chưa có khách.</Empty>;
  const owe = live.reduce((s, b) => s + b.total - b.paidAmount, 0);
  return (
    <div className="space-y-2">
      <div className="px-1 text-sm text-slate-600">{live.reduce((n, b) => n + b.seats.length, 0)} khách · còn phải thu <b className="tabular-nums">{money(owe)}</b></div>
      {live.map((b) => <BookingCard key={b.id} b={b} onOpen={onOpen} />)}
    </div>
  );
}

/** Một vé dạng thẻ: chạm để mở, nút gọi khách. */
function BookingCard({ b, onOpen, showTrip, extra }: { b: Booking; onOpen: (id: number) => void; showTrip?: boolean; extra?: ReactNode }) {
  return (
    <div className="card p-3">
      <div className="flex items-start gap-3">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(b.id)}>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-1.5 py-0.5 text-sm font-bold text-slate-800 tabular-nums">{[...b.seats.map((s) => s.code), ...b.cancelledSeats].join(", ")}</span>
            <span className="truncate font-semibold text-slate-900">{callName(b.salutation, b.name, true)}</span>
          </div>
          <div className="mt-1 truncate text-xs text-slate-500">
            {showTrip ? `${b.trip.label} · ` : ""}{b.pickup ? `Đón ${b.pickup.name}` : "Đón ở bến"}{b.dropoff ? ` → ${b.dropoff.name}` : ""}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span>
            {b.status !== "PAID" && b.status !== "CANCELLED" && <span className="text-slate-600 tabular-nums">còn thu {money(b.total - b.paidAmount)}</span>}
            <span className="text-slate-400">{b.code}</span>
          </div>
        </button>
        {b.phone && <a href={`tel:${b.phone}`} className="pressable flex shrink-0 flex-col items-center gap-0.5 rounded-xl bg-ok-50 px-3 py-2 text-[11px] font-medium text-ok-700" aria-label={`Gọi ${fmtPhone(b.phone)}`}>
          <Icon name="phone" className="size-5" />Gọi
        </a>}
      </div>
      {extra}
    </div>
  );
}

// ---------- Hàng gửi ----------

/** Nhận hàng ở quầy, tra đơn khi người nhận tới lấy, giao và thu cước. Ngày dùng chung với tab Bán vé (?date=). */
function GoodsTab() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? today();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const day = useParcels(date);
  const term = q.trim();
  const found = useParcelSearch(term);
  const list = day.data ?? [];
  const live = list.filter((p) => p.status !== "CANCELLED");
  const count = (s: Parcel["status"]) => live.filter((p) => p.status === s).length;
  const owed = live.reduce((s, p) => s + p.toCollect, 0);
  const setDate = (d: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("date", d); n.delete("trip"); return n; }, { replace: true });
  return (
    <div className="space-y-3">
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-5 text-slate-400" />
        <input className="input h-12 rounded-2xl pl-10 text-base" type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Mã đơn, SĐT người gửi hoặc nhận" aria-label="Tìm đơn hàng" />
      </div>
      {term.length >= 3 ? (
        found.isPending ? <Spinner full /> : !found.data ? <ErrorBox error={found.error} /> : !found.data.length ? <Empty icon="search">Không thấy đơn hàng nào khớp "{term}".</Empty> : (
          <ul className="space-y-2">{found.data.map((p) => <ParcelRow key={p.id} p={p} showTrip />)}</ul>
        )
      ) : (
        <>
          <DayStrip date={date} onChange={setDate} />
          {day.isPending ? <Spinner full /> : !day.data ? <ErrorBox error={day.error} /> : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                {[["Chờ lên xe", count("WAITING")], ["Trên xe", count("LOADED")], ["Đã giao", count("DELIVERED")]].map(([label, n]) => (
                  <div key={label} className="card px-2 py-2.5"><div className="text-xl font-bold text-slate-900 tabular-nums">{n}</div><div className="text-xs text-slate-500">{label}</div></div>
                ))}
              </div>
              {owed > 0 && <p className="px-1 text-sm text-slate-600">Còn <b className="tabular-nums text-accent-800">{money(owed)}</b> cước người nhận trả khi lấy hàng.</p>}
              {list.length === 0 ? <Empty icon="box">{fmtDay(date)} chưa có hàng gửi. Bấm Nhận hàng để ghi đơn đầu tiên.</Empty> : <ParcelGroups list={list} />}
            </>
          )}
        </>
      )}
      {/* nút nhận hàng nổi ngay trên thanh tab */}
      <div className="h-16" aria-hidden />
      <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 px-3">
        <div className="mx-auto flex max-w-lg md:max-w-2xl justify-end">
          <button type="button" className="btn-primary shadow-lift" onClick={() => setAdding(true)}><Icon name="plus" />Nhận hàng</button>
        </div>
      </div>
      {adding && <NewParcelModal date={date} onClose={() => setAdding(false)} />}
    </div>
  );
}

// ---------- Tìm vé ----------

function FindTab({ onOpen }: { onOpen: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const r = useQuery({ queryKey: ["searchBookings", term], queryFn: () => api.get<Booking[]>(`/admin/bookings?q=${encodeURIComponent(term)}`), enabled: term.length >= 2 });
  return (
    <div className="space-y-3">
      <form className="relative" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); (document.activeElement as HTMLElement | null)?.blur(); }}>
        <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-5 text-slate-400" />
        <input className="input h-12 rounded-2xl pl-10 text-base" type="search" enterKeyHint="search" autoFocus value={q}
          onChange={(e) => { setQ(e.target.value); if (!e.target.value) setTerm(""); }} placeholder="Mã vé, số điện thoại, tên khách" aria-label="Tìm vé" />
      </form>
      {term.length < 2 ? <p className="px-1 text-sm text-slate-500">Gõ ít nhất 2 ký tự rồi bấm tìm. Ví dụ 4 số cuối điện thoại của khách.</p>
        : r.isPending ? <Spinner full /> : !r.data ? <ErrorBox error={r.error} /> : !r.data.length ? <Empty icon="search">Không tìm thấy vé nào.</Empty> : (
          <div className="space-y-2">{r.data.map((b) => <BookingCard key={b.id} b={b} onOpen={onOpen} showTrip />)}</div>
        )}
    </div>
  );
}

// ---------- Giữ chỗ online ----------

function HoldsTab({ onOpen }: { onOpen: (id: number) => void }) {
  const q = useHolds();
  const confirm = useTicketAction((id: number) => api.post(`/admin/bookings/${id}/confirm`), "Đã xác nhận vé");
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  if (!q.data.length) return <Empty icon="clock">Không có khách nào đang giữ chỗ online chờ xác nhận.</Empty>;
  return (
    <div className="space-y-2">
      <p className="px-1 text-sm text-slate-600">Khách đặt online đang giữ chỗ. Gọi khách rồi xác nhận, quá giờ giữ thì ghế tự nhả.</p>
      {q.data.map((b) => {
        const left = b.holdUntil ? Math.max(0, Math.round((new Date(b.holdUntil).getTime() - Date.now()) / 60_000)) : 0;
        return (
          <BookingCard key={b.id} b={b} onOpen={onOpen} showTrip extra={
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
              <span className={`text-xs font-medium ${left <= 10 ? "text-red-700" : "text-accent-800"}`}><Icon name="clock" className="mr-1 inline size-3.5" />còn {left} phút</span>
              <button type="button" className="btn-soft" disabled={confirm.isPending} onClick={() => confirm.mutate(b.id)}>Xác nhận</button>
            </div>
          } />
        );
      })}
    </div>
  );
}

// ---------- Tôi ----------

function MeTab() {
  const me = useMe().data!;
  const logout = useLogout();
  const nav = useNavigate();
  const row = "pressable flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm text-slate-800";
  return (
    <div className="space-y-3">
      <div className="card flex items-center gap-3 p-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-500 text-lg font-bold text-white">{me.name.split(" ").slice(-1)[0]?.[0] ?? "?"}</span>
        <div className="min-w-0">
          <div className="truncate font-semibold text-slate-900">{me.name}</div>
          <div className="truncate text-sm text-slate-500">{me.roleLabel} · {fmtPhone(me.phone)}</div>
          <div className="truncate text-xs text-slate-500">{me.org.name}</div>
        </div>
      </div>
      <div className="card divide-y divide-slate-100 overflow-hidden">
        <button type="button" className={row} onClick={() => { chooseView("full"); nav("/"); }}><Icon name="home" className="size-5 text-slate-500" /><span className="flex-1">Dùng bản đầy đủ</span><Icon name="right" className="size-4 text-slate-400" /></button>
        <a href={`/book/${me.org.publicSlug}`} target="_blank" rel="noreferrer" className={row}><Icon name="route" className="size-5 text-slate-500" /><span className="flex-1">Trang đặt vé của khách</span><Icon name="right" className="size-4 text-slate-400" /></a>
      </div>
      <button type="button" className="btn-ghost w-full text-red-700" disabled={logout.isPending} onClick={() => logout.mutate()}><Icon name="logout" />Đăng xuất</button>
    </div>
  );
}
