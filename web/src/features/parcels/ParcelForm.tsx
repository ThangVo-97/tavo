import { useState, type ReactNode } from "react";
import { money } from "../../lib/format";
import { MoneyInput } from "../../components/MoneyInput";
import { PhoneInput } from "../../components/PhoneInput";
import { Field, Segmented } from "../../components/ui";
import type { ParcelPayer } from "./types";

export type ParcelBody = {
  description: string; pieces: number; senderName: string; senderPhone: string; receiverName: string; receiverPhone: string;
  fromStopId: number | null; toStopId: number | null; fee: number; payer: ParcelPayer; pay?: "CASH" | "TRANSFER"; note: string | null;
};

/**
 * Form nhận hàng gửi, dùng chung cho văn phòng và tài xế.
 * `onboard`: tài xế nhận dọc đường, người gửi trả thì thu tiền mặt luôn (không hỏi hình thức).
 * `top`: phần chọn chuyến đặt trên cùng (văn phòng).
 */
export function ParcelForm({ stops, onboard, pending, top, submitLabel, onSubmit, onCancel }: {
  stops: { id: number; name: string }[]; onboard?: boolean; pending: boolean; top?: ReactNode; submitLabel: string;
  onSubmit: (b: ParcelBody) => void; onCancel: () => void;
}) {
  const [description, setDescription] = useState("");
  const [pieces, setPieces] = useState<number | "">(1);
  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [fromStopId, setFrom] = useState<number | "">(stops[0]?.id ?? "");
  const [toStopId, setTo] = useState<number | "">(stops[stops.length - 1]?.id ?? "");
  const [fee, setFee] = useState<number | "">("");
  const [payer, setPayer] = useState<ParcelPayer>("SENDER");
  const [pay, setPay] = useState<"CASH" | "TRANSFER">("CASH");
  const [note, setNote] = useState("");
  // đổi chuyến (khác tuyến) thì điểm cũ không còn: về điểm đầu, điểm cuối
  const ids = stops.map((s) => s.id);
  const from: number | null = fromStopId !== "" && ids.includes(fromStopId) ? fromStopId : ids.length ? ids[0] : null;
  const to: number | null = toStopId !== "" && ids.includes(toStopId) ? toStopId : ids.length ? ids[ids.length - 1] : null;
  const bad = from !== null && to !== null && ids.indexOf(from) >= ids.indexOf(to);
  const amount = fee || 0;
  const submit = () => onSubmit({
    description, pieces: pieces || 1, senderName, senderPhone, receiverName, receiverPhone,
    fromStopId: from, toStopId: to, fee: amount, payer, pay: payer === "SENDER" && !onboard ? pay : undefined, note: note || null,
  });
  const primary = payer === "SENDER" && amount > 0 ? `${submitLabel}, thu ${money(amount)}${onboard || pay === "CASH" ? " tiền mặt" : " chuyển khoản"}` : submitLabel;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!bad) submit(); }}>
      {top}
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
        <Field label="Hàng gửi"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ví dụ: 2 thùng xoài, 1 bao gạo" required autoFocus /></Field>
        <Field label="Số kiện"><input className="input text-right tabular-nums" inputMode="numeric" value={pieces} onChange={(e) => setPieces(e.target.value === "" ? "" : Math.min(99, Number(e.target.value.replace(/\D/g, "")) || 1))} aria-label="Số kiện" /></Field>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <Field label="Người gửi"><input className="input" value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="Họ tên" required /></Field>
        <Field label="SĐT người gửi"><PhoneInput value={senderPhone} onChange={setSenderPhone} required aria-label="SĐT người gửi" /></Field>
        <Field label="Người nhận"><input className="input" value={receiverName} onChange={(e) => setReceiverName(e.target.value)} placeholder="Họ tên" required /></Field>
        <Field label="SĐT người nhận"><PhoneInput value={receiverPhone} onChange={setReceiverPhone} required aria-label="SĐT người nhận" /></Field>
      </fieldset>
      {stops.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nhận hàng ở">
            <select className="input" value={from ?? ""} onChange={(e) => setFrom(Number(e.target.value))}>
              {stops.slice(0, -1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Giao ở" error={bad ? "Điểm giao phải sau điểm nhận" : undefined}>
            <select className="input" value={to ?? ""} onChange={(e) => setTo(Number(e.target.value))}>
              {stops.slice(1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cước"><MoneyInput thousands value={fee} onChange={setFee} aria-label="Cước" required /></Field>
        <div>
          <div className="label">Ai trả cước</div>
          <Segmented value={payer} onChange={setPayer} options={[{ value: "SENDER", label: "Người gửi trả" }, { value: "RECEIVER", label: "Người nhận trả" }]} />
        </div>
      </div>
      {payer === "SENDER" && !onboard && amount > 0 && (
        <div>
          <div className="label">Thu cước</div>
          <Segmented value={pay} onChange={setPay} options={[{ value: "CASH", label: "Tiền mặt" }, { value: "TRANSFER", label: "Chuyển khoản" }]} />
        </div>
      )}
      {payer === "RECEIVER" && amount > 0 && <p className="rounded-xl bg-accent-50 px-3 py-2 text-sm text-accent-800">Người nhận trả {money(amount)} khi lấy hàng; tài xế thu lúc giao.</p>}
      <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: hàng dễ vỡ, gọi trước khi tới" /></Field>
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <button type="button" className="btn-ghost" onClick={onCancel}>Đóng</button>
        <button className="btn-primary" disabled={pending || bad}>{pending ? "Đang lưu…" : primary}</button>
      </div>
    </form>
  );
}
