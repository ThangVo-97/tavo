import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { chooseView, type Perm } from "../lib/api";
import { useCan, useLogout, useMe } from "../lib/session";
import { Icon, type IconName } from "./Icon";
import { pageReady, pageTransition, pageTransitionRunning } from "../lib/viewTransition";
import { Bubble } from "./Bubble";
import { Bell } from "../features/notifications/Bell";
import { useOpenFromPush } from "../features/notifications/hooks";

export function Logo({ light, sub }: { light?: boolean; sub?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <img src="/favicon.svg" alt="" className="size-9 shrink-0 rounded-xl shadow-glow" />
      <div className="min-w-0 leading-tight">
        <div className={`text-lg font-bold tracking-tight ${light ? "text-white" : "text-slate-900"}`}>Tavo</div>
        {sub && <div className={`truncate text-xs ${light ? "on-dark-faint" : "text-slate-500"}`}>{sub}</div>}
      </div>
    </div>
  );
}

type Item = { to: string; label: string; short: string; icon: IconName; perm?: Perm };
const MENU: Item[] = [
  { to: "/", label: "Tổng quan", short: "Tổng quan", icon: "home" },
  { to: "/tickets", label: "Bán vé", short: "Bán vé", icon: "ticket", perm: "tickets" },
  { to: "/dispatch", label: "Điều xe", short: "Điều xe", icon: "board" },
  { to: "/parcels", label: "Hàng gửi", short: "Hàng gửi", icon: "box", perm: "tickets" },
  { to: "/routes", label: "Tuyến, lịch chạy", short: "Tuyến", icon: "route" },
  { to: "/vehicles", label: "Xe, sơ đồ ghế", short: "Xe", icon: "bus" },
  { to: "/partners", label: "Cộng tác viên", short: "CTV", icon: "partner", perm: "partners" },
  { to: "/staff", label: "Nhân viên", short: "Nhân viên", icon: "users", perm: "staff" },
  { to: "/expenses", label: "Chi phí", short: "Chi phí", icon: "wallet", perm: "expenses" },
  { to: "/report", label: "Lãi lỗ", short: "Lãi lỗ", icon: "chart", perm: "finance" },
  { to: "/settings", label: "Cài đặt", short: "Cài đặt", icon: "settings", perm: "settings" },
];
const isOn = (path: string, to: string) => (to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`));

const sameLink = (l: string) => l;

/** Bề rộng menu điện thoại (w-72); trang trượt sang phải gần bằng chừng này khi mở menu. */
const MENU_W = 288;

/**
 * Khung trang quản lý. Máy tính: menu cố định bên trái, chuyển trang có hiệu ứng mờ chéo. iPad dọc (768–1023px): thanh menu hẹp chỉ biểu tượng và tên ngắn.
 * Điện thoại: menu nằm dưới trang, kiểu iOS: mở menu thì trang trượt sang phải, thu nhỏ, bo góc, tối đi; chạm trang, vuốt sang trái
 * hoặc Esc để đóng. Mọi chuyển động đọc biến CSS --menu (0 đóng … 1 mở): khi vuốt chỉ đổi biến này theo ngón tay, không qua React.
 * Mục đang chọn được đánh dấu bằng bong bóng kính trượt như giọt nước.
 */
export function Shell({ children }: { children: ReactNode }) {
  const me = useMe().data;
  const can = useCan();
  const logout = useLogout();
  useOpenFromPush(sameLink);
  const [open, setOpen] = useState(false);
  const [opens, setOpens] = useState(0); // đếm lần mở: các mục menu trượt vào lại mỗi lần mở
  // trang "đóng băng" (position: fixed) trong lúc menu mở để thu nhỏ đúng khung màn hình; nhớ chỗ đang cuộn để trả lại
  const [frozen, setFrozen] = useState<{ y: number; path: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const restoreY = useRef<number | null>(null);
  const loc = useLocation();
  const [lastPath, setLastPath] = useState(loc.pathname);
  if (lastPath !== loc.pathname) {
    setLastPath(loc.pathname);
    setOpen(false);
  }
  useLayoutEffect(() => pageReady(), [loc.pathname]);
  useLayoutEffect(() => {
    if (frozen || restoreY.current === null) return;
    window.scrollTo(0, restoreY.current);
    restoreY.current = null;
  }, [frozen]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  // xoay máy hay kéo rộng cửa sổ sang cỡ iPad thì đã có thanh menu cố định: đóng menu điện thoại
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(min-width: 768px)");
    const k = () => mq.matches && setOpen(false);
    mq.addEventListener("change", k);
    return () => mq.removeEventListener("change", k);
  }, [open]);
  // đóng xong thì trả trang về cuộn bình thường (dự phòng khi transitionend không tới)
  useEffect(() => {
    if (open || !frozen) return;
    const id = setTimeout(unfreeze, 800);
    return () => clearTimeout(id);
  });

  const openMenu = () => {
    setFrozen((f) => f ?? { y: window.scrollY, path: loc.pathname });
    setOpens((n) => n + 1);
    setOpen(true);
  };
  function unfreeze() {
    if (!frozen) return;
    restoreY.current = frozen.path === loc.pathname ? frozen.y : 0; // sang trang khác thì về đầu trang
    setFrozen(null);
  }

  // vuốt sang trái để đóng: trang và menu bám theo ngón tay, thả ra thì đóng nếu đã kéo quá 1/3 hoặc vuốt nhanh
  const drag = useRef<{ x: number; t: number; p: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const setMenu = (p: number) => root.current?.style.setProperty("--menu", String(p));
  const down = (e: PointerEvent) => { if (open) drag.current = { x: e.clientX, t: e.timeStamp, p: 1, moved: false }; };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = Math.min(0, e.clientX - d.x);
    if (!d.moved) {
      if (dx > -6) return;
      d.moved = true;
      root.current?.setAttribute("data-dragging", "");
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    d.p = Math.max(0, 1 + dx / MENU_W);
    setMenu(d.p);
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    root.current?.removeAttribute("data-dragging");
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
    const speed = (e.clientX - d.x) / Math.max(1, e.timeStamp - d.t); // px/ms, âm là sang trái
    const close = d.p < 0.67 || speed < -0.35;
    setMenu(close ? 0 : 1);
    if (close) setOpen(false);
  };
  const swallowAfterDrag = (e: MouseEvent) => {
    if (!justDragged.current) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const dragProps = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onClickCapture: swallowAfterDrag };

  // vừa đăng xuất: dữ liệu người dùng đã xóa, đang chuyển về trang đăng nhập
  if (!me) return null;
  const items = MENU.filter((m) => !m.perm || can(m.perm));
  const initials = me.name.split(" ").slice(-1)[0]?.[0] ?? "?";
  const user = (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-3 px-2 py-1">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{initials}</span>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">{me.name}</div>
          <div className="truncate text-xs on-dark-faint">{me.roleLabel}</div>
        </div>
      </div>
      <Bell row className="mt-2" />
      {can("tickets") && <Link to="/m" onClick={() => chooseView("phone")} className="pressable mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm on-dark-muted hover:bg-white/10 hover:text-white md:hidden"><Icon name="phone" />Bản điện thoại</Link>}
      <button type="button" onClick={() => logout.mutate()} className="pressable mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm on-dark-muted hover:bg-white/10 hover:text-white"><Icon name="logout" />Đăng xuất</button>
    </div>
  );
  const side = (nav: ReactNode) => (
    <>
      <div className="brand-glow -top-16 -left-10 size-48" aria-hidden />
      <div className="accent-glow bottom-24 -right-16 size-40" aria-hidden />
      <div className="relative px-5 pt-5 pb-3"><Logo light sub={me.org.name} /></div>
      <div className="relative flex-1 overflow-y-auto">{nav}</div>
      <div className="relative">{user}</div>
    </>
  );
  const page: CSSProperties | undefined = frozen ? {
    position: "fixed", inset: 0, overflow: "hidden", transformOrigin: "0 50%",
    transform: `translateX(calc(var(--menu) * ${MENU_W - 24}px)) scale(calc(1 - var(--menu) * 0.14))`,
    borderRadius: "calc(var(--menu) * 28px)",
  } : undefined;
  return (
    <div ref={root} className="min-h-dvh md:pl-20 lg:pl-64" style={{ "--menu": open ? 1 : 0 } as CSSProperties}>
      <aside className="brand-surface fixed inset-y-0 left-0 hidden w-64 flex-col overflow-hidden lg:flex">{side(<NavList items={items} vt />)}</aside>
      {/* iPad dọc: thanh menu hẹp, biểu tượng và tên ngắn */}
      <aside className="brand-surface fixed inset-y-0 left-0 z-30 hidden w-20 flex-col overflow-hidden md:flex lg:hidden">
        <div className="brand-glow -top-16 -left-16 size-40" aria-hidden />
        <div className="relative flex justify-center pt-4 pb-2"><img src="/favicon.svg" alt="Tavo" title={me.org.name} className="size-10 rounded-xl shadow-glow" /></div>
        <div className="relative flex-1 overflow-y-auto"><NavList items={items} vt rail /></div>
        <div className="relative flex flex-col items-center gap-2 border-t border-white/10 py-3">
          <Bell />
          <span title={`${me.name} · ${me.roleLabel}`} className="flex size-9 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{initials}</span>
          <button type="button" onClick={() => logout.mutate()} title="Đăng xuất" aria-label="Đăng xuất" className="pressable rounded-xl p-2 on-dark-muted hover:bg-white/10 hover:text-white"><Icon name="logout" /></button>
        </div>
      </aside>

      {/* điện thoại: nền tối và menu nằm dưới trang; trang trượt đi để lộ menu */}
      <div className="brand-surface fixed inset-0 md:hidden" aria-hidden />
      <div
        className="menu-anim fixed inset-y-0 left-0 z-10 flex w-72 touch-pan-y flex-col overflow-hidden md:hidden"
        style={{ transform: "translateX(calc((var(--menu) - 1) * 30%)) scale(calc(0.92 + var(--menu) * 0.08))", transformOrigin: "100% 50%", opacity: "var(--menu)" }}
        aria-hidden={!open} {...(open ? {} : { inert: "" })} {...dragProps}
      >
        {side(<NavList key={opens} items={items} cascade={open} onPick={() => setOpen(false)} />)}
      </div>

      <div className="menu-anim relative z-20 min-h-dvh bg-slate-50 max-md:shadow-2xl" style={page} onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === "transform" && !open) unfreeze(); }}>
        <header className="brand-surface sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 shadow-lift md:hidden">
          <Logo light sub={me.org.name} />
          <div className="flex shrink-0 items-center gap-1">
          <Bell />
          <button type="button" className="pressable rounded-xl p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Mở menu" aria-expanded={open}><Icon name="menu" /></button>
          </div>
        </header>
        <div style={frozen ? { transform: `translateY(${-frozen.y}px)` } : undefined}>
          <PageMain key={loc.pathname}>{children}</PageMain>
        </div>
        {/* trang đang thu nhỏ: chạm để đóng menu, vuốt sang trái cũng đóng */}
        {frozen && (
          <button type="button" aria-label="Đóng menu" tabIndex={open ? 0 : -1} className="menu-anim absolute inset-0 z-50 touch-pan-y bg-slate-950 md:hidden"
            style={{ opacity: "calc(var(--menu) * 0.18)", pointerEvents: open ? "auto" : "none" }} onClick={() => setOpen(false)} {...dragProps} />
        )}
      </div>
    </div>
  );
}

/** Nội dung trang. Chuyển trang bằng View Transitions thì hiệu ứng đã có, không tự trồi lên lần nữa. */
function PageMain({ children }: { children: ReactNode }) {
  const [fade] = useState(() => !pageTransitionRunning());
  return <main className={`page-vt mx-auto max-w-7xl p-4 md:p-6 lg:p-8 ${fade ? "animate-fade-up" : ""}`}>{children}</main>;
}

/**
 * Đích của bong bóng khi người dùng bấm chọn một mục (nhấn rồi thả; chạm để cuộn hay nhấn giữ thì không tính).
 * Đích này giữ nguyên cho tới khi trang mới đổi xong (React Router đổi trang trong startTransition nên có độ trễ),
 * để bong bóng không chạy về mục cũ rồi mới sang mục mới.
 */
function usePickTarget() {
  const loc = useLocation();
  const [pending, setPending] = useState<string | null>(null);
  const [path, setPath] = useState(loc.pathname);
  if (path !== loc.pathname) {
    setPath(loc.pathname);
    setPending(null);
  }
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(() => setPending(null), 1500); // dự phòng: bấm mà trang không đổi
    return () => clearTimeout(id);
  }, [pending]);
  return { pending, pick: (to: string) => !isOn(loc.pathname, to) && setPending(to) };
}

/**
 * Danh sách menu. Mục đang chọn nằm trong bong bóng kính: đổi mục thì bong bóng trượt tới như giọt nước, nhấn giữ thì phồng lên.
 * `vt`: menu máy tính, chuyển trang bằng View Transitions. `cascade`: menu điện thoại vừa mở, các mục trượt vào lần lượt.
 */
function NavList({ items, onPick, vt, cascade, rail }: { items: Item[]; onPick?: () => void; vt?: boolean; cascade?: boolean; rail?: boolean }) {
  const loc = useLocation();
  const navigate = useNavigate();
  const box = useRef<HTMLElement>(null);
  const picked = usePickTarget();
  const [at, setAt] = useState<{ y: number; h: number } | null>(null);
  const target = picked.pending ?? items.find((m) => isOn(loc.pathname, m.to))?.to ?? null;
  useLayoutEffect(() => {
    const el = target ? box.current?.querySelector<HTMLElement>(`[data-to="${target}"]`) : null;
    setAt(el ? { y: el.offsetTop, h: el.offsetHeight } : null);
  }, [target, items.length]);
  const go = (e: MouseEvent<HTMLAnchorElement>, to: string) => {
    onPick?.();
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // mở tab mới: không đổi mục đang chọn
    if (!vt) return picked.pick(to); // điện thoại: bấm chọn xong thì bong bóng nhảy qua ngay
    if (isOn(loc.pathname, to)) return;
    // máy tính: màn hình "chụp đứng" trong lúc dựng trang mới, bong bóng nhảy khi trang mới đã vào (đường dẫn đổi) để thấy trọn cú nhảy
    e.preventDefault();
    pageTransition(() => navigate(to));
  };
  return (
    <nav ref={box} className={`relative flex flex-col gap-0.5 ${rail ? "p-2" : "p-3"} ${cascade === undefined ? "stagger" : ""}`}>
      <div className={`absolute top-0 ${rail ? "inset-x-2" : "inset-x-3"}`}>
        <Bubble pos={at?.y ?? null} size={at?.h ?? 44} axis="y" className="bubble-dark rounded-xl" />
      </div>
      {items.map((m, i) => (
        <NavLink key={m.to} to={m.to} end={m.to === "/"} data-to={m.to} onClick={(e) => go(e, m.to)}
          style={cascade ? { animationDelay: `${90 + i * 32}ms` } : undefined}
          title={rail ? m.label : undefined}
          className={({ isActive }) => `pressable group relative flex items-center rounded-xl font-medium ${rail ? "flex-col gap-1 px-1 py-2 text-center text-[11px] leading-tight" : "gap-3 px-3 py-2.5 text-sm"} transition-colors duration-300 ${cascade ? "animate-menu-item" : ""} ${isActive ? "text-white" : "on-dark-muted hover:text-white"}`}>
          {({ isActive }) => (
            <><Icon name={m.icon} className={`size-5 transition-[color,scale] duration-500 ease-spring ${isActive ? "text-brand-400" : "group-hover:scale-110"}`} />{rail ? m.short : m.label}</>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
