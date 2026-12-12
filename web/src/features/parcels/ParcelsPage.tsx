import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { fmtDay, fmtPhone, money, today } from "../../lib/format";
import { Icon } from "../../components/Icon";
import { DateNav, Empty, ErrorBox, Field, Modal, PageTitle, Spinner, Stat } from "../../components/ui";
import { useBoard } from "../trips/hooks";
import { STATUS_LABEL } from "../trips/types";
import { useParcelAction, useParcels, useParcelSearch } from "./hooks";
import { ParcelForm, type ParcelBody } from "./ParcelForm";
import { PARCEL_LABEL, PARCEL_TONE, type Parcel } from "./types";

/** /parcels: hàng gửi theo xe trong ngày. Nhận hàng ở bến, thu cước, giao cho người nhận tới lấy, chuyển chuyến, hủy. */
export function ParcelsPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? today();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const day = useParcels(date);
  const found = useParcelSearch(q.trim());
  const searching = q.trim().length >= 3;
  const list = day.data ?? [];
  const live = list.filter((p) => p.status !== "CANCELLED");
  const fees = live.reduce((s, p) => s + (p.paid ? p.fee : 0), 0);
  const owed = live.reduce((s, p) => s + p.toCollect, 0);
  return (
    <div>
      <PageTitle title="Hàng gửi" sub={fmtDay(date)} actions={<button type="button" className="btn-primary" onClick={() => setAdding(true)}><Icon name="plus" />Nhận hàng</button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <DateNav value={date} onChange={(d) => setParams({ date: d }, { replace: true })} />
        <div className="input-group w-full sm:ml-auto sm:w-72">
          <Icon name="search" className="ml-3 size-4 shrink-0 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mã đơn, SĐT người gửi / nhận" aria-label="Tìm đơn hàng" />
          {q && <button type="button" className="px-3 text-slate-400" onClick={() => setQ("")} aria-label="Xóa tìm"><Icon name="x" className="size-4" /></button>}
        </div>
      </div>
      {searching ? (
        found.isPending ? <Spinner full /> : !found.data ? <ErrorBox error={found.error} /> : found.data.length === 0 ? <Empty icon="search">Không thấy đơn hàng nào khớp "{q}".</Empty> : (
          <ul className="space-y-2">{found.data.map((p) => <ParcelRow key={p.id} p={p} showTrip />)}</ul>
        )
      ) : day.isPending ? <Spinner full /> : !day.data ? <ErrorBox error={day.error} /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Đơn hàng" value={live.length} hint={`${live.reduce((s, p) => s + p.pieces, 0)} kiện`} />
            <Stat label="Chờ lên xe" value={live.filter((p) => p.status === "WAITING").length} hint={`${live.filter((p) => p.status === "LOADED").length} đang trên xe`} />
            <Stat label="Đã giao" value={live.filter((p) => p.status === "DELIVERED").length} tone="ok" />
            <Stat label="Cước đã thu" value={money(fees)} hint={owed ? `còn ${money(owed)} người nhận trả` : "không còn nợ cước"} />
          </div>
          {list.length === 0 ? <Empty icon="box">Ngày này chưa có hàng gửi. Bấm Nhận hàng để ghi đơn đầu tiên.</Empty> : <ParcelGroups list={list} />}
        </>
      )}
      {adding && <NewParcelModal date={date} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Đơn hàng gom theo chuyến, giữ thứ tự giờ chạy. Dùng chung cho trang đầy đủ và app văn phòng /m. */
export function ParcelGroups({ list }: { list: Parcel[] }) {
  const groups = [...new Map(list.map((p) => [p.trip.id, p.trip])).values()].map((t) => ({ trip: t, items: list.filter((p) => p.trip.id === t.id) }));
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.trip.id}>
          <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-700">
            <span className="tabular-nums text-slate-900">{g.trip.departTime}</span>{g.trip.route}
            <span className="font-normal text-slate-500">· {g.trip.plate ?? "chưa xếp xe"} · {STATUS_LABEL[g.trip.status]}</span>
          </h2>
          <ul className="space-y-2">{g.items.map((p) => <ParcelRow key={p.id} p={p} />)}</ul>
        </section>
      ))}
    </div>
  );
}

export function ParcelRow({ p, showTrip }: { p: Parcel; showTrip?: boolean }) {
  const [deliver, setDeliver] = useState(false);
  const [moving, setMoving] = useState(false);
  const [paying, setPaying] = useState(false);
  const cancel = useParcelAction(() => api.post(`/admin/parcels/${p.id}/cancel`), p.paid ? `Đã hủy đơn, hoàn ${money(p.fee)}` : "Đã hủy đơn");
  const off = p.status === "CANCELLED";
  return (
    <li className={`card p-3 sm:p-4 ${off ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-slate-900">{p.code}</span>
            <span className="font-medium text-slate-900">{p.description}</span>
            {p.pieces > 1 && <span className="text-sm text-slate-500">× {p.pieces} kiện</span>}
            <span className={`badge ${PARCEL_TONE[p.status]}`}>{PARCEL_LABEL[p.status]}</span>
          </div>
          {showTrip && <div className="mt-0.5 text-sm text-slate-500">Chuyến {p.trip.label}</div>}
          <div className="mt-1 grid gap-x-4 gap-y-0.5 text-sm text-slate-600 sm:grid-cols-2">
            <span>Gửi: {p.sender.name} · <a className="whitespace-nowrap tabular-nums text-brand-700" href={`tel:${p.sender.phone}`}>{fmtPhone(p.sender.phone)}</a>{p.from && <span className="text-slate-500"> · {p.from.name}</span>}</span>
            <span>Nhận: {p.receiver.name} · <a className="whitespace-nowrap tabular-nums text-brand-700" href={`tel:${p.receiver.phone}`}>{fmtPhone(p.receiver.phone)}</a>{p.to && <span className="text-slate-500"> · {p.to.name}</span>}</span>
          </div>
          <div className="mt-1 text-sm">
            {off ? <span className="text-slate-500">{p.refunded ? `Đã hoàn ${money(p.refunded)}` : "Chưa thu cước"}</span>
              : p.paid ? <span className="text-ok-700">Đã trả cước {money(p.fee)}{p.collectedBy ? ` · ${p.collectedBy} thu` : ""}</span>
              : p.fee ? <span className="font-medium text-accent-800">Người nhận trả {money(p.fee)} khi lấy hàng</span> : <span className="text-slate-500">Miễn cước</span>}
            {p.note && <span className="text-slate-500"> · {p.note}</span>}
          </div>
        </div>
        {!off && p.status !== "DELIVERED" && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {p.status === "LOADED" && <button type="button" className="btn-soft" onClick={() => setDeliver(true)}>Giao hàng</button>}
            {!p.paid && p.fee > 0 && <button type="button" className="btn-ghost" onClick={() => setPaying(true)}>Thu cước</button>}
            {p.status === "WAITING" && <button type="button" className="btn-ghost" onClick={() => setMoving(true)}>Chuyển chuyến</button>}
            {p.status === "WAITING" && <button type="button" className="btn-danger" disabled={cancel.isPending} onClick={() => window.confirm(`Hủy đơn ${p.code}?${p.paid ? ` Hoàn lại ${money(p.fee)} cho người gửi.` : ""}`) && cancel.mutate(undefined)}>Hủy</button>}
          </div>
        )}
      </div>
      {deliver && <DeliverModal p={p} onClose={() => setDeliver(false)} />}
      {paying && <PayModal p={p} onClose={() => setPaying(false)} />}
      {moving && <MoveModal p={p} onClose={() => setMoving(false)} />}
    </li>
  );
}

export function NewParcelModal({ date, onClose }: { date: string; onClose: () => void }) {
  const board = useBoard(date);
  // gửi được cho chuyến chưa xuất bến
  const trips = (board.data?.trips ?? []).filter((t) => t.status === "SCHEDULED" || t.status === "BOARDING");
  const [tripId, setTripId] = useState<number | "">("");
  const trip = trips.find((t) => t.id === tripId) ?? trips[0];
  const save = useParcelAction((b: ParcelBody) => api.post<Parcel>("/admin/parcels", { ...b, tripId: trip!.id }), (r) => `Đã nhận hàng, mã đơn ${(r as Parcel).code}`);
  return (
    <Modal title="Nhận hàng gửi" onClose={onClose}>
      {board.isPending ? <Spinner full /> : !trip ? <Empty icon="board">{fmtDay(date)} không còn chuyến nào chưa xuất bến. Đổi ngày để gửi chuyến sau.</Empty> : (
        <ParcelForm key={trip.route.id} stops={trip.route.stops} pending={save.isPending} submitLabel="Nhận hàng" onCancel={onClose}
          onSubmit={(b) => save.mutate(b, { onSuccess: onClose })}
          top={(
            <Field label={`Gửi theo chuyến ${fmtDay(date)}`}>
              <select className="input" value={trip.id} onChange={(e) => setTripId(Number(e.target.value))}>
                {trips.map((t) => <option key={t.id} value={t.id}>{t.departTime} {t.route.name}{t.vehicle ? ` · ${t.vehicle.plate}` : ""}</option>)}
              </select>
            </Field>
          )} />
      )}
    </Modal>
  );
}

function DeliverModal({ p, onClose }: { p: Parcel; onClose: () => void }) {
  const go = useParcelAction((method: "CASH" | "TRANSFER" | null) => api.post(`/admin/parcels/${p.id}/deliver`, { method }), "Đã giao hàng");
  const done = { onSuccess: onClose };
  return (
    <Modal title={`Giao đơn ${p.code}`} onClose={onClose}>
      <p className="text-sm text-slate-700">{p.description}{p.pieces > 1 ? ` × ${p.pieces} kiện` : ""} cho <b>{p.receiver.name}</b> · {fmtPhone(p.receiver.phone)}.</p>
      {p.toCollect > 0 ? (
        <>
          <p className="mt-2 rounded-xl bg-accent-50 px-3 py-2 text-sm text-accent-800">Thu {money(p.toCollect)} cước của người nhận trước khi giao.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="btn-primary" disabled={go.isPending} onClick={() => go.mutate("CASH", done)}>Thu tiền mặt, giao</button>
            <button type="button" className="btn-ghost" disabled={go.isPending} onClick={() => go.mutate("TRANSFER", done)}>Đã chuyển khoản, giao</button>
          </div>
        </>
      ) : (
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button type="button" className="btn-primary" disabled={go.isPending} onClick={() => go.mutate(null, done)}>Đã giao</button>
        </div>
      )}
    </Modal>
  );
}

function PayModal({ p, onClose }: { p: Parcel; onClose: () => void }) {
  const go = useParcelAction((method: "CASH" | "TRANSFER") => api.post(`/admin/parcels/${p.id}/pay`, { method }), "Đã thu cước");
  return (
    <Modal title={`Thu cước đơn ${p.code}`} onClose={onClose}>
      <p className="text-sm text-slate-700">Thu {money(p.fee)} (người nhận trả trước, hoặc văn phòng thu hộ). Tài xế giao không phải thu nữa.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className="btn-primary" disabled={go.isPending} onClick={() => go.mutate("CASH", { onSuccess: onClose })}>Tiền mặt</button>
        <button type="button" className="btn-ghost" disabled={go.isPending} onClick={() => go.mutate("TRANSFER", { onSuccess: onClose })}>Chuyển khoản</button>
      </div>
    </Modal>
  );
}

/** Chuyển hàng chưa lên xe sang chuyến khác cùng tuyến, cùng ngày hoặc ngày khác. */
function MoveModal({ p, onClose }: { p: Parcel; onClose: () => void }) {
  const [date, setDate] = useState(p.trip.date);
  const board = useBoard(date);
  const trips = (board.data?.trips ?? []).filter((t) => t.route.id === p.trip.routeId && t.id !== p.trip.id && (t.status === "SCHEDULED" || t.status === "BOARDING"));
  const go = useParcelAction((tripId: number) => api.post(`/admin/parcels/${p.id}/move`, { tripId }), "Đã chuyển hàng sang chuyến khác");
  return (
    <Modal title={`Chuyển đơn ${p.code}`} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Đang ở chuyến {p.trip.label}. Chọn chuyến cùng tuyến chưa xuất bến.</p>
      <DateNav value={date} onChange={setDate} />
      <div className="mt-3">
        {board.isPending ? <Spinner /> : trips.length === 0 ? <p className="text-sm text-slate-500">Ngày này không có chuyến phù hợp.</p> : (
          <ul className="space-y-2">
            {trips.map((t) => (
              <li key={t.id}>
                <button type="button" disabled={go.isPending} onClick={() => go.mutate(t.id, { onSuccess: onClose })} className="card card-hover flex w-full items-center gap-3 p-3 text-left text-sm">
                  <b className="tabular-nums">{t.departTime}</b><span className="flex-1">{t.route.name}</span><span className="text-slate-500">{t.vehicle?.plate ?? "chưa xếp xe"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
