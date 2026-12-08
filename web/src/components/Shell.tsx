import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { Perm } from "../lib/api";
import { useCan, useLogout, useMe } from "../lib/session";
import { Icon, type IconName } from "./Icon";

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

const MENU: { to: string; label: string; icon: IconName; perm?: Perm }[] = [
  { to: "/", label: "Tổng quan", icon: "home" },
  { to: "/tickets", label: "Bán vé", icon: "ticket", perm: "tickets" },
  { to: "/dispatch", label: "Điều xe", icon: "board" },
  { to: "/routes", label: "Tuyến, lịch chạy", icon: "route" },
  { to: "/vehicles", label: "Xe, sơ đồ ghế", icon: "bus" },
  { to: "/partners", label: "Cộng tác viên", icon: "partner", perm: "partners" },
  { to: "/staff", label: "Nhân viên", icon: "users", perm: "staff" },
  { to: "/expenses", label: "Chi phí", icon: "wallet", perm: "expenses" },
  { to: "/report", label: "Lãi lỗ", icon: "chart", perm: "finance" },
  { to: "/settings", label: "Cài đặt", icon: "settings", perm: "settings" },
];

/** Khung trang quản lý: menu trái trên máy tính, menu bật ra trên điện thoại. */
export function Shell({ children }: { children: ReactNode }) {
  const me = useMe().data!;
  const can = useCan();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const [lastPath, setLastPath] = useState(loc.pathname);
  if (lastPath !== loc.pathname) {
    setLastPath(loc.pathname);
    setOpen(false);
  }
  const items = MENU.filter((m) => !m.perm || can(m.perm));
  const initials = me.name.split(" ").slice(-1)[0]?.[0] ?? "?";
  const nav = (
    <nav className="stagger flex flex-col gap-0.5 p-3">
      {items.map((m) => (
        <NavLink key={m.to} to={m.to} end={m.to === "/"}
          className={({ isActive }) => `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition duration-200 ${isActive ? "bg-white/12 text-white shadow-inner" : "on-dark-muted hover:translate-x-0.5 hover:bg-white/8 hover:text-white"}`}>
          {({ isActive }) => (
            <>
              <span className={`absolute inset-y-2 left-0 w-1 rounded-full bg-brand-500 transition-all duration-300 ${isActive ? "opacity-100" : "scale-y-0 opacity-0"}`} aria-hidden />
              <Icon name={m.icon} className={`size-5 transition duration-200 ${isActive ? "text-brand-400" : "group-hover:scale-110"}`} />{m.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
  const user = (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-3 px-2 py-1">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{initials}</span>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">{me.name}</div>
          <div className="truncate text-xs on-dark-faint">{me.roleLabel}</div>
        </div>
      </div>
      {me.crew && <Link to="/driver" className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm on-dark-muted transition hover:bg-white/10 hover:text-white"><Icon name="bus" />Sang app tài xế</Link>}
      <button type="button" onClick={() => logout.mutate()} className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm on-dark-muted transition hover:bg-white/10 hover:text-white"><Icon name="logout" />Đăng xuất</button>
    </div>
  );
  const side = (
    <>
      <div className="brand-glow -top-16 -left-10 size-48" aria-hidden />
      <div className="accent-glow bottom-24 -right-16 size-40" aria-hidden />
      <div className="relative px-5 pt-5 pb-3"><Logo light sub={me.org.name} /></div>
      <div className="relative flex-1 overflow-y-auto">{nav}</div>
      <div className="relative">{user}</div>
    </>
  );
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="brand-surface fixed inset-y-0 left-0 hidden w-64 flex-col overflow-hidden lg:flex">{side}</aside>
      <header className="brand-surface sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 shadow-lift lg:hidden">
        <Logo light sub={me.org.name} />
        <button type="button" className="rounded-xl p-2 text-white transition hover:bg-white/10 active:scale-95" onClick={() => setOpen(true)} aria-label="Mở menu"><Icon name="menu" /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 flex lg:hidden" onClick={() => setOpen(false)}>
          <div className="brand-surface relative flex w-72 animate-slide-in-left flex-col overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="absolute top-4 right-3 z-10 rounded-xl p-2 text-white hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Đóng menu"><Icon name="x" /></button>
            {side}
          </div>
          <div className="flex-1 animate-fade-in bg-slate-950/50 backdrop-blur-[2px]" />
        </div>
      )}
      <main key={loc.pathname} className="mx-auto max-w-7xl animate-fade-up p-4 lg:p-8">{children}</main>
    </div>
  );
}
