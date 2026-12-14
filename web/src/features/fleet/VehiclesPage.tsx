import { useState } from "react";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { useCan } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { SeatMap } from "../../components/SeatMap";
import { Empty, ErrorBox, Field, Modal, PageTitle, Segmented, Spinner } from "../../components/ui";
import { useLayouts, useSave, useVehicles } from "./hooks";
import { LayoutEditor } from "./LayoutEditor";
import { VEHICLE_STATUS, type Layout, type Vehicle, type VehicleStatus } from "./types";

const DOC_TONE = (days: number) => (days < 0 ? "text-red-600 font-medium" : days <= 30 ? "text-accent-800 font-medium" : "");

/** /vehicles: xe (giấy tờ, trạng thái) và sơ đồ ghế. */
export function VehiclesPage() {
  const [tab, setTab] = useState<"vehicles" | "layouts">("vehicles");
  return (
    <div>
      <PageTitle title="Xe, sơ đồ ghế" actions={<Segmented value={tab} onChange={setTab} options={[{ value: "vehicles", label: "Xe" }, { value: "layouts", label: "Sơ đồ ghế" }]} />} />
      {tab === "vehicles" ? <Vehicles /> : <Layouts />}
    </div>
  );
}

function Vehicles() {
  const q = useVehicles();
  const can = useCan()("fleet");
  const [edit, setEdit] = useState<Vehicle | "new" | null>(null);
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const doc = (v: Vehicle, label: string, date: string | null) => {
    const w = v.warnings.find((x) => x.doc === label);
    return <span className={w ? DOC_TONE(w.days) : ""}>{fmtDate(date)}{w && (w.days < 0 ? " (hết hạn)" : ` (còn ${w.days} ngày)`)}</span>;
  };
  return (
    <>
      <div className="mb-3 flex justify-end">{can && <button type="button" className="btn-primary" onClick={() => setEdit("new")}><Icon name="plus" />Thêm xe</button>}</div>
      {q.data.length === 0 ? <Empty icon="bus">Chưa có xe. Tạo sơ đồ ghế trước, rồi thêm xe.</Empty> : (
        <>
        {/* điện thoại: mỗi xe một thẻ */}
        <ul className="space-y-2 md:hidden">
          {q.data.map((v) => (
            <li key={v.id}>
              <button type="button" disabled={!can} onClick={() => setEdit(v)} className="card pressable block w-full p-3.5 text-left text-sm disabled:cursor-default">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-slate-900">{v.plate}</div>
                    <div className="text-slate-500">{v.layoutName}</div>
                  </div>
                  <span className={`badge shrink-0 ${v.status === "ACTIVE" ? "bg-ok-50 text-ok-800" : v.status === "MAINTENANCE" ? "bg-accent-100 text-accent-800" : "bg-slate-100 text-slate-600"}`}>{VEHICLE_STATUS[v.status]}</span>
                </div>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  <dt className="text-slate-500">Đăng kiểm</dt><dd>{doc(v, "Đăng kiểm", v.registrationExpiry)}</dd>
                  <dt className="text-slate-500">Bảo hiểm</dt><dd>{doc(v, "Bảo hiểm", v.insuranceExpiry)}</dd>
                  <dt className="text-slate-500">Phù hiệu</dt><dd>{doc(v, "Phù hiệu", v.badgeExpiry)}</dd>
                  {v.odometer !== null && <><dt className="text-slate-500">Đã chạy</dt><dd className="tabular-nums">{v.odometer.toLocaleString("vi-VN")} km</dd></>}
                </dl>
                {v.note && <div className="mt-1.5 text-xs text-slate-500">{v.note}</div>}
              </button>
            </li>
          ))}
        </ul>
        <div className="card hidden overflow-x-auto md:block">
          <table className="w-full min-w-[48rem] text-sm">
            <thead><tr><th className="th">Biển số</th><th className="th">Sơ đồ</th><th className="th">Trạng thái</th><th className="th">Đăng kiểm</th><th className="th">Bảo hiểm</th><th className="th">Phù hiệu</th><th className="th text-right">Km đã chạy</th></tr></thead>
            <tbody>
              {q.data.map((v) => (
                <tr key={v.id} className={can ? "cursor-pointer hover:bg-slate-50" : ""} onClick={() => can && setEdit(v)}>
                  <td className="td font-semibold">{v.plate}{v.note && <div className="text-xs font-normal text-slate-500">{v.note}</div>}</td>
                  <td className="td">{v.layoutName}</td>
                  <td className="td"><span className={`badge ${v.status === "ACTIVE" ? "bg-ok-50 text-ok-800" : v.status === "MAINTENANCE" ? "bg-accent-100 text-accent-800" : "bg-slate-100 text-slate-600"}`}>{VEHICLE_STATUS[v.status]}</span></td>
                  <td className="td">{doc(v, "Đăng kiểm", v.registrationExpiry)}</td>
                  <td className="td">{doc(v, "Bảo hiểm", v.insuranceExpiry)}</td>
                  <td className="td">{doc(v, "Phù hiệu", v.badgeExpiry)}</td>
                  <td className="td text-right tabular-nums">{v.odometer?.toLocaleString("vi-VN") ?? "--"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      {edit && <VehicleModal v={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function VehicleModal({ v, onClose }: { v: Vehicle | null; onClose: () => void }) {
  const layouts = useLayouts();
  const [f, setF] = useState({
    plate: v?.plate ?? "", layoutId: v?.layoutId ?? ("" as number | ""), status: v?.status ?? ("ACTIVE" as VehicleStatus),
    registrationExpiry: v?.registrationExpiry ?? "", insuranceExpiry: v?.insuranceExpiry ?? "", badgeExpiry: v?.badgeExpiry ?? "",
    odometer: v?.odometer?.toString() ?? "", note: v?.note ?? "",
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const body = { ...f, odometer: f.odometer ? Number(f.odometer.replace(/\D/g, "")) : null, registrationExpiry: f.registrationExpiry || null, insuranceExpiry: f.insuranceExpiry || null, badgeExpiry: f.badgeExpiry || null, note: f.note || null };
  const save = useSave(() => (v ? api.patch(`/admin/vehicles/${v.id}`, body) : api.post("/admin/vehicles", body)), ["vehicles", "layouts"]);
  const remove = useSave(() => api.del(`/admin/vehicles/${v!.id}`), ["vehicles", "layouts"], "Đã xóa xe");
  return (
    <Modal title={v ? `Xe ${v.plate}` : "Thêm xe"} onClose={onClose}>
      {layouts.isPending ? <Spinner full /> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Biển số"><input className="input uppercase" value={f.plate} onChange={(e) => set({ plate: e.target.value })} placeholder="51B-123.45" required /></Field>
            <Field label="Sơ đồ ghế">
              <select className="input" value={f.layoutId} required onChange={(e) => set({ layoutId: e.target.value ? Number(e.target.value) : "" })}>
                <option value="">Chọn sơ đồ…</option>
                {layouts.data?.layouts.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.seatCount} chỗ)</option>)}
              </select>
            </Field>
            <Field label="Trạng thái">
              <select className="input" value={f.status} onChange={(e) => set({ status: e.target.value as VehicleStatus })}>
                {Object.entries(VEHICLE_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field label="Số km đã chạy"><input className="input" inputMode="numeric" value={f.odometer} onChange={(e) => set({ odometer: e.target.value })} /></Field>
            <Field label="Hạn đăng kiểm"><input type="date" className="input" value={f.registrationExpiry} onChange={(e) => set({ registrationExpiry: e.target.value })} /></Field>
            <Field label="Hạn bảo hiểm"><input type="date" className="input" value={f.insuranceExpiry} onChange={(e) => set({ insuranceExpiry: e.target.value })} /></Field>
            <Field label="Hạn phù hiệu"><input type="date" className="input" value={f.badgeExpiry} onChange={(e) => set({ badgeExpiry: e.target.value })} /></Field>
          </div>
          <Field label="Ghi chú"><input className="input" value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
          <p className="text-xs text-slate-500">Giấy tờ còn dưới 30 ngày được nhắc ở Tổng quan; hết hạn thì chuyến dùng xe này hiện cảnh báo ở Điều xe.</p>
          <div className="flex flex-wrap justify-between gap-2 pt-2">
            {v ? <button type="button" className="btn-danger" onClick={() => window.confirm(`Xóa xe ${v.plate}? Xe đã chạy chuyến thì không xóa được, hãy chuyển sang Ngừng chạy.`) && remove.mutate(undefined, { onSuccess: onClose })}>Xóa xe</button> : <span />}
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

function Layouts() {
  const q = useLayouts();
  const can = useCan()("fleet");
  const [edit, setEdit] = useState<Layout | "new" | null>(null);
  const [preset, setPreset] = useState("");
  const fromPreset = useSave((key: string) => api.post("/admin/layouts", { preset: key }), ["layouts"], "Đã tạo sơ đồ từ mẫu");
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  return (
    <>
      {can && (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <select className="input w-auto" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Mẫu sơ đồ">
            <option value="">Tạo từ mẫu có sẵn…</option>
            {q.data.presets.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
          <button type="button" className="btn-soft" disabled={!preset || fromPreset.isPending} onClick={() => fromPreset.mutate(preset, { onSuccess: () => setPreset("") })}>Tạo</button>
          <button type="button" className="btn-primary" onClick={() => setEdit("new")}><Icon name="plus" />Tự vẽ sơ đồ</button>
        </div>
      )}
      {q.data.layouts.length === 0 ? <Empty icon="seat">Chưa có sơ đồ ghế. Tạo từ mẫu (giường nằm 40 chỗ, limousine 22 phòng…) rồi chỉnh lại cho đúng xe.</Empty> : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {q.data.layouts.map((l) => (
            <section key={l.id} className="card p-4">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div><h2 className="font-semibold text-slate-900">{l.name}</h2><p className="text-sm text-slate-500">{l.seatCount} chỗ · {l.vehicles} xe dùng</p></div>
                {can && <button type="button" className="btn-ghost" onClick={() => setEdit(l)}>Sửa</button>}
              </div>
              <SeatMap floors={l.floors} rows={l.rows} cols={l.cols} seats={l.seats.map((s) => ({ ...s, state: "free" }))} size="sm" />
            </section>
          ))}
        </div>
      )}
      {edit && <LayoutEditor layout={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
