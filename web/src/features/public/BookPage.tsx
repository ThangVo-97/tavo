import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { addDays, fmtDay, fmtPhone, minutesText, money, today, type Salutation } from "../../lib/format";
import { NameField } from "../../components/NameField";
import { Icon, type IconName } from "../../components/Icon";
import { SeatMap, type SeatCell } from "../../components/SeatMap";
import { Empty, ErrorBox, Field, Spinner } from "../../components/ui";
import type { OrgInfo, PublicPhoto, PublicRoute, PublicSeats, PublicTicket, PublicTrip } from "./types";
import { PhoneInput } from "../../components/PhoneInput";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const scrollToId = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
/** "Phú Yên – Sài Gòn" → ["Phú Yên", "Sài Gòn"] */
const ends = (name: string) => {
  const [a, ...b] = name.split(/\s+[–-]\s+/);
  return [a, b.join(" – ")] as const;
};

/**
 * /book/:slug: trang giới thiệu nhà xe kiêm đặt vé.
 * Đầu trang là ảnh xe thật của nhà xe (tải lên ở Cài đặt), có chiều sâu khi cuộn, rê chuột; lướt xuống có thanh "Đặt vé" bám theo để đặt ngay lúc nào cũng được.
 * Đặt vé: chọn tuyến, ngày → chuyến → ghế → điền tên, SĐT → giữ chỗ, xem vé.
 */
export function BookPage() {
  const { slug = "" } = useParams();
  const org = useQuery({ queryKey: ["pub", slug], queryFn: () => api.get<OrgInfo>(`/public/${slug}`) });
  const [routeId, setRouteId] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [tripId, setTripId] = useState<number | null>(null);
  // điểm đón, điểm trả khách chọn ngay lúc tìm chuyến ("" = bến đầu / bến cuối); đổi tuyến thì chọn lại
  const [pickupId, setPickupId] = useState<number | "">("");
  const [dropoffId, setDropoffId] = useState<number | "">("");
  const hero = useRef<HTMLElement>(null);
  const booking = useRef<HTMLElement>(null);
  const dock = useDock(hero, booking, !!org.data);
  useReveal(!!org.data);
  useEffect(() => {
    if (org.data) document.title = `${org.data.name} · Đặt vé xe khách`;
  }, [org.data]);

  if (org.isPending) return <div className="brand-surface min-h-dvh"><Spinner full /></div>;
  if (!org.data) return <div className="mx-auto max-w-lg p-4"><ErrorBox error={org.error} /></div>;
  const o = org.data;
  const route = o.routes.find((r) => r.id === (routeId ?? o.routes[0]?.id));
  /** Bấm đặt vé ở bất cứ đâu: chọn tuyến (nếu có), về bước chọn chuyến, cuộn tới khung đặt vé. */
  const chooseRoute = (id: number) => {
    setRouteId(id);
    setPickupId("");
    setDropoffId("");
  };
  const book = (id?: number) => {
    if (id && id !== route?.id) chooseRoute(id);
    setTripId(null);
    requestAnimationFrame(() => scrollToId("dat-ve"));
  };
  const pickTrip = (id: number | null) => {
    setTripId(id);
    requestAnimationFrame(() => scrollToId("dat-ve"));
  };

  return (
    <div className="min-h-dvh overflow-x-clip bg-slate-50">
      <Hero o={o} sectionRef={hero} onBook={book} />
      <Stats o={o} />
      <RoutesSection o={o} onBook={book} />
      <Fleet o={o} />
      <Steps holdMinutes={o.holdMinutes} />
      <section id="dat-ve" ref={booking} className="scroll-mt-16 px-4 py-14 sm:py-20" aria-labelledby="dat-ve-title">
        <div className="mx-auto max-w-2xl space-y-4">
          <SectionHead id="dat-ve-title" still eyebrow="Đặt vé online" title="Chọn chuyến, chọn chỗ, giữ chỗ" sub={`Nhà xe giữ chỗ ${o.holdMinutes} phút, chưa cần trả tiền.`} />
          {tripId ? <SeatStep slug={slug} tripId={tripId} initialPickup={pickupId} initialDropoff={dropoffId} onBack={() => pickTrip(null)} /> : (
            <>
              <div className="card grid gap-3 p-4 shadow-lift sm:grid-cols-2">
                <Field label="Tuyến">
                  <select className="input" value={route?.id ?? ""} onChange={(e) => chooseRoute(Number(e.target.value))}>
                    {o.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </Field>
                <Field label="Ngày đi">
                  <input type="date" className="input" value={date} min={today()} max={addDays(today(), o.maxAheadDays)} onChange={(e) => e.target.value && setDate(e.target.value)} />
                </Field>
                {route && route.stops.length > 1 && (
                  <StopPickers stops={route.stops} pickup={pickupId} dropoff={dropoffId}
                    onPickup={(v) => { setPickupId(v); setDropoffId(""); }} onDropoff={setDropoffId} />
                )}
                <DayChips date={date} onChange={setDate} />
              </div>
              {route ? <TripResults slug={slug} routeId={route.id} date={date} stops={route.stops} pickup={pickupId} dropoff={dropoffId} onPick={pickTrip} /> : <Empty icon="route">Nhà xe chưa mở bán tuyến nào.</Empty>}
            </>
          )}
        </div>
      </section>
      <Footer o={o} onBook={() => book()} />
      <Dock o={o} show={dock} onBook={() => book()} />
    </div>
  );
}

// ---------- đầu trang ----------

function Hero({ o, sectionRef, onBook }: { o: OrgInfo; sectionRef: React.RefObject<HTMLElement>; onBook: (routeId?: number) => void }) {
  const cover = o.photos[0];
  const places = [...new Set(o.routes.flatMap((r) => ends(r.name)))].filter(Boolean);
  return (
    <section ref={sectionRef} className="brand-surface relative isolate flex min-h-[100svh] flex-col overflow-hidden">
      <div className="brand-glow -top-24 -right-16 size-96" aria-hidden />
      <div className="accent-glow -bottom-32 -left-24 size-96" aria-hidden />

      <nav className="relative mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))]" aria-label="Nhà xe">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-sm font-black shadow-glow">{o.name.replace(/^nhà xe\s+/i, "").slice(0, 1).toUpperCase()}</span>
          <span className="truncate font-semibold">{o.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {o.phone && (
            <a href={`tel:${o.phone}`} className="pressable glass-dark flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium">
              <Icon name="phone" className="size-4" /><span className="hidden sm:inline">{fmtPhone(o.phone)}</span><span className="sm:hidden">Gọi</span>
            </a>
          )}
          <button type="button" className="btn-primary hidden md:inline-flex" onClick={() => onBook()}>Đặt vé</button>
        </div>
      </nav>

      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:justify-center lg:pt-0">
        {/* máy tính: cột chữ hẹp, chừa khoảng thở giữa chữ và khung ảnh bên phải */}
        <div className="max-w-xl animate-fade-up lg:max-w-[46%] xl:max-w-[30rem]">
          <p className="glass-dark inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium on-dark-muted">
            <span className="size-1.5 animate-pulse-ring rounded-full bg-brand-400" />Đặt vé online · giữ chỗ {o.holdMinutes} phút
          </p>
          <h1 className="mt-4 text-[2.6rem] leading-[1.05] font-black tracking-tight sm:text-6xl xl:text-[4rem]"><span className="text-shine">{o.name}</span></h1>
          <p className="mt-3 max-w-md text-base on-dark-muted sm:text-lg">
            {places.length ? <>Xe khách tuyến cố định {places.slice(0, 4).join(" · ")}. </> : null}Chọn đúng chỗ bạn thích, giữ chỗ trong vài giây.
          </p>
        </div>

        {/* sân khấu 3D: điện thoại nằm giữa tên nhà xe và ô đặt vé; máy tính nằm nửa phải */}
        {cover ? (
          <div className="relative flex min-h-[44svh] flex-1 items-center justify-center pt-8 pb-14 lg:absolute lg:inset-y-0 lg:right-5 lg:min-h-0 lg:w-[46%] lg:py-0 xl:w-[51%]">
            <HeroStage o={o} photo={cover} sectionRef={sectionRef} />
          </div>
        ) : <div className="min-h-8 flex-1 lg:hidden" aria-hidden />}

        <div className="glass-dark mt-4 max-w-xl animate-scale-in lg:max-w-[46%] xl:max-w-[30rem] rounded-3xl p-3 [animation-delay:150ms] sm:p-4 lg:mt-8">
          <div className="px-1 pb-2 text-sm on-dark-muted">Bạn đi tuyến nào?</div>
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none]">
            {o.routes.map((r) => (
              <button key={r.id} type="button" onClick={() => onBook(r.id)}
                className="pressable shrink-0 rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2 text-left hover:border-brand-400/60 hover:bg-white/10">
                <span className="block text-sm font-semibold whitespace-nowrap">{r.name}</span>
                <span className="block text-xs whitespace-nowrap on-dark-faint">{r.fromPrice ? `từ ${money(r.fromPrice)}` : minutesText(r.durationMinutes)}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-primary mt-2 h-12 w-full text-base" onClick={() => onBook()}>
            <Icon name="ticket" />Đặt vé ngay
          </button>
        </div>

        <button type="button" onClick={() => scrollToId("tuyen")} className={`mx-auto mt-5 hidden animate-float flex-col items-center gap-1 text-xs on-dark-faint ${cover ? "" : "lg:flex"}`} aria-label="Lướt xuống xem lộ trình">
          <span className="flex h-8 w-5 justify-center rounded-full border border-white/25 pt-1.5"><span className="h-2 w-0.5 rounded-full bg-white/60" /></span>
          Lướt xuống
        </button>
      </div>
    </section>
  );
}

/**
 * Sân khấu 3D: ảnh xe trong khung kính nghiêng,
 * mặt đường chạy bên dưới, vệt sáng tốc độ vụt qua phía sau. Tự lia qua lại, ảnh từ từ phóng vào lùi ra; nghiêng theo chuột,
 * lật dần ra sau khi cuộn. Hiệu ứng trong index.css (.stage*).
 */
function HeroStage({ o, photo, sectionRef }: { o: OrgInfo; photo: PublicPhoto; sectionRef: React.RefObject<HTMLElement> }) {
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const el = wrap.current, sec = sectionRef.current;
    if (!el || !sec || reducedMotion()) return;
    let raf = 0;
    const set = (k: string, v: number | string) => el.style.setProperty(k, typeof v === "number" ? v.toFixed(3) : v);
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => set("--sy", Math.min(1, Math.max(0, window.scrollY / sec.offsetHeight))));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      set("--px", (e.clientX / window.innerWidth) * 2 - 1);
      set("--py", (e.clientY / window.innerHeight) * 2 - 1);
      const r = panel.current?.getBoundingClientRect();
      if (r) { set("--gx", `${((e.clientX - r.left) / r.width) * 100}%`); set("--gy", `${((e.clientY - r.top) / r.height) * 100}%`); }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    sec.addEventListener("pointermove", onMove);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", onScroll); sec.removeEventListener("pointermove", onMove); };
  }, [sectionRef]);

  return (
    <div ref={wrap} className="stage-wrap w-[96%] max-w-[40rem] sm:w-[80%] lg:w-full">
      <div className="stage">
        <div className="stage-road" aria-hidden />
        <div className="stage-streaks" aria-hidden>{[0, 1, 2, 3, 4].map((i) => <span key={i} />)}</div>
        <div className="stage-glow" aria-hidden />
        <div ref={panel} className="stage-panel aspect-[4/3]">
          <img src={photo.url} alt={`Xe khách ${o.name}`} width={photo.width} height={photo.height} fetchPriority="high" decoding="async"
            data-loaded={loaded ? "" : undefined} onLoad={() => setLoaded(true)} ref={(img) => { if (img?.complete && img.naturalWidth) setLoaded(true); }} />
          <div className="stage-sheen" aria-hidden />
          <div className="stage-glass" aria-hidden />
        </div>
      </div>
    </div>
  );
}

// ---------- số liệu ----------

function Stats({ o }: { o: OrgInfo }) {
  const departs = o.routes.reduce((s, r) => s + r.departTimes.length, 0);
  const stops = new Set(o.routes.flatMap((r) => r.stops.map((s) => s.name))).size;
  const items: { n: number; label: string; icon: IconName }[] = [
    { n: o.routes.length, label: "tuyến đang chạy", icon: "route" },
    { n: departs, label: "giờ xuất bến cố định", icon: "clock" },
    { n: stops, label: "điểm đón, trả khách", icon: "pin" },
    { n: o.maxAheadDays, label: "ngày đặt trước", icon: "ticket" },
  ];
  return (
    <section className="relative -mt-px px-4 pt-10 sm:pt-14" aria-label="Nhà xe trong số liệu">
      <ul className="mx-auto grid max-w-5xl grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map((x, i) => (
          <li key={x.label} className="reveal card flex items-center gap-3 p-4" style={{ "--d": `${i * 70}ms` } as CSSProperties}>
            <span className="icon-chip bg-brand-50 text-brand-600"><Icon name={x.icon} /></span>
            <div className="min-w-0">
              <div className="text-2xl font-black tracking-tight text-slate-900 tabular-nums"><Count to={x.n} /></div>
              <div className="text-xs leading-tight text-slate-500">{x.label}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Số đếm lên khi cuộn tới. */
function Count({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion()) return setN(to);
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 1100);
        setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [to]);
  return <span ref={ref}>{n}</span>;
}

// ---------- tuyến ----------

function SectionHead({ id, eyebrow, title, sub, dark, still }: { id?: string; eyebrow: string; title: string; sub?: string; dark?: boolean; still?: boolean }) {
  return (
    <div className={`${still ? "" : "reveal "}mb-6 text-center sm:mb-8`}>
      <div className={`text-xs font-semibold tracking-[0.18em] uppercase ${dark ? "text-brand-300" : "text-brand-600"}`}>{eyebrow}</div>
      <h2 id={id} className={`mt-2 text-2xl font-black tracking-tight sm:text-4xl ${dark ? "text-white" : "text-slate-900"}`}>{title}</h2>
      {sub && <p className={`mx-auto mt-2 max-w-lg text-sm sm:text-base ${dark ? "on-dark-muted" : "text-slate-600"}`}>{sub}</p>}
    </div>
  );
}

function RoutesSection({ o, onBook }: { o: OrgInfo; onBook: (routeId: number) => void }) {
  if (!o.routes.length) return null;
  return (
    <section id="tuyen" className="scroll-mt-16 px-4 py-14 sm:py-20" aria-labelledby="tuyen-title">
      <div className="mx-auto max-w-5xl">
        <SectionHead id="tuyen-title" eyebrow="Tuyến đường" title="Đi đâu cũng có chuyến" sub="Giờ chạy cố định mỗi ngày, đón trả dọc đường. Bấm vào tuyến để xem chỗ trống và đặt ngay." />
        <ul className="grid gap-4 md:grid-cols-2">
          {o.routes.map((r, i) => (
            <li key={r.id} className="reveal" style={{ "--d": `${(i % 2) * 90}ms` } as CSSProperties}>
              <RouteCard r={r} onBook={() => onBook(r.id)} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function RouteCard({ r, onBook }: { r: PublicRoute; onBook: () => void }) {
  const tilt = useTilt<HTMLDivElement>();
  const [from, to] = ends(r.name);
  const mid = r.stops.slice(1, -1);
  const shown = mid.length > 3 ? [...mid.slice(0, 2), null, mid[mid.length - 1]] : mid;
  return (
    <div {...tilt} className="tilt-3d card relative h-full overflow-hidden p-5">
      <span className="tilt-glare" aria-hidden />
      <div className="tilt-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500">Đi khoảng {minutesText(r.durationMinutes)}</div>
            <h3 className="mt-1 text-xl font-black tracking-tight text-slate-900">{from}{to && <><span className="mx-1.5 text-brand-500">→</span>{to}</>}</h3>
          </div>
          {r.fromPrice !== null && (
            <div className="shrink-0 text-right">
              <div className="text-xs text-slate-500">giá từ</div>
              <div className="text-lg font-black text-brand-700 tabular-nums">{money(r.fromPrice)}</div>
            </div>
          )}
        </div>

        {/* điểm dừng */}
        <ol className="relative mt-4 space-y-2 border-l-2 border-dashed border-brand-200 pl-4 text-sm">
          {[r.stops[0], ...shown, r.stops.length > 1 ? r.stops[r.stops.length - 1] : undefined].map((s, i, arr) => s === undefined ? null : (
            <li key={s ? s.id : `more-${i}`} className="relative">
              <span className={`absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full ring-4 ring-white ${i === 0 || i === arr.length - 1 ? "bg-brand-500" : "bg-brand-200"}`} aria-hidden />
              {s ? <span className={i === 0 || i === arr.length - 1 ? "font-semibold text-slate-900" : "text-slate-600"}>{s.name}</span> : <span className="text-slate-400">+{mid.length - 3} điểm đón khác</span>}
            </li>
          ))}
        </ol>

        {r.departTimes.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 text-xs font-medium text-slate-500">Giờ xuất bến</div>
            <div className="flex flex-wrap gap-1.5">
              {r.departTimes.map((t) => <span key={t} className="rounded-lg bg-slate-100 px-2 py-1 text-sm font-semibold text-slate-700 tabular-nums">{t}</span>)}
            </div>
          </div>
        )}
        <button type="button" className="btn-primary mt-5 w-full" onClick={onBook}>Đặt vé tuyến này<Icon name="right" className="size-4" /></button>
      </div>
    </div>
  );
}

// ---------- đội xe ----------

/** Ảnh xe thật (từ ảnh thứ hai, ảnh đầu đã làm ảnh bìa): dải ảnh vuốt ngang, ảnh lệch khỏi giữa xoay ra sau như lật trang. */
function Fleet({ o }: { o: OrgInfo }) {
  const list = useRef<HTMLUListElement>(null);
  const photos = o.photos.slice(1);
  useEffect(() => {
    const ul = list.current;
    if (!ul || reducedMotion()) return;
    let raf = 0;
    const update = () => {
      const mid = ul.scrollLeft + ul.clientWidth / 2;
      for (const li of ul.children as HTMLCollectionOf<HTMLElement>) {
        const k = Math.max(-1, Math.min(1, (li.offsetLeft + li.offsetWidth / 2 - mid) / li.offsetWidth));
        li.style.setProperty("--k", k.toFixed(3));
        li.style.setProperty("--a", Math.abs(k).toFixed(3));
      }
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
    update();
    ul.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { cancelAnimationFrame(raf); ul.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, [photos.length]);
  if (!photos.length) return null;
  return (
    <section className="pb-14 sm:pb-20" aria-labelledby="doi-xe-title">
      <div className="px-4"><SectionHead id="doi-xe-title" eyebrow="Đội xe" title={`Xe của ${o.name.replace(/^nhà xe\s+/i, "nhà xe ")}`} sub="Vuốt ngang để xem thêm ảnh xe." /></div>
      <div className="relative">
      <ul ref={list} className="coverflow reveal" aria-label="Ảnh xe">
        {photos.map((p, i) => (
          <li key={p.id}>
            <img src={p.url} alt={`Xe ${o.name}, ảnh ${i + 2}`} width={p.width} height={p.height} loading="lazy" decoding="async"
              className="aspect-[16/10] w-full rounded-3xl object-cover shadow-lift" />
          </li>
        ))}
      </ul>
      {/* chuột không vuốt ngang được: nút qua lại (điện thoại thì vuốt) */}
      {photos.length > 1 && ([["left", -1, "Ảnh trước", "left-4 lg:left-[calc(50%-24rem)]"], ["right", 1, "Ảnh sau", "right-4 lg:right-[calc(50%-24rem)]"]] as const).map(([icon, dir, label, pos]) => (
        <button key={icon} type="button" aria-label={label} onClick={() => list.current?.scrollBy({ left: dir * (list.current.firstElementChild as HTMLElement).offsetWidth, behavior: reducedMotion() ? "auto" : "smooth" })}
          className={`pressable glass-light absolute top-1/2 hidden size-12 -translate-y-1/2 items-center justify-center rounded-full text-slate-800 sm:flex ${pos}`}>
          <Icon name={icon} />
        </button>
      ))}
      </div>
    </section>
  );
}

// ---------- 3 bước ----------

function Steps({ holdMinutes }: { holdMinutes: number }) {
  const steps: { icon: IconName; title: string; text: string }[] = [
    { icon: "bus", title: "Chọn chuyến", text: "Xem giờ chạy, giá vé và số chỗ còn trống của từng chuyến." },
    { icon: "seat", title: "Chọn chỗ", text: "Sơ đồ ghế giống trên xe, chọn đúng chỗ bạn thích, tối đa 6 chỗ." },
    { icon: "check", title: "Giữ chỗ", text: `Nhà xe giữ chỗ ${holdMinutes} phút. Chuyển khoản bằng mã QR hoặc chờ nhà xe gọi xác nhận.` },
  ];
  return (
    <section className="brand-surface relative isolate overflow-hidden px-4 py-16 sm:py-24" aria-labelledby="buoc-title">
      <div className="brand-glow top-10 -left-24 size-80" aria-hidden />
      <div className="accent-glow -right-20 bottom-0 size-80" aria-hidden />
      <div className="relative mx-auto max-w-5xl">
        <SectionHead id="buoc-title" dark eyebrow="Đặt vé dễ dàng" title="Ba bước, chưa tới một phút" />
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="reveal flip glass-dark relative rounded-3xl p-5" style={{ "--d": `${i * 140}ms` } as CSSProperties}>
              <span className="absolute top-4 right-5 text-5xl font-black text-white/5 tabular-nums" aria-hidden>{i + 1}</span>
              <span className="icon-chip size-11 bg-brand-500 text-white shadow-glow"><Icon name={s.icon} /></span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-1 text-sm on-dark-muted">{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="road mx-auto mt-10 max-w-md opacity-40" aria-hidden />
      </div>
    </section>
  );
}

// ---------- đặt vé ----------

const dayChip = (d: string, i: number) => {
  if (i < 2) return i === 0 ? "Hôm nay" : "Ngày mai";
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return `${w === 0 ? "CN" : `T${w + 1}`}, ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

type Stop = PublicRoute["stops"][number];
/** Điểm đón (bỏ bến cuối) và điểm trả (sau điểm đón; trống = bến cuối). */
function StopPickers({ stops, pickup, dropoff, onPickup, onDropoff }: { stops: Stop[]; pickup: number | ""; dropoff: number | ""; onPickup: (v: number | "") => void; onDropoff: (v: number | "") => void }) {
  const from = pickup ? stops.findIndex((s) => s.id === pickup) : 0;
  return (
    <>
      <Field label="Điểm đón">
        <select className="input" value={pickup} onChange={(e) => onPickup(e.target.value ? Number(e.target.value) : "")}>
          {stops.slice(0, -1).map((s, i) => <option key={s.id} value={i ? s.id : ""}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Điểm trả">
        <select className="input" value={dropoff} onChange={(e) => onDropoff(e.target.value ? Number(e.target.value) : "")}>
          {stops.slice(from + 1).map((s, i, arr) => <option key={s.id} value={i === arr.length - 1 ? "" : s.id}>{s.name}</option>)}
        </select>
      </Field>
    </>
  );
}

/** "07:30" + 95 phút → "09:05", kèm số ngày vượt qua nửa đêm. */
function clockPlus(hhmm: string, min: number) {
  const [h, m] = hhmm.split(":").map(Number);
  const t = h * 60 + m + min;
  return { time: `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`, days: Math.floor(t / 1440) };
}

function DayChips({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today(), i)), []);
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:col-span-2" role="group" aria-label="Chọn nhanh trong 7 ngày tới">
      {days.map((d, i) => (
        <button key={d} type="button" onClick={() => onChange(d)} aria-pressed={d === date}
          className={`pressable shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${d === date ? "bg-brand-500 text-white shadow-glow" : "border border-slate-200 bg-white text-slate-700 hover:border-brand-200"}`}>
          {dayChip(d, i)}
        </button>
      ))}
    </div>
  );
}

// ---------- chân trang, thanh đặt vé nổi ----------

function Footer({ o, onBook }: { o: OrgInfo; onBook: () => void }) {
  return (
    <footer className="brand-surface relative isolate overflow-hidden px-5 pt-14 pb-28 md:pb-14">
      <div className="brand-glow -top-24 right-0 size-72" aria-hidden />
      <div className="relative mx-auto flex max-w-5xl flex-col gap-8 md:flex-row md:items-end md:justify-between">
        <div className="reveal">
          <div className="text-2xl font-black tracking-tight">{o.name}</div>
          <ul className="mt-3 space-y-1.5 text-sm on-dark-muted">
            {o.phone && <li className="flex items-center gap-2"><Icon name="phone" className="size-4 text-brand-400" /><a href={`tel:${o.phone}`} className="hover:text-white">Tổng đài {fmtPhone(o.phone)}</a></li>}
            {o.address && <li className="flex items-start gap-2"><Icon name="pin" className="mt-0.5 size-4 shrink-0 text-brand-400" />{o.address}</li>}
          </ul>
        </div>
        <div className="reveal flex flex-wrap gap-2">
          {o.phone && <a href={`tel:${o.phone}`} className="btn glass-dark h-12 px-5 text-base"><Icon name="phone" />Gọi đặt vé</a>}
          <button type="button" className="btn-primary h-12 px-6 text-base" onClick={onBook}><Icon name="ticket" />Đặt vé online</button>
        </div>
      </div>
      <div className="relative mx-auto mt-10 max-w-5xl border-t border-white/10 pt-5 text-xs on-dark-faint">Đặt vé trực tuyến qua Tavo</div>
    </footer>
  );
}

function Dock({ o, show, onBook }: { o: OrgInfo; show: boolean; onBook: () => void }) {
  const hidden = show ? undefined : "";
  return (
    <>
      {/* điện thoại: bám cạnh dưới */}
      <div className="dock dock-bottom fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden" data-hidden={hidden} aria-hidden={!show}>
        <div className="glass-light mx-auto flex max-w-lg items-center gap-2 rounded-2xl p-2">
          {o.phone && (
            <a href={`tel:${o.phone}`} tabIndex={show ? 0 : -1} className="pressable flex size-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700" aria-label={`Gọi ${fmtPhone(o.phone)}`}>
              <Icon name="phone" />
            </a>
          )}
          <button type="button" tabIndex={show ? 0 : -1} className="btn-primary h-12 flex-1 text-base" onClick={onBook}><Icon name="ticket" />Đặt vé ngay</button>
        </div>
      </div>
      {/* máy tính: bám cạnh trên */}
      <div className="dock dock-top brand-surface fixed inset-x-0 top-0 z-40 hidden border-b border-white/10 md:block" data-hidden={hidden} aria-hidden={!show}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-2.5">
          <span className="truncate font-semibold">{o.name}</span>
          <div className="flex items-center gap-2">
            {o.phone && <a href={`tel:${o.phone}`} tabIndex={show ? 0 : -1} className="btn glass-dark"><Icon name="phone" className="size-4" />{fmtPhone(o.phone)}</a>}
            <button type="button" tabIndex={show ? 0 : -1} className="btn-primary" onClick={onBook}><Icon name="ticket" className="size-4" />Đặt vé ngay</button>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- hook ----------

/** Thanh đặt vé hiện khi đã lướt qua đầu trang và chưa tới khung đặt vé. */
function useDock(hero: React.RefObject<HTMLElement>, booking: React.RefObject<HTMLElement>, ready: boolean) {
  const [state, setState] = useState({ hero: true, booking: false });
  useEffect(() => {
    if (!ready || !hero.current || !booking.current) return;
    const io = new IntersectionObserver((es) => {
      setState((s) => {
        const n = { ...s };
        for (const e of es) {
          if (e.target === hero.current) n.hero = e.isIntersecting;
          if (e.target === booking.current) n.booking = e.isIntersecting;
        }
        return n;
      });
    }, { rootMargin: "-25% 0px -25% 0px" });
    io.observe(hero.current);
    io.observe(booking.current);
    return () => io.disconnect();
  }, [ready, hero, booking]);
  return !state.hero && !state.booking;
}

/** Gắn data-shown cho các phần tử .reveal khi cuộn tới (hiệu ứng trong index.css). */
function useReveal(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        (e.target as HTMLElement).dataset.shown = "";
        io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll<HTMLElement>(".reveal:not([data-shown])").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ready]);
}

/** Thẻ nghiêng theo chuột (chỉ chuột: trên điện thoại vuốt để cuộn, không nghiêng). */
function useTilt<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  return {
    ref,
    onPointerMove: (e: React.PointerEvent<T>) => {
      const el = ref.current;
      if (!el || e.pointerType !== "mouse" || reducedMotion()) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--ry", `${(x - 0.5) * 10}deg`);
      el.style.setProperty("--rx", `${(0.5 - y) * 8}deg`);
      el.style.setProperty("--gx", `${x * 100}%`);
      el.style.setProperty("--gy", `${y * 100}%`);
      el.dataset.tilting = "";
    },
    onPointerLeave: () => {
      const el = ref.current;
      if (!el) return;
      for (const k of ["--rx", "--ry", "--gx", "--gy"]) el.style.removeProperty(k);
      delete el.dataset.tilting;
    },
  };
}

/** Chuyến trong ngày. Giờ hiện theo điểm đón, điểm trả khách đã chọn (giờ xuất bến cộng thời gian tới điểm đó). */
function TripResults({ slug, routeId, date, stops, pickup, dropoff, onPick }: { slug: string; routeId: number; date: string; stops: Stop[]; pickup: number | ""; dropoff: number | ""; onPick: (id: number) => void }) {
  const q = useQuery({ queryKey: ["pubTrips", slug, routeId, date], queryFn: () => api.get<PublicTrip[]>(`/public/${slug}/trips?routeId=${routeId}&date=${date}`) });
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  if (!q.data.length) return <Empty icon="bus">{fmtDay(date)} không còn chuyến nào bán online. Chọn ngày khác hoặc gọi nhà xe.</Empty>;
  const a = stops.find((s) => s.id === pickup) ?? stops[0];
  const b = stops.find((s) => s.id === dropoff) ?? stops[stops.length - 1];
  const dayText = (n: number) => (n === 1 ? " hôm sau" : n > 1 ? ` +${n} ngày` : "");
  return (
    <ul className="stagger space-y-2">
      <li className="text-sm text-slate-600">{fmtDay(date)} · {q.data.length} chuyến · {a.name} → {b.name}, đi khoảng {minutesText(b.offsetMinutes - a.offsetMinutes)}</li>
      {q.data.map((t) => {
        const on = clockPlus(t.departTime, a.offsetMinutes);
        const off = clockPlus(t.departTime, b.offsetMinutes);
        return (
        <li key={t.id}>
          <button type="button" disabled={t.free === 0} onClick={() => onPick(t.id)} className="card card-hover flex w-full items-center gap-4 p-4 text-left disabled:opacity-50 disabled:hover:translate-y-0">
            <div className="min-w-0">
              <div className="text-2xl font-bold tracking-tight tabular-nums">{on.time}{dayText(on.days) && <span className="text-sm font-normal text-slate-500">{dayText(on.days)}</span>} <span className="text-sm font-normal text-slate-500">→ {off.time}{dayText(off.days - on.days)}</span></div>
              <div className="text-sm text-slate-600">{a.offsetMinutes ? <>Đón tại {a.name} · xe xuất bến {t.departTime}</> : <>Xuất bến {a.name}</>}</div>
              <div className="text-sm text-slate-500">{t.layout}</div>
            </div>
            <div className="ml-auto text-right">
              <div className="text-lg font-bold text-brand-700">{money(t.price)}</div>
              <div className={`text-sm ${t.free <= 5 ? "font-medium text-accent-800" : "text-slate-500"}`}>{t.free === 0 ? "Hết chỗ" : `Còn ${t.free} chỗ`}</div>
            </div>
          </button>
        </li>
        );
      })}
    </ul>
  );
}

function SeatStep({ slug, tripId, initialPickup, initialDropoff, onBack }: { slug: string; tripId: number; initialPickup: number | ""; initialDropoff: number | ""; onBack: () => void }) {
  const q = useQuery({ queryKey: ["pubSeats", tripId], queryFn: () => api.get<PublicSeats>(`/public/${slug}/trips/${tripId}`) });
  const nav = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [salutation, setSalutation] = useState<Salutation | null>(null);
  const [phone, setPhone] = useState("");
  const [pickup, setPickup] = useState<number | "">(initialPickup);
  const [dropoff, setDropoff] = useState<number | "">(initialDropoff);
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
