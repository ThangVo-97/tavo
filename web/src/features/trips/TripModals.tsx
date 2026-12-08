import { useState } from "react";
import { api } from "../../lib/api";
import { daysUntil, money, today } from "../../lib/format";
import { MoneyInput } from "../../components/MoneyInput";
import { ErrorBox, Field, Modal, Spinner } from "../../components/ui";
import { useCrew, useLayouts, useVehicles } from "../fleet/hooks";
import { VEHICLE_STATUS } from "../fleet/types";
import { useRoutes } from "../routes/hooks";
import { useTicketAction } from "./hooks";
import type { Trip } from "./types";

/** Xếp xe, tài xế, phụ xe; đổi giờ, giá, ghi chú; hủy chuyến. */
export function AssignModal({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const vehicles = useVehicles();
  const crew = useCrew();
  const [vehicleId, setVehicleId] = useState<number | "">(trip.vehicle?.id ?? "");
  const [driverId, setDriverId] = useState<number | "">(trip.crew.find((c) => c.role === "DRIVER")?.userId ?? "");
  const [driver2, setDriver2] = useState<number | "">(trip.crew.filter((c) => c.role === "DRIVER")[1]?.userId ?? "");
  const [helperId, setHelperId] = useState<number | "">(trip.crew.find((c) => c.role === "ASSISTANT")?.userId ?? "");
  const [departTime, setDepartTime] = useState(trip.departTime);
  const [price, setPrice] = useState<number | "">(trip.price);
  const [note, setNote] = useState(trip.note ?? "");
  const save = useTicketAction(() => api.patch(`/admin/trips/${trip.id}`, {
    vehicleId: vehicleId || null,
    crew: [
      ...(driverId ? [{ userId: driverId, role: "DRIVER" }] : []), ...(driver2 ? [{ userId: driver2, role: "DRIVER" }] : []),
      ...(helperId ? [{ userId: helperId, role: "ASSISTANT" }] : []),
    ],
    price: price === "" ? undefined : price, note: note || null,
    ...(departTime !== trip.departTime ? { departTime } : {}),
  }), "Đã lưu chuyến");
  const cancel = useTicketAction(() => api.post(`/admin/trips/${trip.id}/status`, { status: "CANCELLED" }), "Đã hủy chuyến");
  // tài xế, phụ xe chung một vai trò; ai chưa có GPLX vẫn chọn lái được nhưng có cảnh báo
  const drivers = crew.data ?? [];
  const helpers = drivers;
  const v = vehicles.data?.find((x) => x.id === vehicleId);
  const licenseWarn = (id: number | "") => {
    const d = drivers.find((x) => x.id === id);
    if (d && !d.licenseNo && !d.licenseExpiry) return "Người này chưa có GPLX";
    return d?.licenseExpiry && d.licenseExpiry < trip.date ? `GPLX hết hạn ${d.licenseExpiry.split("-").reverse().join("/")}` : undefined;
  };
  return (
    <Modal title={`${trip.departTime} · ${trip.route.name}`} onClose={onClose}>
      {vehicles.isPending || crew.isPending ? <Spinner full /> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
          <Field label="Xe" hint={v ? `${v.layoutName}${v.layoutId !== trip.layout.id ? " · khác sơ đồ đang bán, ghế đã bán phải có trên xe này" : ""}${v.warnings.filter((w) => w.days < 0).map((w) => ` · ${w.doc} hết hạn`).join("")}` : undefined}>
            <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chưa xếp xe</option>
              {vehicles.data?.filter((x) => x.status !== "RETIRED").map((x) => (
                <option key={x.id} value={x.id}>{x.plate} · {x.seatCount} chỗ{x.status !== "ACTIVE" ? ` (${VEHICLE_STATUS[x.status]})` : ""}</option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tài xế chính" error={licenseWarn(driverId)}>
              <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Chưa chọn</option>
                {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}{d.licenseNo || d.licenseExpiry ? "" : " (chưa có GPLX)"}</option>)}
              </select>
            </Field>
            <Field label="Tài xế thứ hai" hint="Tuyến dài, chạy đêm" error={licenseWarn(driver2)}>
              <select className="input" value={driver2} onChange={(e) => setDriver2(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Không có</option>
                {drivers.filter((d) => d.id !== driverId).map((d) => <option key={d.id} value={d.id}>{d.name}{d.licenseNo || d.licenseExpiry ? "" : " (chưa có GPLX)"}</option>)}
              </select>
            </Field>
            <Field label="Phụ xe">
              <select className="input" value={helperId} onChange={(e) => setHelperId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Không có</option>
                {helpers.filter((d) => d.id !== driverId && d.id !== driver2).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Giờ xuất bến" hint={trip.status !== "SCHEDULED" ? "Chuyến đã đón khách, không đổi giờ" : undefined}>
              <input type="time" className="input" value={departTime} disabled={trip.status !== "SCHEDULED"} onChange={(e) => setDepartTime(e.target.value)} />
            </Field>
            <Field label="Giá vé" hint="Chỉ áp dụng cho vé bán sau"><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá vé" /></Field>
          </div>
          <Field label="Ghi chú cho chuyến"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {save.error && <ErrorBox error={save.error} />}
          <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3">
            {(trip.status === "SCHEDULED" || trip.status === "BOARDING") ? (
              <button type="button" className="btn-danger" disabled={cancel.isPending}
                onClick={() => window.confirm(`Hủy chuyến ${trip.departTime} ${trip.route.name}? Chuyến còn vé thì phải chuyển khách sang chuyến khác trước.`) && cancel.mutate(undefined, { onSuccess: onClose })}>
                Hủy chuyến
              </button>
            ) : <span />}
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
              <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Thêm chuyến tăng cường ngoài lịch cố định. */
export function ExtraTripModal({ date, onClose }: { date: string; onClose: () => void }) {
  const routes = useRoutes();
  const layouts = useLayouts();
  const vehicles = useVehicles();
  const [routeId, setRouteId] = useState<number | "">("");
  const [day, setDay] = useState(daysUntil(date) < 0 ? today() : date);
  const [time, setTime] = useState("10:00");
  const [layoutId, setLayoutId] = useState<number | "">("");
  const [vehicleId, setVehicleId] = useState<number | "">("");
  const [price, setPrice] = useState<number | "">("");
  const [note, setNote] = useState("");
  const route = routes.data?.find((r) => r.id === routeId);
  const m = useTicketAction(() => api.post("/admin/trips", { routeId, date: day, departTime: time, layoutId, price: price || 0, vehicleId: vehicleId || null, note: note || null }), "Đã thêm chuyến");
  const pickVehicle = (id: number | "") => {
    setVehicleId(id);
    const v = vehicles.data?.find((x) => x.id === id);
    if (v) setLayoutId(v.layoutId);
  };
  const pickRoute = (id: number | "") => {
    setRouteId(id);
    const s = routes.data?.find((r) => r.id === id)?.schedules[0];
    if (s) { setPrice(s.price); setLayoutId((l) => l || s.layoutId); }
  };
  if (routes.isPending || layouts.isPending || vehicles.isPending) return <Modal title="Chuyến tăng cường" onClose={onClose}><Spinner full /></Modal>;
  return (
    <Modal title="Chuyến tăng cường" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(undefined, { onSuccess: onClose }); }}>
        <Field label="Tuyến">
          <select className="input" value={routeId} required onChange={(e) => pickRoute(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Chọn tuyến…</option>
            {routes.data?.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ngày"><input type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} required /></Field>
          <Field label="Giờ xuất bến" hint={route ? `Tới nơi sau ${Math.round(route.durationMinutes / 60 * 10) / 10} giờ` : undefined}><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} required /></Field>
          <Field label="Xe (chọn sau cũng được)">
            <select className="input" value={vehicleId} onChange={(e) => pickVehicle(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chưa xếp xe</option>
              {vehicles.data?.filter((v) => v.status === "ACTIVE").map((v) => <option key={v.id} value={v.id}>{v.plate} · {v.seatCount} chỗ</option>)}
            </select>
          </Field>
          <Field label="Sơ đồ ghế bán">
            <select className="input" value={layoutId} required onChange={(e) => setLayoutId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chọn sơ đồ…</option>
              {layouts.data?.layouts.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.seatCount} chỗ)</option>)}
            </select>
          </Field>
          <Field label="Giá vé" hint={price ? money(price) : undefined}><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá vé" required /></Field>
        </div>
        <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: tăng cường dịp lễ" /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={m.isPending}>{m.isPending ? "Đang thêm…" : "Thêm chuyến"}</button>
        </div>
      </form>
    </Modal>
  );
}
