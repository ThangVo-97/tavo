import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { homeOf, type Perm } from "../lib/api";
import { useMe } from "../lib/session";
import { Shell } from "../components/Shell";
import { Empty, ErrorBox, Spinner } from "../components/ui";
import { LoginPage } from "../features/auth/LoginPage";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { DriverHome, DriverTrip } from "../features/driver/DriverPages";
import { ExpensesPage } from "../features/finance/ExpensesPage";
import { ReportPage } from "../features/finance/ReportPage";
import { PartnerApp } from "../features/partners/PartnerApp";
import { PartnersPage } from "../features/partners/PartnersPage";
import { VehiclesPage } from "../features/fleet/VehiclesPage";
import { BookPage } from "../features/public/BookPage";
import { TicketPage } from "../features/public/TicketPage";
import { RoutesPage } from "../features/routes/RoutesPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { StaffPage } from "../features/staff/StaffPage";
import { TicketsPage } from "../features/tickets/TicketsPage";
import { DispatchPage } from "../features/trips/DispatchPage";

/** Trang quản lý: phải đăng nhập và có vai trò quản lý; `perm` thì phải có quyền đó. */
function Staff({ perm, children }: { perm?: Perm; children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <Spinner full />;
  if (me.error) return <div className="p-4"><ErrorBox error={me.error} /></div>;
  if (!me.data) return <Navigate to="/login" replace />;
  if (!me.data.staff) return <Navigate to={homeOf(me.data)} replace />;
  return <Shell>{perm && !me.data.perms.includes(perm) ? <Empty icon="alert">Bạn chưa có quyền xem trang này. Nhờ chủ nhà xe cấp thêm.</Empty> : children}</Shell>;
}

function Crew({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <Spinner full />;
  if (!me.data) return <Navigate to="/login" replace />;
  if (!me.data.crew) return <Navigate to={homeOf(me.data)} replace />;
  return <>{children}</>;
}

/** App cộng tác viên: tài khoản vai trò cộng tác viên. */
function Partner({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <Spinner full />;
  if (!me.data) return <Navigate to="/login" replace />;
  if (!me.data.partner) return <Navigate to={homeOf(me.data)} replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/book/:slug" element={<BookPage />} />
      <Route path="/ticket/:code" element={<TicketPage />} />
      <Route path="/driver" element={<Crew><DriverHome /></Crew>} />
      <Route path="/driver/trips/:id" element={<Crew><DriverTrip /></Crew>} />
      <Route path="/ctv" element={<Partner><PartnerApp /></Partner>} />
      <Route path="/" element={<Staff><DashboardPage /></Staff>} />
      <Route path="/tickets" element={<Staff perm="tickets"><TicketsPage /></Staff>} />
      <Route path="/dispatch" element={<Staff><DispatchPage /></Staff>} />
      <Route path="/routes" element={<Staff><RoutesPage /></Staff>} />
      <Route path="/vehicles" element={<Staff><VehiclesPage /></Staff>} />
      <Route path="/staff" element={<Staff perm="staff"><StaffPage /></Staff>} />
      <Route path="/partners" element={<Staff perm="partners"><PartnersPage /></Staff>} />
      <Route path="/expenses" element={<Staff perm="expenses"><ExpensesPage /></Staff>} />
      <Route path="/report" element={<Staff perm="finance"><ReportPage /></Staff>} />
      <Route path="/settings" element={<Staff perm="settings"><SettingsPage /></Staff>} />
      <Route path="*" element={<div className="p-6"><Empty icon="alert">Không tìm thấy trang. <a href="/" className="text-brand-700 underline">Về trang chủ</a></Empty></div>} />
    </Routes>
  );
}
