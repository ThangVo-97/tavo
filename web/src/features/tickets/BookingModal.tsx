import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { callName, fmtDateTime, fmtPhone, fmtTime, money } from "../../lib/format";
import { useCan } from "../../lib/session";
import { MoneyInput } from "../../components/MoneyInput";
import { SeatMap, type SeatCell } from "../../components/SeatMap";
import { ErrorBox, Field, Modal, Spinner } from "../../components/ui";
import { useBooking, useTicketAction } from "../trips/hooks";
import { BOOKING_LABEL, BOOKING_TONE, CHANNEL_LABEL, type Booking, type SeatMapData, type Trip } from "../trips/types";

type Mode = "view" | "cancel" | "move";

/** Chi tiết một lượt đặt: thu tiền, xác nhận giữ chỗ, lên xe, hủy (có hoàn tiền), chuyển chuyến. */
export function BookingModal({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useBooking(id);
  const [mode, setMode] = useState<Mode>("view");
  const b = q.data;
  return (
    <Modal title={b ? `Vé ${b.code}` : "Vé"} onClose={onClose} wide={mode === "move"}>
      {q.isPending ? <Spinner full /> : !b ? <ErrorBox error={q.error} /> : mode === "cancel" ? <CancelForm b={b} onDone={() => setMode("view")} />
        : mode === "move" ? <MoveForm b={b} onDone={() => setMode("view")} /> : <View b={b} setMode={setMode} />}
    </Modal>
  );
}

function View({ b, setMode }: { b: Booking; setMode: (m: Mode) => void }) {
  const can = useCan();
  const pay = useTicketAction((method: "CASH" | "TRANSFER") => api.post(`/admin/bookings/${b.id}/pay`, { method }), "Đã ghi nhận thu tiền");
  const confirm = useTicketAction(() => api.post(`/admin/bookings/${b.id}/confirm`), "Đã xác nhận vé");
  const board = useTicketAction(({ ticketId, boarded }: { ticketId: number; boarded: boolean }) => api.post(`/admin/tickets/${ticketId}/board`, { boarded }));
  const live = b.status !== "CANCELLED";
  const owe = b.total - b.paidAmount;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span>
        {b.status === "HOLD" && b.holdUntil && <span className="text-xs text-accent-800">Giữ tới {fmtTime(b.holdUntil)}</span>}
        <span className="text-xs text-slate-500">{CHANNEL_LABEL[b.channel]} · {fmtDateTime(b.createdAt)}{b.createdBy ? ` · ${b.createdBy}` : ""}</span>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-slate-500">Khách</dt><dd className="font-medium">{callName(b.salutation, b.name, true)}{b.phone && <> · <a className="text-brand-700 hover:underline" href={`tel:${b.phone}`}>{fmtPhone(b.phone)}</a></>}</dd>
        <dt className="text-slate-500">Chuyến</dt><dd>{b.trip.label}</dd>
        <dt className="text-slate-500">Đón / trả</dt><dd>{b.pickup?.name ?? "--"} → {b.dropoff?.name ?? "--"}</dd>
        {b.partner && <><dt className="text-slate-500">Cộng tác viên</dt><dd>{b.partner.name} · hoa hồng {money(b.commission)}</dd></>}
        {b.note && <><dt className="text-slate-500">Ghi chú</dt><dd>{b.note}</dd></>}
        <dt className="text-slate-500">Tiền</dt>
        <dd className="tabular-nums">
          {money(b.total)}{b.paidAmount > 0 && <> · đã thu {money(b.paidAmount)}{b.payMethod ? ` (${b.payMethod === "CASH" ? "tiền mặt" : "chuyển khoản"}${b.collectedBy ? `, ${b.collectedBy}` : ""})` : ""}</>}
          {b.refunded > 0 && <> · đã hoàn {money(b.refunded)}</>}
        </dd>
        {b.cancelledSeats.length > 0 && <><dt className="text-slate-500">Ghế đã hủy</dt><dd>{b.cancelledSeats.join(", ")}</dd></>}
      </dl>
      {b.seats.length > 0 && (
        <div>
          <div className="mb-1.5 text-sm font-medium text-slate-700">Ghế</div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {b.seats.map((s) => (
              <li key={s.ticketId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span><b>{s.code}</b> · {money(s.price)}{s.noShow && <span className="badge ml-2 bg-red-50 text-red-700">Tài xế báo không có mặt</span>}</span>
                {/* chỉ đánh dấu lên xe khi xe đang đón khách hoặc đã xuất bến */}
                {live && b.status !== "HOLD" && (b.trip.status === "BOARDING" || b.trip.status === "DEPARTED") && (
                  <label className="flex min-h-10 cursor-pointer items-center gap-2">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={s.boarded} onChange={(e) => board.mutate({ ticketId: s.ticketId, boarded: e.target.checked })} />Đã lên xe
                  </label>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {live && can("tickets") && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {b.status === "HOLD" && <button type="button" className="btn-soft" disabled={confirm.isPending} onClick={() => confirm.mutate(undefined)}>Xác nhận (đã gọi khách)</button>}
          {owe > 0 && <button type="button" className="btn-primary" disabled={pay.isPending} onClick={() => pay.mutate("CASH")}>Thu {money(owe)} tiền mặt</button>}
          {owe > 0 && <button type="button" className="btn-soft" disabled={pay.isPending} onClick={() => pay.mutate("TRANSFER")}>Đã chuyển khoản</button>}
          <button type="button" className="btn-ghost" onClick={() => setMode("move")}>Chuyển chuyến</button>
          <button type="button" className="btn-danger" onClick={() => setMode("cancel")}>Hủy vé</button>
        </div>
      )}
    </div>
  );
}

function CancelForm({ b, onDone }: { b: Booking; onDone: () => void }) {
  const [seats, setSeats] = useState<string[]>(b.seats.map((s) => s.code));
  const refundable = b.paidAmount - b.refunded;
  const suggest = Math.min(refundable, b.seats.filter((s) => seats.includes(s.code)).reduce((s, x) => s + x.price, 0));
  const [refund, setRefund] = useState<number | "">(suggest);
  const [lastSuggest, setLastSuggest] = useState(suggest);
  if (lastSuggest !== suggest) {
    setLastSuggest(suggest);
    setRefund(suggest);
  }
  const m = useTicketAction(() => api.post(`/admin/bookings/${b.id}/cancel`, { seats, refund: refund || 0 }), "Đã hủy vé");
  return (
    <div className="space-y-4">
      <div>
        <div className="label">Hủy ghế nào?</div>
        <div className="flex flex-wrap gap-2">
          {b.seats.map((s) => (
            <label key={s.code} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${seats.includes(s.code) ? "border-red-300 bg-red-50" : "border-slate-200"}`}>
              <input type="checkbox" className="accent-red-600" checked={seats.includes(s.code)} onChange={(e) => setSeats(e.target.checked ? [...seats, s.code] : seats.filter((x) => x !== s.code))} />{s.code}
            </label>
          ))}
        </div>
      </div>
      {refundable > 0 && (
        <Field label="Hoàn lại cho khách" hint={`Khách đã trả ${money(refundable)}. Giữ lại phí hủy thì sửa số này.`}>
          <MoneyInput value={refund} onChange={setRefund} aria-label="Hoàn lại cho khách" />
        </Field>
      )}
      <p className="text-sm text-slate-600">Ghế hủy được nhả ngay để bán cho người khác.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>Quay lại</button>
        <button type="button" className="btn-danger" disabled={!seats.length || m.isPending} onClick={() => m.mutate(undefined, { onSuccess: onDone })}>
          {m.isPending ? "Đang hủy…" : `Hủy ${seats.length} ghế`}
        </button>
      </div>
    </div>
  );
}

function MoveForm({ b, onDone }: { b: Booking; onDone: () => void }) {
  const alts = useQuery({ queryKey: ["alternatives", b.trip.id], queryFn: () => api.get<Trip[]>(`/admin/trips/${b.trip.id}/alternatives`) });
  const [to, setTo] = useState<number | null>(null);
  const map = useQuery({ queryKey: ["seats", to], queryFn: () => api.get<SeatMapData>(`/admin/trips/${to}/seats`), enabled: !!to });
  const [picked, setPicked] = useState<string[]>([]);
  const need = b.seats.length;
  const m = useTicketAction(() => api.post(`/admin/bookings/${b.id}/move`, { tripId: to, seats: picked }), "Đã chuyển khách sang chuyến mới");
  const cells: SeatCell[] = (map.data?.seats ?? []).map((s) => ({ ...s, state: s.ticket ? "taken" : "free" }));
  const toggle = (s: SeatCell) => setPicked((p) => (p.includes(s.code) ? p.filter((x) => x !== s.code) : p.length < need ? [...p, s.code] : p));
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Chọn chuyến mới (từ hôm trước tới hôm sau của chuyến cũ) rồi chọn {need} ghế. Giá vé và tiền đã thu giữ nguyên.</p>
      {alts.isPending ? <Spinner /> : !alts.data?.length ? <p className="text-sm text-slate-500">Không có chuyến nào khác còn bán.</p> : (
        <select className="input" value={to ?? ""} onChange={(e) => { setTo(e.target.value ? Number(e.target.value) : null); setPicked([]); }} aria-label="Chuyến mới">
          <option value="">Chọn chuyến…</option>
          {alts.data.map((t) => <option key={t.id} value={t.id}>{t.date.slice(8)}/{t.date.slice(5, 7)} {t.departTime} · {t.route.name} · còn {t.seats.total - t.seats.sold} chỗ</option>)}
        </select>
      )}
      {to && map.data && <SeatMap key={to} {...map.data.layout} seats={cells} selected={new Set(picked)} onSeat={toggle} size="sm" />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>Quay lại</button>
        <button type="button" className="btn-primary" disabled={picked.length !== need || m.isPending} onClick={() => m.mutate(undefined, { onSuccess: onDone })}>
          Chuyển sang ghế {picked.join(", ") || "…"}
        </button>
      </div>
    </div>
  );
}
