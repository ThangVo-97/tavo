import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { money } from "../../lib/format";
import { MoneyInput } from "../../components/MoneyInput";
import { Field } from "../../components/ui";
import { useTicketAction } from "../trips/hooks";
import type { Booking, Trip } from "../trips/types";

type Customer = { name: string; phone: string; trips: number; lastPickup: string | null } | null;

/** Form bán vé cho các ghế đang chọn. Gõ đủ SĐT khách quen thì điền sẵn tên. */
export function SellPanel({ trip, seats, onDone, onClear }: { trip: Trip; seats: string[]; onDone: (b: Booking) => void; onClear: () => void }) {
  const stops = trip.route.stops;
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [pickup, setPickup] = useState<number | "">(stops[0]?.id ?? "");
  const [dropoff, setDropoff] = useState<number | "">(stops[stops.length - 1]?.id ?? "");
  const [price, setPrice] = useState<number | "">(trip.price);
  const [note, setNote] = useState("");
  const [channel, setChannel] = useState<"COUNTER" | "PHONE">("COUNTER");
  const digits = phone.replace(/\D/g, "");
  const known = useQuery({ queryKey: ["customer", digits], queryFn: () => api.get<Customer>(`/admin/customers/${digits}`), enabled: digits.length === 10 });
  const [filledFor, setFilledFor] = useState("");
  if (known.data && filledFor !== digits && !name) {
    setFilledFor(digits);
    setName(known.data.name);
  }
  const sell = useTicketAction((pay: "CASH" | "TRANSFER" | null) =>
    api.post<Booking>("/admin/bookings", {
      tripId: trip.id, seats, name, phone, channel, note: note || null, pay,
      pickupStopId: pickup || null, dropoffStopId: dropoff || null, price: price === "" ? undefined : price,
    }));
  const total = (price === "" ? 0 : price) * seats.length;
  const submit = (pay: "CASH" | "TRANSFER" | null) => (e?: FormEvent) => {
    e?.preventDefault();
    sell.mutate(pay, { onSuccess: (b) => onDone(b as Booking) });
  };
  return (
    <form onSubmit={submit(null)} className="card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Bán {seats.length} vé: {seats.join(", ")}</h2>
        <button type="button" className="text-sm text-slate-500 hover:underline" onClick={onClear}>Bỏ chọn</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số điện thoại" hint={known.data ? `Khách quen: đã đi ${known.data.trips} lần${known.data.lastPickup ? `, hay đón ở ${known.data.lastPickup}` : ""}` : undefined}>
          <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus />
        </Field>
        <Field label="Tên khách"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
        <Field label="Điểm đón">
          <select className="input" value={pickup} onChange={(e) => setPickup(e.target.value ? Number(e.target.value) : "")}>
            {stops.slice(0, -1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Điểm trả">
          <select className="input" value={dropoff} onChange={(e) => setDropoff(e.target.value ? Number(e.target.value) : "")}>
            {stops.slice(1).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Giá mỗi vé" hint={price !== trip.price ? `Giá chuyến: ${money(trip.price)}` : undefined}><MoneyInput value={price} onChange={setPrice} aria-label="Giá mỗi vé" /></Field>
        <Field label="Kênh bán">
          <select className="input" value={channel} onChange={(e) => setChannel(e.target.value as "COUNTER" | "PHONE")}>
            <option value="COUNTER">Tại quầy</option><option value="PHONE">Qua điện thoại</option>
          </select>
        </Field>
      </div>
      <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: mang theo xe máy, đón trước cổng KCN" /></Field>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="text-sm text-slate-600">Tổng: <b className="text-lg text-slate-900 tabular-nums">{money(total)}</b></div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn-ghost" disabled={sell.isPending}>Đặt chỗ, thu sau</button>
          <button type="button" className="btn-soft" disabled={sell.isPending} onClick={submit("TRANSFER")}>Đã chuyển khoản</button>
          <button type="button" className="btn-primary" disabled={sell.isPending} onClick={submit("CASH")}>{sell.isPending ? "Đang lưu…" : "Thu tiền mặt"}</button>
        </div>
      </div>
    </form>
  );
}
