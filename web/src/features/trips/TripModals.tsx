import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { daysUntil, fmtDate, money, today, WEEKDAYS } from "../../lib/format";
import { MoneyInput } from "../../components/MoneyInput";
import { ErrorBox, Field, Modal, Spinner } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { useCrew, useLayouts, useVehicles } from "../fleet/hooks";
import { VEHICLE_STATUS } from "../fleet/types";
import { useRoutes } from "../routes/hooks";
import { useTicketAction } from "./hooks";
import type { Trip } from "./types";

type Busy = { vehicles: Record<number, string>; crew: Record<number, string> };

/** Xe, người đã có chuyến khác chồng giờ (tính cả quay đầu) với khoảng chạy này: khóa, không cho chọn. */
function useBusy(routeId: number | "", date: string, departTime: string, exclude?: number) {
  return useQuery({
    queryKey: ["busy", routeId, date, departTime, exclude],
    queryFn: () => api.get<Busy>(`/admin/busy?routeId=${routeId}&date=${date}&departTime=${departTime}${exclude ? `&exclude=${exclude}` : ""}`),
    enabled: !!routeId && !!date && /^\d\d:\d\d$/.test(departTime),
  });
}

/** Xếp xe, tài xế, phụ xe (nhiều người); đổi giờ, giá, ghi chú; hủy chuyến. */
export function AssignModal({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const vehicles = useVehicles();
  const crew = useCrew();
  const [vehicleId, setVehicleId] = useState<number | "">(trip.vehicle?.id ?? "");
  const ids = (role: "DRIVER" | "ASSISTANT") => trip.crew.filter((c) => c.role === role).map((c) => c.userId);
  const [driverIds, setDriverIds] = useState<(number | "")[]>(() => (ids("DRIVER").length ? ids("DRIVER") : [""]));
  const [helperIds, setHelperIds] = useState<(number | "")[]>(() => ids("ASSISTANT"));
  const [departTime, setDepartTime] = useState(trip.departTime);
  const busy = useBusy(trip.route.id, trip.date, departTime, trip.id).data;
  // đã xếp sẵn trên chuyến thì vẫn giữ được (giờ không đổi); xếp mới thì không được trùng
  const keep = departTime === trip.departTime;
  const had = new Set(trip.crew.map((c) => c.userId));
  const personBusy = (id: number) => (keep && had.has(id) ? undefined : busy?.crew[id]);
  const vehicleBusy = (id: number) => (keep && id === trip.vehicle?.id ? undefined : busy?.vehicles[id]);
  const [price, setPrice] = useState<number | "">(trip.price);
  const [note, setNote] = useState(trip.note ?? "");
  const save = useTicketAction(() => api.patch(`/admin/trips/${trip.id}`, {
    vehicleId: vehicleId || null,
    crew: [
      ...driverIds.filter((x) => x !== "").map((userId) => ({ userId, role: "DRIVER" })),
      ...helperIds.filter((x) => x !== "").map((userId) => ({ userId, role: "ASSISTANT" })),
    ],
    price: price === "" ? undefined : price, note: note || null,
    ...(departTime !== trip.departTime ? { departTime } : {}),
  }), "Đã lưu chuyến");
  const cancel = useTicketAction(() => api.post(`/admin/trips/${trip.id}/status`, { status: "CANCELLED" }), "Đã hủy chuyến");
  // tài xế, phụ xe chung một vai trò; ai chưa có GPLX vẫn chọn lái được nhưng có cảnh báo
  const drivers = crew.data ?? [];
  const chosen = new Set([...driverIds, ...helperIds].filter((x) => x !== ""));
  const v = vehicles.data?.find((x) => x.id === vehicleId);
  const vBusy = typeof vehicleId === "number" ? vehicleBusy(vehicleId) : undefined;
  // mọi chỗ trùng giờ của xe, người đang chọn: mới chọn thì chặn lưu, đã xếp từ trước thì nhắc nên đổi
  const clashes: Clash[] = [];
  if (typeof vehicleId === "number" && busy?.vehicles[vehicleId]) {
    clashes.push({ text: `Xe ${v?.plate ?? ""} ${busy.vehicles[vehicleId]}`, block: !!vBusy });
  }
  for (const id of chosen) {
    if (typeof id !== "number" || !busy?.crew[id]) continue;
    clashes.push({ text: `${drivers.find((d) => d.id === id)?.name ?? "Nhân viên"} ${busy.crew[id]}`, block: !!personBusy(id) });
  }
  const blocked = clashes.some((c) => c.block);
  const licenseWarn = (id: number | "") => {
    const d = drivers.find((x) => x.id === id);
    if (d && !d.licenseNo && !d.licenseExpiry) return "Người này chưa có GPLX";
    return d?.licenseExpiry && d.licenseExpiry < trip.date ? `GPLX hết hạn ${d.licenseExpiry.split("-").reverse().join("/")}` : undefined;
  };
  return (
    <Modal title={`${trip.departTime} · ${trip.route.name}`} onClose={onClose}>
      {vehicles.isPending || crew.isPending ? <Spinner full /> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!blocked) save.mutate(undefined, { onSuccess: onClose }); }}>
          <ClashBox clashes={clashes} />
          <Field label="Xe" error={vBusy && `Xe này ${vBusy}`} hint={v ? `${v.layoutName}${v.layoutId !== trip.layout.id ? " · khác sơ đồ đang bán, ghế đã bán phải có trên xe này" : ""}${v.warnings.filter((w) => w.days < 0).map((w) => ` · ${w.doc} hết hạn`).join("")}` : undefined}>
            <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chưa xếp xe</option>
              {vehicles.data?.filter((x) => x.status !== "RETIRED").map((x) => (
                <option key={x.id} value={x.id} disabled={!!vehicleBusy(x.id) && x.id !== vehicleId}>{x.plate} · {x.seatCount} chỗ{x.status !== "ACTIVE" ? ` (${VEHICLE_STATUS[x.status]})` : ""}{vehicleBusy(x.id) ? ` · ${vehicleBusy(x.id)}` : ""}</option>
              ))}
            </select>
          </Field>
          <CrewList label="Tài xế lái" add="Thêm tài xế" hint="Tuyến dài, chạy đêm thì thêm tài xế thứ hai, thứ ba" min={1}
            value={driverIds} onChange={setDriverIds} people={drivers} chosen={chosen} busyOf={personBusy} warnOf={licenseWarn} />
          <CrewList label="Phụ xe" add="Thêm phụ xe" value={helperIds} onChange={setHelperIds} people={drivers} chosen={chosen} busyOf={personBusy} />
          <div className="grid gap-3 sm:grid-cols-2">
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
              <button className="btn-primary" disabled={save.isPending || blocked} title={blocked ? "Đổi xe, người đang trùng giờ trước khi lưu" : undefined}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

type Clash = { text: string; block: boolean };

/** Khung báo trùng giờ ở đầu form: hiện ngay khi chọn xe, người hay đổi giờ xuất bến. */
function ClashBox({ clashes }: { clashes: Clash[] }) {
  if (!clashes.length) return null;
  const block = clashes.some((c) => c.block);
  return (
    <div role="alert" className={`animate-fade-up rounded-xl px-3 py-2.5 text-sm ${block ? "bg-red-50 text-red-700" : "bg-accent-100 text-accent-800"}`}>
      <div className="flex items-center gap-2 font-semibold"><Icon name="alert" className="size-4" />{block ? "Trùng giờ, chưa lưu được" : "Đang xếp trùng giờ từ trước"}</div>
      <ul className="mt-1 space-y-0.5 pl-6">
        {clashes.map((c) => <li key={c.text} className="list-disc">{c.text}{c.block ? "" : " (đã xếp sẵn, nên đổi)"}</li>)}
      </ul>
      {block && <p className="mt-1 pl-6 text-xs">Chọn xe, người khác hoặc đổi giờ xuất bến.</p>}
    </div>
  );
}

/**
 * Danh sách người cùng một vai (tài xế lái hoặc phụ xe): mỗi dòng một ô chọn, thêm bớt được.
 * Người đã chọn ở dòng khác không hiện lại; người trùng chuyến khác bị khóa, ghi rõ trùng chuyến nào.
 */
function CrewList({ label, add, hint, min = 0, value, onChange, people, chosen, busyOf, warnOf }: {
  label: string; add: string; hint?: string; min?: number; value: (number | "")[]; onChange: (v: (number | "")[]) => void;
  people: { id: number; name: string; licenseNo: string | null; licenseExpiry: string | null }[]; chosen: Set<number>;
  busyOf: (id: number) => string | undefined; warnOf?: (id: number | "") => string | undefined;
}) {
  const set = (i: number, x: number | "") => onChange(value.map((y, j) => (j === i ? x : y)));
  const free = people.filter((p) => !chosen.has(p.id) && !busyOf(p.id)).length;
  return (
    <div>
      <div className="label">{label}</div>
      {hint && <p className="mb-1.5 text-xs text-slate-500">{hint}</p>}
      <ul className="space-y-2">
        {value.map((x, i) => {
          const warn = (typeof x === "number" && busyOf(x) ? `Người này ${busyOf(x)}` : undefined) ?? warnOf?.(x);
          return (
            <li key={i}>
              <div className="flex gap-2">
                <select className="input" value={x} aria-label={`${label} ${i + 1}`} onChange={(e) => set(i, e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Chọn người…</option>
                  {people.filter((p) => p.id === x || !chosen.has(p.id)).map((p) => {
                    const b = busyOf(p.id);
                    return <option key={p.id} value={p.id} disabled={!!b && p.id !== x}>{p.name}{warnOf && !p.licenseNo && !p.licenseExpiry ? " (chưa có GPLX)" : ""}{b ? ` · ${b}` : ""}</option>;
                  })}
                </select>
                <button type="button" className="btn-ghost px-2" disabled={value.length <= min} onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Bỏ ${label.toLowerCase()} ${i + 1}`}><Icon name="x" className="size-4" /></button>
              </div>
              {warn && <p className="mt-1 text-xs font-medium text-red-600">{warn}</p>}
            </li>
          );
        })}
      </ul>
      <button type="button" className="mt-2 text-sm font-medium text-brand-700 hover:underline disabled:text-slate-400 disabled:no-underline" disabled={!free}
        onClick={() => onChange([...value, ""])}>+ {add}{!free ? " (không còn ai rảnh)" : ""}</button>
    </div>
  );
}

type DayPlan = { date: string; ok: boolean; reason?: string; back?: { date: string; departTime: string } };

/** Cộng phút vào giờ "07:30", trả về giờ trong ngày và số ngày vượt qua. */
const plusMinutes = (time: string, min: number) => {
  const t = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + min;
  return { time: `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`, days: Math.floor(t / 1440) };
};
const dayWord = (n: number) => (n === 0 ? "cùng ngày" : n === 1 ? "hôm sau" : `${n} ngày sau`);

/** Thứ trong tuần của ngày "2026-12-10": 1 = thứ hai … 7 = chủ nhật. */
const weekdayOf = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * Thêm chuyến tăng cường ngoài lịch cố định, cho một hoặc nhiều ngày: chọn khoảng ngày, tick ngày muốn chạy
 * (hoặc chọn nhanh theo thứ). Ngày đã qua, đã có chuyến cùng giờ, xe hay người trùng chuyến khác thì khóa, ghi lý do.
 */
export function ExtraTripModal({ date, onClose }: { date: string; onClose: () => void }) {
  const routes = useRoutes();
  const layouts = useLayouts();
  const vehicles = useVehicles();
  const crew = useCrew();
  const [routeId, setRouteId] = useState<number | "">("");
  const start = daysUntil(date) < 0 ? today() : date;
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(start);
  const [time, setTime] = useState("10:00");
  const [layoutId, setLayoutId] = useState<number | "">("");
  const [vehicleId, setVehicleId] = useState<number | "">("");
  const [driverIds, setDriverIds] = useState<(number | "")[]>([""]);
  const [helperIds, setHelperIds] = useState<(number | "")[]>([]);
  const [price, setPrice] = useState<number | "">("");
  const [note, setNote] = useState("");
  // chuyến quay đầu: mỗi ngày chọn có thêm chuyến chiều về, cùng xe, tổ lái
  const [backOn, setBackOn] = useState(false);
  const [backRouteId, setBackRouteId] = useState<number | "">("");
  const [backTime, setBackTime] = useState("");
  const [backPrice, setBackPrice] = useState<number | "">("");
  // ngày bỏ tick; mặc định mọi ngày tạo được đều được chọn
  const [off, setOff] = useState<Set<string>>(new Set());
  const route = routes.data?.find((r) => r.id === routeId);
  const people = [...driverIds, ...helperIds].filter((x): x is number => x !== "");
  const validTime = /^\d\d:\d\d$/.test(time);
  const backRoute = routes.data?.find((r) => r.id === backRouteId);
  const back = backOn && backRouteId && /^\d\d:\d\d$/.test(backTime) ? { routeId: backRouteId, departTime: backTime } : null;
  const plan = useQuery({
    queryKey: ["busy", "plan", routeId, time, from, to, vehicleId, people.join(), back?.routeId, back?.departTime, [...off].sort().join()],
    queryFn: () => api.post<DayPlan[]>("/admin/trips/plan", { routeId, departTime: time, from, to, vehicleId: vehicleId || null, crew: people, back, skip: [...off] }),
    enabled: !!routeId && validTime && !!from && !!to && to >= from && (!backOn || !!back),
    placeholderData: (prev) => prev,
  });
  const days = plan.data ?? [];
  const picked = days.filter((d) => d.ok && !off.has(d.date));
  const blocked = days.filter((d) => !d.ok);
  const toggle = (d: string) => setOff((o) => { const n = new Set(o); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const toggleWeekday = (w: number) => {
    const ds = days.filter((d) => d.ok && weekdayOf(d.date) === w).map((d) => d.date);
    const allOn = ds.every((d) => !off.has(d));
    setOff((o) => { const n = new Set(o); for (const d of ds) { if (allOn) n.add(d); else n.delete(d); } return n; });
  };
  const m = useTicketAction(() => api.post("/admin/trips/bulk", {
    routeId, departTime: time, dates: picked.map((d) => d.date), layoutId, price: price || 0, vehicleId: vehicleId || null, note: note || null,
    crew: [...driverIds.filter((x) => x !== "").map((userId) => ({ userId, role: "DRIVER" })), ...helperIds.filter((x) => x !== "").map((userId) => ({ userId, role: "ASSISTANT" }))],
    back: back ? { ...back, price: backPrice || 0 } : null,
  }), `Đã thêm ${picked.length * (back ? 2 : 1)} chuyến`);
  const tripCount = picked.length * (back ? 2 : 1);
  // giờ tới bến cuối chiều đi, để gợi ý giờ quay đầu và nói rõ chuyến về chạy hôm nào
  const arrive = route && validTime ? plusMinutes(time, route.durationMinutes) : null;
  /** Tuyến chiều về: đi ngược bến đầu, bến cuối của tuyến đang chọn. */
  const reverseOf = (id: number | "") => {
    const r = routes.data?.find((x) => x.id === id);
    if (!r) return undefined;
    const [a, z] = [r.stops[0]?.name, r.stops[r.stops.length - 1]?.name];
    return routes.data?.find((x) => x.id !== r.id && x.active && x.stops[0]?.name === z && x.stops[x.stops.length - 1]?.name === a);
  };
  const setBackRoute = (id: number | "") => {
    setBackRouteId(id);
    // cùng một xe chạy hai chiều: mặc định cùng giá chiều đi, sửa lại được
    setBackPrice((p) => p || price);
  };
  const turnOn = (on: boolean) => {
    setBackOn(on);
    if (!on) return;
    if (!backRouteId) setBackRoute(reverseOf(routeId)?.id ?? "");
    // gợi ý: 1 tiếng sau khi tới bến, tròn giờ
    if (!backTime && arrive) setBackTime(`${plusMinutes(time, (route?.durationMinutes ?? 0) + 60).time.slice(0, 2)}:00`);
  };
  const pickVehicle = (id: number | "") => {
    setVehicleId(id);
    const v = vehicles.data?.find((x) => x.id === id);
    if (v) setLayoutId(v.layoutId);
  };
  const pickRoute = (id: number | "") => {
    setRouteId(id);
    const s = routes.data?.find((r) => r.id === id)?.schedules[0];
    if (s) { setPrice(s.price); setLayoutId((l) => l || s.layoutId); }
    if (backOn) setBackRoute(reverseOf(id)?.id ?? "");
  };
  const setRange = (f: string, t: string) => { setFrom(f); setTo(t < f ? f : t); };
  if (routes.isPending || layouts.isPending || vehicles.isPending || crew.isPending) return <Modal title="Chuyến tăng cường" wide onClose={onClose}><Spinner full /></Modal>;
  const drivers = crew.data ?? [];
  const chosen = new Set(people);
  // lịch: đệm đầu tuần cho ngày đầu rơi đúng cột thứ
  const pad = days.length ? weekdayOf(days[0].date) - 1 : 0;
  return (
    <Modal title="Chuyến tăng cường" wide onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (picked.length) m.mutate(undefined, { onSuccess: onClose }); }}>
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <Field label="Tuyến">
            <select className="input" value={routeId} required onChange={(e) => pickRoute(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Chọn tuyến…</option>
              {routes.data?.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Giờ xuất bến" hint={route ? `Tới nơi sau ${Math.round(route.durationMinutes / 60 * 10) / 10} giờ` : undefined}><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} required /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Từ ngày"><input type="date" className="input" value={from} min={today()} onChange={(e) => e.target.value && setRange(e.target.value, to)} required /></Field>
          <Field label="Đến ngày"><input type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setRange(from, e.target.value)} required /></Field>
        </div>

        {routeId !== "" && (
          <div className={`rounded-2xl border p-3 transition-colors ${backOn ? "border-brand-200 bg-brand-50/50" : "border-slate-200"}`}>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 accent-brand-600" checked={backOn} onChange={(e) => turnOn(e.target.checked)} />
              <span>
                <b className="text-slate-900">Có chuyến quay đầu</b>
                <span className="block text-slate-500">Mỗi ngày đã chọn có thêm chuyến chiều về, cùng xe và tổ lái{arrive ? `. Xe tới ${route?.stops[route.stops.length - 1]?.name} lúc ${arrive.time} ${dayWord(arrive.days)}` : ""}.</span>
              </span>
            </label>
            {backOn && (
              <div className="mt-3 grid animate-fade-up gap-3 sm:grid-cols-[1fr_8rem_9rem]">
                <Field label="Tuyến chiều về">
                  <select className="input" value={backRouteId} required onChange={(e) => setBackRoute(e.target.value ? Number(e.target.value) : "")}>
                    <option value="">Chọn tuyến…</option>
                    {routes.data?.filter((r) => r.active && r.id !== routeId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </Field>
                <Field label="Giờ quay đầu"><input type="time" className="input" value={backTime} onChange={(e) => setBackTime(e.target.value)} required /></Field>
                <Field label="Giá vé chiều về"><MoneyInput thousands value={backPrice} onChange={setBackPrice} aria-label="Giá vé chiều về" required /></Field>
                {!reverseOf(routeId) && <p className="text-xs text-accent-800 sm:col-span-3">Chưa có tuyến chiều về của {route?.name}. Tạo ở trang Tuyến (nút "Tạo chiều về").</p>}
                {backRoute && days.find((d) => d.back) && (() => {
                  const d = days.find((x) => x.back)!;
                  const gap = Math.round((new Date(`${d.back!.date}T00:00:00Z`).getTime() - new Date(`${d.date}T00:00:00Z`).getTime()) / 86_400_000);
                  const home = plusMinutes(d.back!.departTime, backRoute.durationMinutes);
                  return <p className="text-xs text-slate-600 sm:col-span-3">Chiều về {backRoute.name} xuất bến {d.back!.departTime} {dayWord(gap)}, tới {backRoute.stops[backRoute.stops.length - 1]?.name} lúc {home.time} {dayWord(gap + home.days)}. Xe tới bến chưa đủ 30 phút thì quay đầu sang ngày kế tiếp.</p>;
                })()}
              </div>
            )}
          </div>
        )}

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="label mb-0">Ngày chạy {days.length > 0 && <span className="font-normal text-slate-500">· đã chọn {picked.length}/{days.length} ngày{back ? ", mỗi ngày đi và về" : ""}</span>}</div>
            {days.length > 1 && (
              <div className="flex gap-3 text-sm font-medium">
                <button type="button" className="text-brand-700 hover:underline" onClick={() => setOff(new Set())}>Chọn hết</button>
                <button type="button" className="text-slate-600 hover:underline" onClick={() => setOff(new Set(days.map((d) => d.date)))}>Bỏ hết</button>
              </div>
            )}
          </div>
          {!routeId ? <p className="rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-500">Chọn tuyến để xem các ngày tạo được chuyến.</p> : plan.isPending ? <Spinner /> : plan.error ? <ErrorBox error={plan.error} /> : (
            <div className={`rounded-2xl border border-slate-200 p-2 transition-opacity ${plan.isFetching ? "opacity-60" : ""}`}>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((w) => (
                  <button key={w.v} type="button" title={`Chọn / bỏ mọi ${w.short}`} onClick={() => toggleWeekday(w.v)}
                    className="pressable rounded-lg py-1 text-center text-xs font-semibold text-slate-500 hover:bg-slate-100">{w.short}</button>
                ))}
                {Array.from({ length: pad }, (_, i) => <span key={`p${i}`} />)}
                {days.map((d) => {
                  const on = d.ok && !off.has(d.date);
                  return (
                    <button key={d.date} type="button" disabled={!d.ok} onClick={() => toggle(d.date)} title={d.reason} aria-pressed={on}
                      aria-label={`${fmtDate(d.date)}${d.reason ? `: ${d.reason}` : ""}`}
                      className={`pressable relative flex aspect-square flex-col sm:aspect-auto sm:h-14 items-center justify-center rounded-xl text-sm font-semibold tabular-nums transition ${
                        on ? "bg-brand-500 text-white shadow-glow" : d.ok ? "border border-slate-200 bg-white text-slate-700 hover:border-brand-300" : "bg-slate-100 text-slate-400 line-through"}`}>
                      {Number(d.date.slice(8, 10))}
                      <span className={`text-[10px] font-normal ${on ? "text-white/80" : "text-slate-400"}`}>/{d.date.slice(5, 7)}</span>
                      {!d.ok && d.reason !== "Đã qua" && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-accent-400" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {blocked.some((d) => d.reason !== "Đã qua") && (
            <div role="alert" className="mt-2 rounded-xl bg-accent-100 px-3 py-2 text-sm text-accent-800">
              <div className="font-semibold">Không tạo được những ngày này</div>
              <ul className="mt-0.5 max-h-28 space-y-0.5 overflow-y-auto">
                {blocked.filter((d) => d.reason !== "Đã qua").map((d) => <li key={d.date}><b className="tabular-nums">{fmtDate(d.date).slice(0, 5)}</b>: {d.reason}</li>)}
              </ul>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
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
        </div>
        <CrewList label="Tài xế lái (chọn sau cũng được)" add="Thêm tài xế" value={driverIds} onChange={setDriverIds} people={drivers} chosen={chosen} busyOf={() => undefined} />
        <CrewList label="Phụ xe" add="Thêm phụ xe" value={helperIds} onChange={setHelperIds} people={drivers} chosen={chosen} busyOf={() => undefined} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Giá vé" hint={price ? money(price) : undefined}><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá vé" required /></Field>
          <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: tăng cường dịp Tết" /></Field>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={m.isPending || !picked.length || plan.isFetching}>
            {m.isPending ? "Đang thêm…" : tripCount > 1 ? `Thêm ${tripCount} chuyến` : "Thêm chuyến"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
