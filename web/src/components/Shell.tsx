import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { Perm } from "../lib/api";
import { useCan, useLogout, useMe } from "../lib/session";
import { Icon, type IconName } from "./Icon";

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className={`font-semibold ${light ? "text-white" : "text-slate-900"}`}>Tavo</span>
    </div>
  );
}

const MENU: { to: string; label: string; icon: IconName; perm?: Perm }[] = [
  { to: "/", label: "Tổng quan", icon: "home" },
  { to: "/tickets", label: "Bán vé", icon: "ticket", perm: "tickets" },
  { to: "/dispatch", label: "Điều xe", icon: "board" },
  { to: "/routes", label: "Tuyến, lịch chạy", icon: "route" },
  { to: "/vehicles", label: "Xe, sơ đồ ghế", icon: "bus" },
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
  const nav = (
    <nav className="flex flex-col gap-0.5 p-3">
      {items.map((m) => (
        <NavLink key={m.to} to={m.to} end={m.to === "/"}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${isActive ? "bg-white/15 text-white" : "text-brand-100 hover:bg-white/10 hover:text-white"}`}>
          <Icon name={m.icon} />{m.label}
        </NavLink>
      ))}
    </nav>
  );
  const user = (
    <div className="border-t border-white/10 p-3">
      <div className="px-3 text-sm font-medium text-white">{me.name}</div>
      <div className="px-3 text-xs text-brand-200">{me.roleLabel} · {me.org.name}</div>
      {me.crew && <Link to="/driver" className="mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-100 hover:bg-white/10"><Icon name="bus" />Sang app tài xế</Link>}
      <button type="button" onClick={() => logout.mutate()} className="mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-100 hover:bg-white/10"><Icon name="logout" />Đăng xuất</button>
    </div>
  );
  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col bg-brand-900 lg:flex">
        <div className="px-6 py-5"><Logo light /></div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {user}
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-2.5 lg:hidden">
        <Logo light />
        <button type="button" className="rounded-lg p-2 text-white hover:bg-white/10" onClick={() => setOpen(true)} aria-label="Mở menu"><Icon name="menu" /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 flex lg:hidden" onClick={() => setOpen(false)}>
          <div className="flex w-72 flex-col bg-brand-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3"><Logo light /><button type="button" className="p-2 text-white" onClick={() => setOpen(false)} aria-label="Đóng menu"><Icon name="x" /></button></div>
            <div className="flex-1 overflow-y-auto">{nav}</div>
            {user}
          </div>
          <div className="flex-1 bg-slate-900/40" />
        </div>
      )}
      <main className="mx-auto max-w-7xl p-4 lg:p-6">{children}</main>
    </div>
  );
}
