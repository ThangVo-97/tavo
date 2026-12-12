import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { addDays, fmtDay, fmtPhone, money, today, WEEKDAYS } from "../../lib/format";
import { useLogout, useMe } from "../../lib/session";
import { Icon, type IconName } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { Empty, ErrorBox, Field, Modal, Spinner, useToast } from "../../components/ui";
import { PhoneInput } from "../../components/PhoneInput";
import { STATUS_LABEL, STATUS_TONE, type Channel, type TripStatus } from "../trips/types";
import { ParcelForm, type ParcelBody } from "../parcels/ParcelForm";
import type { Parcel } from "../parcels/types";
import { Bell } from "../notifications/Bell";
import { useOpenFromPush } from "../notifications/hooks";

type MyTrip = { id: number; date: string; departTime: string; arriveTime: string; route: string; status: TripStatus; plate: string | null; myRole: "DRIVER" | "ASSISTANT"; crew: { name: string; phone: string; role: string }[]; passengers: number; boarded: number; parcels: number };
type Passenger = {
  ticketId: number; bookingId: number; code: string; seat: string; name: string; phone: string; note: string | null; pickup: string | null; pickupTime: string; dropoff: string | null;
  status: "HOLD" | "BOOKED" | "PAID"; channel: Channel; toCollect: number; boarded: boolean; noShow: boolean;
  price: number; payMethod: "CASH" | "TRANSFER" | null; collectedBy: string | null;
  /** ghế khác cùng lượt đặt: thu chung một lần */
  sameBooking: string[];
};
type Manifest = {
  trip: { id: number; route: string; date: string; departTime: string; status: TripStatus; plate: string | null; price: number; stops: { id: number; name: string; time: string }[]; officePhone: string | null };
  seats: { code: string; free: boolean }[];
  passengers: Passenger[];
  expenses: { id: number; category: string; amount: number; note: string | null; by: string | null }[];
  incidents: { id: number; kind: "BREAKDOWN" | "TRAFFIC" | "ACCIDENT" | "OTHER"; note: string | null; by: string; at: string; resolved: boolean }[];
  parcels: Omit<Parcel, "trip">[];
};

const EXP = { FUEL: "Đổ dầu", TOLL: "Cầu đường", PARKING: "Bến bãi", REPAIR: "Sửa xe dọc đường", OTHER: "Khác" } as const;

/** Bề rộng app tài xế: điện thoại một cột; iPad dọc rộng ra, iPad ngang chia cột. */
const WIDE = "md:max-w-3xl lg:max-w-6xl";

/** iPad: phóng to cả app tài xế (class big-touch trên <html>, xem index.css); rời app thì trả lại cỡ thường. */
function useBigTouch() {
  useLayoutEffect(() => {
    document.documentElement.classList.add("big-touch");
    return () => document.documentElement.classList.remove("big-touch");
  }, []);
}

const sameLink = (l: string) => l;

function DriverFrame({ title, back, children }: { title: string; back?: boolean; children: React.ReactNode }) {
  const me = useMe().data;
  const logout = useLogout();
  useBigTouch();
  useOpenFromPush(sameLink);
  if (!me) return null; // vừa đăng xuất
  return (
    <div className="min-h-dvh pb-8">
      <header className="brand-surface sticky top-0 z-20 shadow-lift">
        <div className={`mx-auto flex max-w-lg items-center gap-2 px-3 py-3 ${WIDE}`}>
        {back && <Link to="/driver" className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Về danh sách chuyến"><Icon name="left" /></Link>}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{title}</div>
          <div className="truncate text-xs on-dark-faint">{me.name} · {me.roleLabel}</div>
        </div>
        <Bell />
        {!back && <button type="button" className="rounded-lg p-2 hover:bg-white/10" onClick={() => logout.mutate()} aria-label="Đăng xuất"><Icon name="logout" /></button>}
        </div>
      </header>
      <div className={`mx-auto max-w-lg space-y-3 p-3 md:p-5 ${WIDE}`}>{children}</div>
    </div>
  );
}

/** Nhãn ngày gần gũi: hôm nay, ngày mai, còn lại thì thứ và ngày. */
const dayLabel = (d: string) => (d === today() ? "Hôm nay" : d === addDays(today(), 1) ? "Ngày mai" : d === addDays(today(), -1) ? "Hôm qua" : fmtDay(d));

/**
 * /driver: chuyến của tài xế / phụ xe, hôm qua tới 7 ngày tới. Gọn cho người đang lái:
 * trên cùng một thẻ lớn cho chuyến đang chạy (hoặc chuyến kế tiếp), dưới là lịch các ngày tới mỗi chuyến một dòng; chuyến đã chạy gom lại.
 */
export function DriverHome() {
  const q = useQuery({ queryKey: ["driverTrips"], queryFn: () => api.get<MyTrip[]>("/driver/trips"), refetchInterval: 60_000 });
  const [showPast, setShowPast] = useState(false);
  const all = q.data ?? [];
  const past = all.filter((t) => t.status === "ARRIVED" || (t.date < today() && t.status === "SCHEDULED"));
  const live = all.filter((t) => t.status === "BOARDING" || t.status === "DEPARTED");
  const ahead = all.filter((t) => t.status === "SCHEDULED" && t.date >= today());
  const hero = live[0] ?? ahead[0];
  const rest = [...live, ...ahead].filter((t) => t !== hero);
  return (
    <DriverFrame title="Chuyến của tôi">
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : all.length === 0 ? <Empty icon="bus">Bạn chưa được xếp chuyến nào trong 7 ngày tới.</Empty> : (
        <div className="mx-auto max-w-3xl space-y-5">
          {hero ? <HeroTrip t={hero} live={live.includes(hero)} /> : <Empty icon="bus">Chưa có chuyến nào sắp chạy.</Empty>}
          {rest.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-600">Lịch sắp tới</h2>
              <div className="card animate-fade-up overflow-hidden">
                <ul className="divide-y divide-slate-100">{rest.map((t, i) => <TripRow key={t.id} t={t} withDay={i === 0 || rest[i - 1].date !== t.date} />)}</ul>
              </div>
            </section>
          )}
          {past.length > 0 && (
            <section>
              <button type="button" className="flex w-full items-center justify-between rounded-xl px-1 py-2 text-sm font-semibold text-slate-600" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast}>
                Chuyến đã chạy ({past.length})<Icon name="right" className={`size-4 transition-transform ${showPast ? "rotate-90" : ""}`} />
              </button>
              {showPast && (
                <div className="card animate-fade-up overflow-hidden">
                  <ul className="divide-y divide-slate-100">{[...past].reverse().map((t, i, l) => <TripRow key={t.id} t={t} withDay={i === 0 || l[i - 1].date !== t.date} />)}</ul>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </DriverFrame>
  );
}

/** Tên đọc được của một chuyến: "Thứ năm, 10/12 07:30 Phú Yên – Sài Gòn, 12 khách, chờ chạy". */
const tripName = (t: MyTrip) => `${fmtDay(t.date)} ${t.departTime} ${t.route}, ${t.passengers} khách, ${STATUS_LABEL[t.status].toLowerCase()}`;

/** Chuyến đang chạy hoặc kế tiếp: thẻ lớn, bấm vào để làm việc trên xe. */
function HeroTrip({ t, live }: { t: MyTrip; live: boolean }) {
  return (
    <Link to={`/driver/trips/${t.id}`} aria-label={tripName(t)} className="brand-surface relative block animate-fade-up overflow-hidden rounded-3xl p-5 shadow-lift active:scale-[0.99]">
      <div className="brand-glow -top-16 -right-10 size-48" aria-hidden />
      <div className="relative">
        <div className="flex items-center justify-between gap-2 text-sm on-dark-muted">
          <span>{live ? "Đang chạy" : "Chuyến kế tiếp"} · {dayLabel(t.date)}</span>
          {live && <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>}
        </div>
        <div className="mt-2 flex items-baseline gap-2 tabular-nums">
          <span className="text-4xl font-bold tracking-tight text-white">{t.departTime}</span>
          <span className="on-dark-faint">→ {t.arriveTime}</span>
        </div>
        <div className="mt-1 text-lg font-semibold text-white">{t.route}</div>
        <div className="mt-1 text-sm on-dark-muted">{t.plate ?? "Chưa xếp xe"} · {t.passengers} khách{t.boarded ? ` · ${t.boarded} đã lên` : ""}{t.parcels ? ` · ${t.parcels} đơn hàng` : ""} · {t.myRole === "DRIVER" ? "lái xe" : "phụ xe"}</div>
        {t.crew.length > 0 && <div className="text-sm on-dark-faint">Cùng chuyến: {t.crew.map((c) => c.name).join(", ")}</div>}
        <div className="btn-primary mt-4 w-full py-3 text-base">{live ? "Tiếp tục chuyến" : "Mở chuyến"}<Icon name="right" /></div>
      </div>
    </Link>
  );
}

/** Ngày ngắn: "Hôm nay", "Ngày mai", "T6 11/12". */
const shortDay = (d: string) => {
  if (d === today()) return "Hôm nay";
  if (d === addDays(today(), 1)) return "Ngày mai";
  const w = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  return `${WEEKDAYS[w].short} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

/** Một chuyến trong lịch: một dòng gọn, ngày ghi ở dòng đầu của mỗi ngày. */
function TripRow({ t, withDay }: { t: MyTrip; withDay?: boolean }) {
  return (
    <li>
      <Link to={`/driver/trips/${t.id}`} aria-label={tripName(t)} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 active:bg-slate-100">
        <div className="w-20 shrink-0 text-xs font-medium text-slate-500">{withDay ? shortDay(t.date) : ""}</div>
        <div className="w-14 shrink-0 text-lg font-bold tabular-nums text-slate-900">{t.departTime}</div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-slate-800">{t.route}</div>
          <div className="truncate text-sm text-slate-500">{t.plate ?? "Chưa xếp xe"} · {t.passengers} khách{t.parcels ? ` · ${t.parcels} đơn hàng` : ""}{t.myRole === "ASSISTANT" ? " · phụ xe" : ""}</div>
        </div>
        {t.status !== "SCHEDULED" && <span className={`badge shrink-0 ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>}
        <Icon name="right" className="size-4 shrink-0 text-slate-300" />
      </Link>
    </li>
  );
}

/** Đường dẫn Google Maps tìm một điểm đón / trả theo tên. */
const mapsUrl = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
const INCIDENT = { BREAKDOWN: "Hỏng xe", TRAFFIC: "Kẹt xe, chậm giờ", ACCIDENT: "Va chạm, tai nạn", OTHER: "Khác" } as const;

/**
 * /driver/trips/:id: mọi việc trên xe. Danh sách khách theo điểm đón (lên xe, không đi, đổi ghế, thu tiền mặt), báo đón khách / xuất bến / tới nơi,
 * bán cho khách vẫy dọc đường, chỉ đường tới điểm đón kế tiếp, gọi văn phòng, báo sự cố, ghi chi phí dọc đường.
 */
export function DriverTrip() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["manifest", id], queryFn: () => api.get<Manifest>(`/driver/trips/${id}`), refetchInterval: 30_000 });
  const act = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown; ok?: string }) => api.post(`/driver/trips/${id}${url}`, body),
    onSuccess: (_r, v) => { qc.invalidateQueries({ queryKey: ["manifest", id] }); qc.invalidateQueries({ queryKey: ["driverTrips"] }); if (v.ok) toast(v.ok); },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const [filter, setFilter] = useState<"all" | "waiting" | "unpaid">("all");
  const [tab, setTabState] = useState<Tab>("people");
  const listRef = useRef<HTMLDivElement>(null);
  // đổi tab khi đang cuộn sâu trong danh sách: về đầu danh sách của tab mới
  const setTab = (t: Tab) => {
    setTabState(t);
    const el = listRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  };
  // điện thoại, iPad dọc: thanh tab ở đáy, thông báo nổi lên trên thanh
  useEffect(() => {
    document.documentElement.style.setProperty("--toast-lift", "calc(4.5rem + env(safe-area-inset-bottom))");
    return () => { document.documentElement.style.removeProperty("--toast-lift"); };
  }, []);
  const [sheet, setSheet] = useState<"walkup" | "incident" | "parcel" | { seatFor: Passenger } | null>(null);
  if (q.isPending) return <DriverFrame title="Chuyến" back><Spinner full /></DriverFrame>;
  if (!q.data) return <DriverFrame title="Chuyến" back><ErrorBox error={q.error} /></DriverFrame>;
  const { trip, passengers, expenses, incidents, seats, parcels } = q.data;
  const confirmed = passengers.filter((p) => p.status !== "HOLD");
  const boarded = confirmed.filter((p) => p.boarded).length;
  // tiền vé còn thu: vé đã xác nhận chưa trả (giữ chỗ online chưa xác nhận thì chưa tính)
  const unpaid = passengers.filter((p) => p.status === "BOOKED");
  const fareDue = unpaid.reduce((s, p) => s + p.toCollect, 0);
  const waiting = (p: Passenger) => !p.boarded && !p.noShow;
  const list = filter === "waiting" ? passengers.filter(waiting) : filter === "unpaid" ? unpaid : passengers;
  const groups = [...new Set(list.map((p) => p.pickup ?? "Bến xuất phát"))];
  const next: Partial<Record<TripStatus, { to: TripStatus; label: string }>> = {
    SCHEDULED: { to: "BOARDING", label: "Bắt đầu đón khách" }, BOARDING: { to: "DEPARTED", label: "Xuất bến" }, DEPARTED: { to: "ARRIVED", label: "Đã tới bến cuối" },
  };
  const n = next[trip.status];
  const running = trip.status !== "ARRIVED" && trip.status !== "CANCELLED";
  // điểm đón kế tiếp: điểm sớm nhất còn khách chưa lên; đón hết rồi thì bến cuối
  const nextPickup = passengers.find((p) => waiting(p) && p.status !== "HOLD");
  const lastStop = trip.stops[trip.stops.length - 1];
  const open = incidents.filter((i) => !i.resolved);
  const sumOf = (bookingId: number) => passengers.filter((x) => x.bookingId === bookingId).reduce((s, x) => s + x.toCollect, 0);
  return (
    <DriverFrame title={`${trip.departTime} · ${trip.route}`} back>
      {/* iPad ngang: cột trái trạng thái chuyến (dính khi cuộn); cột phải các tab khách, hàng, chi phí */}
      <div className="space-y-3 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:pb-0 lg:items-start lg:gap-x-6 lg:gap-y-3 lg:space-y-0">
      <div className="space-y-3 lg:sticky lg:top-20 lg:col-start-1 lg:row-start-1">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm text-slate-600">{fmtDay(trip.date)} · {trip.plate ?? "chưa xếp xe"}</div>
          <span className={`badge ${STATUS_TONE[trip.status]}`}>{STATUS_LABEL[trip.status]}</span>
        </div>
        {n && <button type="button" className="btn-primary mt-3 w-full py-3 text-base" disabled={act.isPending} onClick={() => {
          // xuất bến, tới bến là việc văn phòng dựa vào để biết xe đang ở đâu: hỏi lại cho chắc
          const ask = n.to === "DEPARTED" ? `Xe xuất bến bây giờ? Khách giữ chỗ online chưa xác nhận sẽ bị hủy.` : n.to === "ARRIVED" ? `Xe đã tới ${trip.stops[trip.stops.length - 1]?.name ?? "bến cuối"}?` : null;
          if (ask && !window.confirm(ask)) return;
          act.mutate({ url: "/status", body: { status: n.to }, ok: n.to === "ARRIVED" ? "Đã báo văn phòng: xe tới bến" : undefined });
        }}>{n.label}</button>}
        {running && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {trip.officePhone && (
              <a href={`tel:${trip.officePhone}`} className="pressable flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-2 py-2.5 text-sm font-medium text-slate-700">
                <Icon name="phone" className="size-5 text-ok-600" />Gọi văn phòng
              </a>
            )}
            <button type="button" onClick={() => setSheet("incident")} className="pressable flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-2 py-2.5 text-sm font-medium text-slate-700">
              <Icon name="alert" className="size-5 text-accent-700" />Báo sự cố
            </button>
          </div>
        )}
      </div>
      {open.map((i) => (
        <div key={i.id} role="alert" className="flex animate-fade-up items-start gap-3 rounded-2xl bg-accent-100 p-3 text-sm text-accent-800">
          <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 flex-1"><b>{INCIDENT[i.kind]}</b>{i.note ? `: ${i.note}` : ""}<div className="text-xs">{i.by} báo lúc {i.at} · văn phòng đã thấy</div></div>
          <button type="button" className="btn-soft shrink-0" disabled={act.isPending} onClick={() => act.mutate({ url: `/incidents/${i.id}/resolve`, ok: "Đã báo xử lý xong" })}>Đã xong</button>
        </div>
      ))}
      </div>
      <div ref={listRef} className="scroll-mt-20 space-y-3 lg:col-start-2 lg:row-start-1">
      {/* ba tab: khách, hàng, chi phí; mỗi tab giữ việc của mình. iPad ngang: nằm đầu cột phải; nhỏ hơn: thanh ở đáy (DriverTabs) */}
      <div className="hidden grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1 lg:grid" role="tablist" aria-label="Việc trên chuyến">
        {TABS.map((k) => (
          <button key={k.id} type="button" role="tab" aria-selected={tab === k.id} onClick={() => setTab(k.id)}
            className={`pressable flex items-center justify-center gap-2 rounded-xl py-2.5 text-base font-semibold ${tab === k.id ? "bg-white text-brand-800 shadow-card" : "text-slate-600"}`}>
            <Icon name={k.icon} className="size-5" />
            {k.label} ({k.id === "people" ? confirmed.length : k.id === "goods" ? parcels.length : expenses.length})
          </button>
        ))}
      </div>
      {tab === "costs" ? <Expenses tripId={id} list={expenses} /> : tab === "goods" ? (
        <Goods list={parcels} running={running} moving={trip.status === "DEPARTED"} pending={act.isPending} onAct={(url, ok, body) => act.mutate({ url, body, ok })}
          onTake={trip.status === "BOARDING" || trip.status === "DEPARTED" ? () => setSheet("parcel") : undefined} />
      ) : <>
      <TabHead
        stats={[
          { value: `${boarded}/${confirmed.length}`, label: "khách đã lên", tone: "ok" },
          { value: money(fareDue), label: "tiền vé còn thu", tone: fareDue ? "warn" : "plain" },
        ]}
        next={running ? (nextPickup ? { label: "Điểm đón kế tiếp", place: nextPickup.pickup ?? trip.stops[0]?.name ?? "", time: nextPickup.pickupTime } : lastStop && { label: "Đã đón hết khách · bến cuối", place: lastStop.name, time: lastStop.time }) : null}
        action={trip.status === "SCHEDULED" || trip.status === "BOARDING" || trip.status === "DEPARTED"
          ? { label: <>Khách vẫy dọc đường <span className="font-normal">· còn {seats.filter((x) => x.free).length} ghế</span></>, onClick: () => setSheet("walkup") } : null} />
      {passengers.length > 0 && (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Lọc khách">
          {([["all", `Tất cả (${passengers.length})`], ["waiting", `Chưa lên (${passengers.filter(waiting).length})`], ["unpaid", `Chưa trả (${unpaid.length})`]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`pressable truncate rounded-full px-2 py-1.5 text-sm font-medium ${filter === k ? "bg-brand-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {list.length === 0 ? <Empty icon="users">{filter === "waiting" ? "Khách đã lên đủ." : filter === "unpaid" ? "Khách đã trả tiền hết." : "Chuyến chưa có khách."}</Empty> : groups.map((g) => {
        // khách đã xác nhận ở điểm này chưa lên: cho bấm một lần lên hết
        const here = list.filter((p) => (p.pickup ?? "Bến xuất phát") === g && waiting(p) && p.status !== "HOLD");
        return (
        <section key={g}>
          <h2 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
            <Icon name="pin" className="size-4" /><span className="flex-1">{g} · {list.find((p) => (p.pickup ?? "Bến xuất phát") === g)?.pickupTime}</span>
            {running && <a href={mapsUrl(g === "Bến xuất phát" ? (trip.stops[0]?.name ?? g) : g)} target="_blank" rel="noreferrer" className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700">Chỉ đường</a>}
          </h2>
          {running && here.length > 1 && (
            <button type="button" className="btn-ghost mb-2 w-full" disabled={act.isPending}
              onClick={() => window.confirm(`${here.length} khách ở ${g} đã lên xe hết?`) && act.mutate({ url: "/board-all", body: { ticketIds: here.map((p) => p.ticketId) }, ok: `${here.length} khách ở ${g} đã lên xe` })}>
              <Icon name="check" className="size-4" />Tất cả {here.length} khách ở điểm này đã lên
            </button>
          )}
          <ul className="stagger grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-1 xl:grid-cols-2">
            {list.filter((p) => (p.pickup ?? "Bến xuất phát") === g).map((p) => (
              <li key={p.ticketId} className={`card flex flex-col gap-2 p-3 transition-colors duration-300 ${p.boarded ? "border-ok-200 bg-ok-50" : p.noShow ? "border-red-200 bg-red-50" : ""}`}>
                <div className="flex items-start gap-3">
                  <div className={`flex size-11 shrink-0 items-center justify-center rounded-xl font-semibold transition-colors duration-300 ${p.boarded ? "bg-ok-600 text-white" : p.noShow ? "bg-red-100 text-red-700" : "bg-slate-100"}`}>{p.seat}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.name}</div>
                    {p.phone && <a href={`tel:${p.phone}`} className="text-sm text-brand-700">{fmtPhone(p.phone)}</a>}
                    <div className="text-xs text-slate-500">Xuống: {p.dropoff ?? "bến cuối"}{p.note ? ` · ${p.note}` : ""}</div>
                    <PayLine p={p} />
                    {p.channel === "ONBOARD" && <div className="text-xs text-slate-500">Khách dọc đường</div>}
                    {p.noShow && <div className="text-xs font-medium text-red-700">Không có mặt, đã báo văn phòng</div>}
                    {running && (
                      <div className="mt-1 flex flex-wrap gap-x-3 text-xs font-medium text-brand-700 md:gap-x-5 md:text-sm">
                        <button type="button" className="py-1" onClick={() => setSheet({ seatFor: p })}>Đổi ghế</button>
                        {!p.boarded && p.status !== "HOLD" && (
                          <button type="button" className="py-1" disabled={act.isPending}
                            onClick={() => act.mutate({ url: `/tickets/${p.ticketId}/noshow`, body: { noShow: !p.noShow }, ok: p.noShow ? undefined : `Đã báo văn phòng: ghế ${p.seat} không có mặt` })}>
                            {p.noShow ? "Bỏ báo không đi" : "Khách không đi"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {p.status !== "HOLD" && (
                    <button type="button" aria-pressed={p.boarded} disabled={act.isPending} onClick={() => act.mutate({ url: `/tickets/${p.ticketId}/board`, body: { boarded: !p.boarded } })}
                      className={`btn min-w-24 ${p.boarded ? "animate-pop bg-ok-600 text-white" : "border border-slate-300 bg-white text-slate-700 shadow-xs"}`}>
                      {p.boarded ? "✓ Đã lên" : "Lên xe"}
                    </button>
                  )}
                </div>
                {p.toCollect > 0 && p.status === "BOOKED" && (
                  <button type="button" className="btn-soft mt-auto w-full" disabled={act.isPending}
                    onClick={() => window.confirm(`Đã thu ${money(sumOf(p.bookingId))} tiền mặt của ${p.name} (vé ${p.code})?`) && act.mutate({ url: `/bookings/${p.bookingId}/collect` })}>
                    Thu tiền mặt {money(sumOf(p.bookingId))}{p.sameBooking.length ? ` (cả ghế ${p.sameBooking.join(", ")})` : ""}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
        );
      })}
      </>}
      </div>
      </div>
      <DriverTabs tab={tab} onTab={setTab} badge={{ people: passengers.filter((p) => waiting(p) && p.status !== "HOLD").length, goods: parcels.filter((p) => p.status !== "DELIVERED").length, costs: 0 }} />
      {sheet === "walkup" && <WalkUp m={q.data} onClose={() => setSheet(null)} />}
      {sheet === "parcel" && (
        <Modal title="Nhận hàng dọc đường" onClose={() => setSheet(null)}>
          <ParcelForm onboard stops={trip.stops} pending={act.isPending} submitLabel="Nhận hàng" onCancel={() => setSheet(null)}
            onSubmit={(body: ParcelBody) => act.mutate({ url: "/parcels", body, ok: "Đã nhận hàng lên xe" }, { onSuccess: () => { setSheet(null); setTab("goods"); } })} />
        </Modal>
      )}
      {sheet === "incident" && (
        <IncidentSheet onClose={() => setSheet(null)} pending={act.isPending}
          onSend={(body) => act.mutate({ url: "/incidents", body, ok: "Đã báo sự cố cho văn phòng" }, { onSuccess: () => setSheet(null) })} />
      )}
      {sheet && typeof sheet === "object" && (
        <Modal title={`Đổi ghế ${sheet.seatFor.seat} · ${sheet.seatFor.name}`} onClose={() => setSheet(null)}>
          <p className="mb-3 text-sm text-slate-600">Chọn ghế trống khách đang ngồi.</p>
          <div className="grid grid-cols-5 gap-2">
            {seats.filter((x) => x.free).map((x) => (
              <button key={x.code} type="button" disabled={act.isPending} className="pressable rounded-xl border border-slate-200 bg-white py-3 font-semibold text-slate-800"
                onClick={() => act.mutate({ url: `/tickets/${sheet.seatFor.ticketId}/seat`, body: { seat: x.code }, ok: `Đã đổi ${sheet.seatFor.name} sang ghế ${x.code}` }, { onSuccess: () => setSheet(null) })}>
                {x.code}
              </button>
            ))}
          </div>
          {!seats.some((x) => x.free) && <p className="text-sm text-slate-500">Xe hết ghế trống.</p>}
        </Modal>
      )}
    </DriverFrame>
  );
}

/** Bán cho khách vẫy dọc đường: chọn ghế, điểm lên / xuống, giá; tên, số điện thoại không bắt buộc. Thu tiền mặt ngay. */
function WalkUp({ m, onClose }: { m: Manifest; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const stops = m.trip.stops;
  const [picked, setPicked] = useState<string[]>([]);
  const [pickup, setPickup] = useState<number | "">(stops[0]?.id ?? "");
  const [dropoff, setDropoff] = useState<number | "">(stops[stops.length - 1]?.id ?? "");
  const [price, setPrice] = useState<number | "">(m.trip.price);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const total = (price === "" ? 0 : price) * picked.length;
  const sell = useMutation({
    mutationFn: () => api.post<{ code: string; total: number }>(`/driver/trips/${m.trip.id}/walkup`, {
      seats: [...picked].sort(), pickupStopId: pickup || null, dropoffStopId: dropoff || null, price: price === "" ? undefined : price, name: name || null, phone: phone || null,
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["manifest", m.trip.id] });
      qc.invalidateQueries({ queryKey: ["driverTrips"] });
      toast(`Đã bán ghế ${[...picked].sort().join(", ")}, thu ${money(r.total)}`);
      onClose();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const free = m.seats.filter((s) => s.free);
  return (
    <Modal title="Khách vẫy dọc đường" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (picked.length && window.confirm(`Đã thu ${money(total)} tiền mặt?`)) sell.mutate(); }}>
        <div>
          <div className="label">Ghế ({picked.length} đã chọn)</div>
          {free.length === 0 ? <p className="text-sm text-slate-500">Xe hết ghế trống.</p> : (
            <div className="grid grid-cols-5 gap-2">
              {free.map((s) => {
                const on = picked.includes(s.code);
                return (
                  <button key={s.code} type="button" aria-pressed={on} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.code) : [...p, s.code]))}
                    className={`pressable rounded-xl border py-3 font-semibold ${on ? "border-brand-500 bg-brand-500 text-white" : "border-slate-200 bg-white text-slate-800"}`}>{s.code}</button>
                );
              })}
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Lên ở">
            <select className="input" value={pickup} onChange={(e) => setPickup(e.target.value ? Number(e.target.value) : "")}>
              {stops.slice(0, -1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Xuống ở">
            <select className="input" value={dropoff} onChange={(e) => setDropoff(e.target.value ? Number(e.target.value) : "")}>
              {stops.slice(1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Giá mỗi ghế" hint="Đi chặng ngắn thì sửa giá"><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá mỗi ghế" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tên (nếu có)"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Số điện thoại (nếu có)"><PhoneInput value={phone} onChange={setPhone} /></Field>
        </div>
        <button className="btn-primary w-full py-3 text-base" disabled={!picked.length || sell.isPending}>
          {sell.isPending ? "Đang lưu…" : picked.length ? `Thu tiền mặt ${money(total)}` : "Chọn ghế"}
        </button>
      </form>
    </Modal>
  );
}

function IncidentSheet({ onClose, onSend, pending }: { onClose: () => void; onSend: (b: { kind: keyof typeof INCIDENT; note: string | null }) => void; pending: boolean }) {
  const [kind, setKind] = useState<keyof typeof INCIDENT>("BREAKDOWN");
  const [note, setNote] = useState("");
  return (
    <Modal title="Báo sự cố" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSend({ kind, note: note.trim() || null }); }}>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(INCIDENT) as (keyof typeof INCIDENT)[]).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={`pressable rounded-xl border px-3 py-3 text-sm font-medium ${kind === k ? "border-brand-500 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-700"}`}>{INCIDENT[k]}</button>
          ))}
        </div>
        <Field label="Ghi chú" hint="Ở đâu, trễ khoảng bao lâu, cần văn phòng làm gì">
          <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} required={kind === "OTHER"} maxLength={200} />
        </Field>
        <p className="text-xs text-slate-500">Văn phòng thấy cảnh báo ở chuyến này tới khi bạn bấm “Đã xong”. Việc gấp thì gọi văn phòng.</p>
        <button className="btn-primary w-full py-3 text-base" disabled={pending}>{pending ? "Đang gửi…" : "Gửi cho văn phòng"}</button>
      </form>
    </Modal>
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
      <h2 className="flex items-baseline justify-between gap-2 font-semibold">Chi phí dọc đường{list.length > 0 && <span className="text-sm font-normal text-slate-500">tổng <b className="tabular-nums text-slate-900">{money(list.reduce((s, e) => s + e.amount, 0))}</b></span>}</h2>
      {list.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {list.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>{EXP[e.category as keyof typeof EXP] ?? e.category}{e.note && e.note !== EXP[e.category as keyof typeof EXP] ? ` · ${e.note}` : ""}<span className="text-xs text-slate-500"> · {e.by}</span></span>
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

/**
 * Hàng trên chuyến, theo điểm giao: báo hàng đã lên xe, giao cho người nhận (thu cước nếu người nhận trả).
 * Gọn cho người đang lái: một dòng tóm tắt kèm nút lên xe hết; hàng đã giao gom xuống cuối.
 */
function Goods({ list, running, moving, pending, onAct, onTake }: {
  list: Manifest["parcels"]; running: boolean; moving: boolean; pending: boolean; onAct: (url: string, ok?: string, body?: unknown) => void;
  /** nhận hàng dọc đường: chỉ khi xe đang đón khách hoặc đang chạy */
  onTake?: () => void;
}) {
  const [showDone, setShowDone] = useState(false);
  const open = list.filter((p) => p.status !== "DELIVERED");
  const done = list.filter((p) => p.status === "DELIVERED");
  const waiting = list.filter((p) => p.status === "WAITING").length;
  const onBus = list.filter((p) => p.status === "LOADED").length;
  const summary = [waiting && `${waiting} chờ lên xe`, onBus && `${onBus} trên xe`, done.length && `${done.length} đã giao`].filter(Boolean).join(" · ");
  const groups = [...new Set(open.map((p) => p.to?.name ?? "Bến cuối"))];
  const due = list.reduce((s, p) => s + p.toCollect, 0);
  // điểm giao kế tiếp: hàng đang trên xe giao sớm nhất (danh sách đã xếp theo điểm giao)
  const nextDrop = list.find((p) => p.status === "LOADED" && p.to);
  return (
    <>
      <TabHead
        stats={[
          { value: `${done.length}/${list.length}`, label: "đơn đã giao", tone: "ok" },
          { value: money(due), label: "cước còn thu", tone: due ? "warn" : "plain" },
        ]}
        next={running && nextDrop?.to ? { label: "Điểm giao kế tiếp", place: nextDrop.to.name, time: nextDrop.to.time } : null}
        action={onTake ? { label: "Nhận hàng dọc đường", onClick: onTake } : null} />
      <div className="flex min-h-10 items-center justify-between gap-3 px-1">
        <span className="text-sm text-slate-600">{summary}</span>
        <div className="flex shrink-0 items-center">
          {running && waiting > 1 && (
            <button type="button" className="rounded-lg px-2 py-1.5 text-sm font-semibold text-brand-700 active:bg-brand-50" disabled={pending}
              onClick={() => window.confirm(`${waiting} đơn hàng đã lên xe hết?`) && onAct("/parcels/load-all", "Đã báo tất cả hàng lên xe")}>
              Lên xe hết
            </button>
          )}
        </div>
      </div>
      {list.length === 0 ? (
        <Empty icon="box">Chuyến chưa có hàng gửi.</Empty>
      ) : open.length === 0 && <Empty icon="box">Đã giao hết hàng.</Empty>}
      {groups.map((g) => (
        <section key={g}>
          <h2 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
            <Icon name="pin" className="size-4" /><span className="flex-1">Giao ở {g} · {open.find((p) => (p.to?.name ?? "Bến cuối") === g)?.to?.time ?? ""}</span>
            {running && <a href={mapsUrl(g)} target="_blank" rel="noreferrer" className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700">Chỉ đường</a>}
          </h2>
          <ul className="stagger grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-1 xl:grid-cols-2">
            {open.filter((p) => (p.to?.name ?? "Bến cuối") === g).map((p) => <GoodsCard key={p.id} p={p} running={running} moving={moving} pending={pending} onAct={onAct} />)}
          </ul>
        </section>
      ))}
      {done.length > 0 && (
        <section>
          <button type="button" className="flex w-full items-center justify-between rounded-xl px-1 py-2 text-sm font-semibold text-slate-600" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            Đã giao ({done.length})<Icon name="right" className={`size-4 transition-transform ${showDone ? "rotate-90" : ""}`} />
          </button>
          {showDone && (
            <ul className="grid animate-fade-up gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-1 xl:grid-cols-2">
              {done.map((p) => <GoodsCard key={p.id} p={p} running={running} moving={moving} pending={pending} onAct={onAct} />)}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

function GoodsCard({ p, running, moving, pending, onAct }: { p: Manifest["parcels"][number]; running: boolean; moving: boolean; pending: boolean; onAct: (url: string, ok?: string, body?: unknown) => void }) {
  const done = p.status === "DELIVERED";
  const on = p.status === "LOADED";
  return (
    <li className={`card flex flex-col gap-2 p-3 transition-colors duration-300 ${done ? "border-ok-200 bg-ok-50" : ""}`}>
      <div className="flex items-start gap-3">
        <div className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${done ? "bg-ok-600 text-white" : on ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-600"}`}><Icon name="box" /></div>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{p.description}{p.pieces > 1 ? ` × ${p.pieces} kiện` : ""}</div>
          <div className="text-sm">Nhận: {p.receiver.name} · <a href={`tel:${p.receiver.phone}`} className="whitespace-nowrap text-brand-700">{fmtPhone(p.receiver.phone)}</a></div>
          <div className="text-xs text-slate-500">Gửi: {p.sender.name} · <a href={`tel:${p.sender.phone}`} className="whitespace-nowrap text-brand-700">{fmtPhone(p.sender.phone)}</a>{p.from && p.from.position > 0 ? ` · lên ở ${p.from.name}` : ""}</div>
          {p.note && <div className="text-xs text-slate-500">{p.note}</div>}
          <div className="text-xs"><span className="text-slate-500">{p.code} · </span>{p.toCollect > 0 ? <span className="font-medium text-accent-800">Người nhận trả {money(p.toCollect)}</span> : <span className="text-ok-700">Đã trả cước</span>}</div>
        </div>
        {!done && running && on && moving && <span className="badge bg-sky-100 text-sky-800">Trên xe</span>}
        {!done && running && !(on && moving) && (
          <button type="button" aria-pressed={on} disabled={pending} onClick={() => onAct(`/parcels/${p.id}/load`, undefined, { loaded: !on })}
            className={`btn min-w-24 ${on ? "bg-sky-600 text-white" : "border border-slate-300 bg-white text-slate-700 shadow-xs"}`}>
            {on ? "✓ Trên xe" : "Lên xe"}
          </button>
        )}
        {done && <span className="badge bg-ok-100 text-ok-800">Đã giao</span>}
      </div>
      {on && (
        <button type="button" className="btn-soft mt-auto w-full" disabled={pending}
          onClick={() => window.confirm(p.toCollect ? `Đã thu ${money(p.toCollect)} tiền mặt của ${p.receiver.name} và giao hàng?` : `Đã giao hàng cho ${p.receiver.name}?`) && onAct(`/parcels/${p.id}/deliver`, "Đã giao hàng")}>
          {p.toCollect ? `Thu ${money(p.toCollect)}, giao hàng` : "Giao hàng"}
        </button>
      )}
    </li>
  );
}

type Tab = "people" | "goods" | "costs";
const TABS = [
  { id: "people", label: "Khách", icon: "users" },
  { id: "goods", label: "Hàng gửi", icon: "box" },
  { id: "costs", label: "Chi phí", icon: "wallet" },
] as const satisfies readonly { id: Tab; label: string; icon: IconName }[];

/** Thanh tab ở đáy (điện thoại, iPad dọc), trong tầm ngón cái. Số cam: khách chưa lên, hàng chưa giao. iPad ngang dùng tab ở đầu cột phải. */
function DriverTabs({ tab, onTab, badge }: { tab: Tab; onTab: (t: Tab) => void; badge: Record<Tab, number> }) {
  return (
    <nav aria-label="Việc trên chuyến" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 px-3 py-1.5 md:max-w-3xl" role="tablist">
        {TABS.map((t) => {
          const on = t.id === tab;
          const n = badge[t.id];
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onTab(t.id)}
              className={`pressable relative flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-xs font-semibold ${on ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}>
              <span className="relative">
                <Icon name={t.icon} className="size-6" />
                {n > 0 && <span className="absolute -top-1 -right-3 min-w-5 rounded-full bg-brand-500 px-1 text-center text-[11px] leading-5 font-bold text-white tabular-nums">{n}</span>}
              </span>
              {t.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Đầu mỗi tab (khách / hàng): hai số liệu của tab, điểm kế tiếp cần tới (kèm chỉ đường), một việc thêm (khách vẫy, nhận hàng dọc đường).
 */
function TabHead({ stats, next, action }: {
  stats: { value: string; label: string; tone: "ok" | "warn" | "plain" }[];
  next: { label: string; place: string; time: string } | null | undefined;
  action: { label: React.ReactNode; onClick: () => void } | null;
}) {
  const TONE = { ok: "bg-ok-50 text-ok-800", warn: "bg-accent-100 text-accent-800", plain: "bg-slate-100 text-slate-700" };
  return (
    <div className="card space-y-3 p-3">
      <div className="grid grid-cols-2 gap-3 text-center">
        {stats.map((x) => (
          <div key={x.label} className={`rounded-xl py-2 ${TONE[x.tone]}`}>
            <div className="text-2xl font-semibold tabular-nums">{x.value}</div>
            <div className="text-xs text-slate-600">{x.label}</div>
          </div>
        ))}
      </div>
      {next && (
        <a href={mapsUrl(next.place)} target="_blank" rel="noreferrer" className="pressable flex items-center gap-3 rounded-xl bg-slate-100 px-3 py-2.5">
          <Icon name="pin" className="size-5 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-slate-500">{next.label} · {next.time}</span>
            <span className="block truncate font-medium text-slate-800">{next.place}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-brand-700">Chỉ đường</span>
        </a>
      )}
      {action && <button type="button" className="btn-soft w-full py-3 text-base" onClick={action.onClick}><Icon name="plus" />{action.label}</button>}
    </div>
  );
}

/** Tiền vé của một khách, luôn hiện để tài xế biết đã trả chưa, trả cách nào, ai thu. */
function PayLine({ p }: { p: Passenger }) {
  if (p.status === "HOLD") return <div className="text-xs font-medium text-accent-800">Giữ chỗ online, chưa xác nhận</div>;
  if (p.status === "BOOKED") {
    return (
      <div className="mt-1 inline-flex rounded-lg bg-accent-100 px-2 py-0.5 text-xs font-semibold text-accent-800">
        Chưa trả tiền · {money(p.price)}{p.sameBooking.length ? ` (vé chung ghế ${p.sameBooking.join(", ")})` : ""}
      </div>
    );
  }
  const how = p.payMethod === "TRANSFER" ? "chuyển khoản" : p.payMethod === "CASH" ? `tiền mặt${p.collectedBy ? `, ${p.collectedBy} thu` : ""}` : "";
  return <div className="text-xs font-medium text-ok-700">✓ Đã trả {money(p.price)}{how ? ` · ${how}` : ""}</div>;
}
