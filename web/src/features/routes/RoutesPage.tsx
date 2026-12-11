import { useState } from "react";
import { api } from "../../lib/api";
import { minutesText, money, weekdaysText, WEEKDAYS } from "../../lib/format";
import { useCan } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { Empty, ErrorBox, Field, Modal, PageTitle, Spinner } from "../../components/ui";
import { useCrew, useLayouts, useSave, useVehicles } from "../fleet/hooks";
import { useRoutes } from "./hooks";
import type { Route, Schedule } from "./types";

/** Xe, tài xế của giờ chạy: cố định thì ghi luôn; luân phiên thì cho xem chuyến sắp tới đã xếp ai. */
function CrewText({ s }: { s: Schedule }) {
  if (s.plate && s.driverName) return <span className="text-slate-500">{s.plate} · {s.driverName}</span>;
  const n = s.next;
  const day = n ? `${n.date.slice(8)}/${n.date.slice(5, 7)}` : "";
  const fixed = [s.plate, s.driverName].filter(Boolean).join(" · ");
  return (
    <span className="basis-full text-slate-500">
      {fixed ? `${fixed} · ` : "Xe luân phiên · "}
      {!n ? "chưa có chuyến sắp tới" : n.plate && n.driverName ? `${day}: ${n.plate}, ${n.driverName}` : <span className="text-accent-800">{day}: chưa xếp {n.plate ? "tài xế" : "xe"}</span>}
    </span>
  );
}

/** /routes: tuyến (điểm dừng, thời gian) và lịch chạy cố định của từng tuyến. */
export function RoutesPage() {
  const q = useRoutes();
  const can = useCan()("fleet");
  const [route, setRoute] = useState<Route | "new" | { back: Route } | null>(null);
  const names = new Set(q.data?.map((r) => r.name.toLowerCase()));
  const [sched, setSched] = useState<{ route: Route; s: Schedule | null } | null>(null);
  return (
    <div>
      <PageTitle title="Tuyến, lịch chạy" sub="Lịch chạy tự tạo chuyến cho từng ngày, bán vé trước tới 60 ngày."
        actions={can && <button type="button" className="btn-primary" onClick={() => setRoute("new")}><Icon name="plus" />Thêm tuyến</button>} />
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : q.data.length === 0 ? <Empty icon="route">Chưa có tuyến nào. Bấm Thêm tuyến để bắt đầu.</Empty> : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
          {q.data.map((r) => (
            <section key={r.id} className={`card p-4 ${r.active ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-900">{r.name}{!r.active && <span className="badge ml-2 bg-slate-100 text-slate-600">Tạm ngừng</span>}</h2>
                  <p className="text-sm text-slate-500">{minutesText(r.durationMinutes)} · {r.stops.length} điểm dừng</p>
                </div>
                {can && (
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    {!names.has(backName(r.name).toLowerCase()) && <button type="button" className="btn-ghost" onClick={() => setRoute({ back: r })}><Icon name="plus" className="size-4" />Tạo chiều về</button>}
                    <button type="button" className="btn-ghost" onClick={() => setRoute(r)}>Sửa tuyến</button>
                  </div>
                )}
              </div>
              <ol className="mt-3 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                {r.stops.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-1">
                    {i > 0 && <Icon name="right" className="size-3 text-slate-300" />}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">{s.name}{i > 0 && <span className="text-slate-400"> +{minutesText(s.offsetMinutes)}</span>}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700">Lịch chạy</h3>
                {can && <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setSched({ route: r, s: null })}>+ Thêm giờ chạy</button>}
              </div>
              {r.schedules.length === 0 ? <p className="mt-1 text-sm text-slate-500">Chưa có giờ chạy.</p> : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {r.schedules.map((s) => (
                    <li key={s.id}>
                      <button type="button" disabled={!can} onClick={() => setSched({ route: r, s })} className={`flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-sm hover:bg-slate-50 ${s.active ? "" : "opacity-50"}`}>
                        <b className="w-12 tabular-nums">{s.departTime}</b>
                        <span className="text-slate-600">{weekdaysText(s.weekdays)}</span>
                        <span className="text-slate-600">{s.layoutName}</span>
                        <span className="tabular-nums">{money(s.price)}</span>
                        <CrewText s={s} />
                        {!s.active && <span className="badge bg-slate-100 text-slate-600">Tạm ngừng</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      {route && <RouteModal route={route === "new" || "back" in route ? null : route} from={route !== "new" && "back" in route ? backRoute(route.back) : undefined} onClose={() => setRoute(null)} />}
      {sched && <ScheduleModal route={sched.route} s={sched.s} onClose={() => setSched(null)} />}
    </div>
  );
}

type StopRow = { id?: number; name: string; offset: number | "" };
type RouteDraft = { name: string; durationMinutes: number; stops: StopRow[] };

/** "Phú Yên – Sài Gòn" thành "Sài Gòn – Phú Yên". */
const backName = (name: string) => name.split(/\s+[–-]\s+/).reverse().join(" – ");

/** Tuyến chiều về: điểm dừng đảo thứ tự, phút tính lại từ bến xuất phát mới (giả định chạy cùng thời gian; sửa lại được trước khi lưu). */
const backRoute = (r: Route): RouteDraft => ({
  name: backName(r.name), durationMinutes: r.durationMinutes,
  stops: [...r.stops].reverse().map((s) => ({ name: s.name, offset: Math.max(0, r.durationMinutes - s.offsetMinutes) })),
});

/** Sửa tuyến (`route`), thêm tuyến mới, hoặc thêm tuyến điền sẵn từ `from` (tạo chiều về). */
function RouteModal({ route, from, onClose }: { route: Route | null; from?: RouteDraft; onClose: () => void }) {
  const init = route ?? from;
  const [name, setName] = useState(init?.name ?? "");
  // giữ chuỗi để gõ được số lẻ (10,5); dấu phẩy hay chấm đều được
  const [hours, setHours] = useState(init ? String(Math.round((init.durationMinutes / 60) * 10) / 10).replace(".", ",") : "");
  const [active, setActive] = useState(route?.active ?? true);
  const [stops, setStops] = useState<StopRow[]>(route?.stops.map((s) => ({ id: s.id, name: s.name, offset: s.offsetMinutes })) ?? from?.stops ?? [{ name: "", offset: 0 }, { name: "", offset: "" }]);
  const duration = Math.round((Number(hours.replace(",", ".")) || 0) * 60);
  const body = () => ({ name, durationMinutes: duration, active, stops: stops.map((s, i) => ({ id: s.id, name: s.name, offsetMinutes: i === stops.length - 1 && s.offset === "" ? duration : Number(s.offset) || 0 })) });
  const save = useSave(() => (route ? api.put(`/admin/routes/${route.id}`, body()) : api.post("/admin/routes", body())), ["routes"]);
  const set = (i: number, p: Partial<StopRow>) => setStops((l) => l.map((s, j) => (j === i ? { ...s, ...p } : s)));
  return (
    <Modal title={route ? `Sửa tuyến ${route.name}` : from ? "Tạo tuyến chiều về" : "Thêm tuyến"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        {from && <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800">Điểm dừng đã đảo chiều, giờ tới từng điểm tính theo chiều đi. Xem lại rồi lưu; sau đó thêm giờ chạy cho chiều về.</p>}
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <Field label="Tên tuyến"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Phú Yên – Sài Gòn" required /></Field>
          <Field label="Thời gian chạy (giờ)"><input className="input" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value.replace(/[^\d.,]/g, ""))} required /></Field>
        </div>
        <div>
          <div className="label">Điểm dừng (đón, trả khách) theo thứ tự</div>
          <p className="mb-2 text-xs text-slate-500">Số phút tính từ giờ xuất bến, để báo khách giờ xe tới điểm đón.</p>
          <ul className="space-y-2">
            {stops.map((s, i) => (
              <li key={i} className="flex gap-2">
                <input className="input" value={s.name} onChange={(e) => set(i, { name: e.target.value })} placeholder={i === 0 ? "Bến xuất phát" : i === stops.length - 1 ? "Bến cuối" : "Điểm dừng"} aria-label={`Điểm dừng ${i + 1}`} required />
                <input className="input w-24 text-right" inputMode="numeric" disabled={i === 0} value={i === 0 ? 0 : s.offset} onChange={(e) => set(i, { offset: e.target.value === "" ? "" : Number(e.target.value.replace(/\D/g, "")) })} aria-label={`Phút của điểm ${i + 1}`} placeholder="phút" />
                <button type="button" className="btn-ghost px-2" disabled={stops.length <= 2 || i === 0} onClick={() => setStops((l) => l.filter((_, j) => j !== i))} aria-label="Bỏ điểm này"><Icon name="x" className="size-4" /></button>
              </li>
            ))}
          </ul>
          <button type="button" className="mt-2 text-sm font-medium text-brand-700 hover:underline" onClick={() => setStops((l) => [...l.slice(0, -1), { name: "", offset: "" }, l[l.length - 1]])}>+ Thêm điểm dừng giữa đường</button>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={active} onChange={(e) => setActive(e.target.checked)} />Tuyến đang chạy</label>
        {save.error && <ErrorBox error={save.error} />}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleModal({ route, s, onClose }: { route: Route; s: Schedule | null; onClose: () => void }) {
  const layouts = useLayouts();
  const vehicles = useVehicles();
  const crew = useCrew();
  const [departTime, setTime] = useState(s?.departTime ?? "07:00");
  const [weekdays, setWeekdays] = useState<number[]>(s?.weekdays ?? [1, 2, 3, 4, 5, 6, 7]);
  const [layoutId, setLayoutId] = useState<number | "">(s?.layoutId ?? "");
  const [price, setPrice] = useState<number | "">(s?.price ?? "");
  const [vehicleId, setVehicleId] = useState<number | "">(s?.vehicleId ?? "");
  const [driverId, setDriverId] = useState<number | "">(s?.driverId ?? "");
  const [active, setActive] = useState(s?.active ?? true);
  const body = { departTime, weekdays, layoutId, price: price || 0, vehicleId: vehicleId || null, driverId: driverId || null, active };
  const save = useSave(() => (s ? api.patch(`/admin/schedules/${s.id}`, body) : api.post("/admin/schedules", { ...body, routeId: route.id })), ["routes"]);
  if (layouts.isPending || vehicles.isPending || crew.isPending) return <Modal title="Lịch chạy" onClose={onClose}><Spinner full /></Modal>;
  const pickVehicle = (id: number | "") => {
    setVehicleId(id);
    const v = vehicles.data?.find((x) => x.id === id);
    if (v) setLayoutId(v.layoutId);
  };
  return (
    <Modal title={`${s ? "Sửa" : "Thêm"} giờ chạy · ${route.name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Giờ xuất bến"><input type="time" className="input" value={departTime} onChange={(e) => setTime(e.target.value)} required /></Field>
          <Field label="Giá vé"><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá vé" required /></Field>
        </div>
        <div>
          <div className="label">Ngày chạy</div>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((w) => {
              const on = weekdays.includes(w.v);
              return <button key={w.v} type="button" aria-pressed={on} onClick={() => setWeekdays(on ? weekdays.filter((x) => x !== w.v) : [...weekdays, w.v])}
                className={`min-h-10 min-w-11 rounded-lg border text-sm font-medium ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-600"}`}>{w.short}</button>;
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Xe mặc định" hint="Đổi xe từng chuyến ở Điều xe">
            <select className="input" value={vehicleId} onChange={(e) => pickVehicle(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Không cố định (xe luân phiên)</option>
              {vehicles.data?.filter((v) => v.status !== "RETIRED").map((v) => <option key={v.id} value={v.id}>{v.plate} · {v.seatCount} chỗ</option>)}
            </select>
          </Field>
          <Field label="Sơ đồ ghế bán vé">
            <select className="input" value={layoutId} required onChange={(e) => setLayoutId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chọn sơ đồ…</option>
              {layouts.data?.layouts.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.seatCount} chỗ)</option>)}
            </select>
          </Field>
          <Field label="Tài xế mặc định">
            <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Không cố định (theo xe)</option>
              {crew.data?.filter((c) => c.roles.includes("DRIVER")).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={active} onChange={(e) => setActive(e.target.checked)} />Đang chạy (bỏ chọn để tạm ngừng giờ này)</label>
        {s && <p className="text-xs text-slate-500">Lưu thì chuyến sắp tới chưa bán vé đổi theo lịch mới (xe, tổ lái điều xe đã xếp vẫn giữ). Chuyến đã có vé giữ nguyên, sửa tay ở Điều xe.</p>}
        {save.error && <ErrorBox error={save.error} />}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={save.isPending || !weekdays.length}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </Modal>
  );
}
