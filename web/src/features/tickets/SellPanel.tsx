import { useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { callName, fmtDay, fmtPhone, money, personName, type Salutation } from "../../lib/format";
import { NameField } from "../../components/NameField";
import { MoneyInput } from "../../components/MoneyInput";
import { Field, Modal } from "../../components/ui";
import { useTicketAction } from "../trips/hooks";
import type { Booking, Trip } from "../trips/types";
import { usePartnerOptions } from "../partners/hooks";
import { PhoneInput } from "../../components/PhoneInput";

type Customer = { name: string; salutation: Salutation | null; phone: string; trips: number; lastPickup: string | null } | null;

/** Form bán vé cho các ghế đang chọn. Gõ đủ SĐT khách quen thì điền sẵn tên. `bare`: nằm trong sheet (app điện thoại), không khung, không tiêu đề. */
export function SellPanel({ trip, seats, onDone, onClear, bare }: { trip: Trip; seats: string[]; onDone: (b: Booking) => void; onClear: () => void; bare?: boolean }) {
  const stops = trip.route.stops;
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [salutation, setSalutation] = useState<Salutation | null>(null);
  const [pickup, setPickup] = useState<number | "">(stops[0]?.id ?? "");
  const [dropoff, setDropoff] = useState<number | "">(stops[stops.length - 1]?.id ?? "");
  const [price, setPrice] = useState<number | "">(trip.price);
  const [note, setNote] = useState("");
  const [channel, setChannel] = useState<"COUNTER" | "PHONE" | "PARTNER">("COUNTER");
  const partners = usePartnerOptions(channel === "PARTNER");
  const [partnerId, setPartnerId] = useState<number | "">("");
  const [commission, setCommission] = useState<number | "">("");
  const pickPartner = (id: number | "") => {
    setPartnerId(id);
    setCommission(partners.data?.find((p) => p.id === id)?.commission ?? "");
  };
  const digits = phone.replace(/\D/g, "");
  const known = useQuery({ queryKey: ["customer", digits], queryFn: () => api.get<Customer>(`/admin/customers/${digits}`), enabled: digits.length === 10 });
  const [filledFor, setFilledFor] = useState("");
  if (known.data && filledFor !== digits && !name) {
    setFilledFor(digits);
    setName(known.data.name);
    if (known.data.salutation) setSalutation(known.data.salutation);
  }
  const sell = useTicketAction((pay: "CASH" | "TRANSFER" | null) =>
    api.post<Booking>("/admin/bookings", {
      tripId: trip.id, seats, name, salutation, phone, channel, note: note || null, pay,
      pickupStopId: pickup || null, dropoffStopId: dropoff || null, price: price === "" ? undefined : price,
      ...(channel === "PARTNER" ? { partnerId: partnerId || null, commission: commission === "" ? undefined : commission } : {}),
    }));
  const total = (price === "" ? 0 : price) * seats.length;
  const form = useRef<HTMLFormElement>(null);
  /** đang hỏi xác nhận thu tiền (tiền mặt / chuyển khoản) */
  const [confirm, setConfirm] = useState<"CASH" | "TRANSFER" | null>(null);
  const save = (pay: "CASH" | "TRANSFER" | null) => sell.mutate(pay, { onSuccess: (b) => { setConfirm(null); onDone(b as Booking); } });
  // hai nút thu tiền là type="button" nên phải tự kiểm tra form (SĐT, tên khách) trước; có thu tiền thì hỏi xác nhận
  const submit = (pay: "CASH" | "TRANSFER" | null) => (e?: FormEvent) => {
    e?.preventDefault();
    if (form.current && !form.current.reportValidity()) return;
    if (pay) setConfirm(pay);
    else save(null);
  };
  const stopName = (id: number | "") => stops.find((s) => s.id === id)?.name ?? "—";
  const partnerName = partners.data?.find((p) => p.id === partnerId)?.name;
  return (
    <form ref={form} onSubmit={submit(null)} className={bare ? "space-y-3" : "card space-y-3 p-4"}>
      {!bare && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Bán {seats.length} vé: {seats.join(", ")}</h2>
          <button type="button" className="text-sm text-slate-500 hover:underline" onClick={onClear}>Bỏ chọn</button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số điện thoại" hint={known.data ? `Khách quen: đã đi ${known.data.trips} lần${known.data.lastPickup ? `, hay đón ở ${known.data.lastPickup}` : ""}` : undefined}>
          <PhoneInput value={phone} onChange={setPhone} required autoFocus />
        </Field>
        <NameField label="Tên khách" name={name} onName={setName} salutation={salutation} onSalutation={setSalutation} />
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
        <Field label="Giá mỗi vé" hint={price !== trip.price ? `Giá chuyến: ${money(trip.price)}` : undefined}><MoneyInput thousands value={price} onChange={setPrice} aria-label="Giá mỗi vé" /></Field>
        <Field label="Kênh bán">
          <select className="input" aria-label="Kênh bán" value={channel} onChange={(e) => setChannel(e.target.value as "COUNTER" | "PHONE" | "PARTNER")}>
            <option value="COUNTER">Tại quầy</option><option value="PHONE">Qua điện thoại</option><option value="PARTNER">Qua cộng tác viên</option>
          </select>
        </Field>
        {channel === "PARTNER" && (
          <>
            <Field label="Cộng tác viên">
              <select className="input animate-fade-up" aria-label="Cộng tác viên" value={partnerId} onChange={(e) => pickPartner(e.target.value ? Number(e.target.value) : "")} required>
                <option value="">{partners.isPending ? "Đang tải…" : partners.data?.length ? "Chọn cộng tác viên…" : "Chưa có cộng tác viên"}</option>
                {partners.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Hoa hồng mỗi vé" hint={partnerId && commission !== "" ? `Tổng hoa hồng ${money(commission * seats.length)}` : "Lấy theo mức của cộng tác viên, sửa được"}>
              <div className="animate-fade-up"><MoneyInput thousands value={commission} onChange={setCommission} aria-label="Hoa hồng mỗi vé" /></div>
            </Field>
          </>
        )}
      </div>
      <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: mang theo xe máy, đón trước cổng KCN" /></Field>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="text-sm text-slate-600">Tổng: <b className="text-lg text-slate-900 tabular-nums">{money(total)}</b></div>
        {/* điện thoại, iPad (cột sơ đồ ghế còn hẹp): nút thu tiền mặt chiếm cả dòng ở trên, hai nút còn lại chia đôi bên dưới */}
        <div className="grid w-full grid-cols-2 gap-2 xl:flex xl:w-auto">
          <button type="submit" className="btn-ghost" disabled={sell.isPending}>Đặt chỗ, thu sau</button>
          <button type="button" className="btn-soft" disabled={sell.isPending} onClick={submit("TRANSFER")}>Đã chuyển khoản</button>
          <button type="button" className="btn-primary order-first col-span-2 xl:order-none" disabled={sell.isPending} onClick={submit("CASH")}>{sell.isPending ? "Đang lưu…" : "Thu tiền mặt"}</button>
        </div>
      </div>
      {confirm && (
        <Modal title={confirm === "CASH" ? "Xác nhận thu tiền mặt" : "Xác nhận đã chuyển khoản"} onClose={() => !sell.isPending && setConfirm(null)}>
          <div className="space-y-4">
            <div className="rounded-2xl bg-brand-50 px-4 py-3 text-center">
              <div className="text-sm text-brand-800">{confirm === "CASH" ? "Nhận tiền mặt của khách" : "Đã nhận chuyển khoản của khách"}</div>
              <div className="text-3xl font-bold tracking-tight text-brand-700 tabular-nums">{money(total)}</div>
              <div className="text-xs text-brand-800/80">{seats.length} vé × {money(price === "" ? 0 : price)}</div>
            </div>
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-slate-500">Khách</dt><dd className="font-medium">{callName(salutation, personName(name), true)} · {fmtPhone(phone)}</dd>
              <dt className="text-slate-500">Chuyến</dt><dd>{trip.departTime} · {fmtDay(trip.date)} · {trip.route.name}</dd>
              <dt className="text-slate-500">Ghế</dt><dd className="font-semibold">{seats.join(", ")}</dd>
              <dt className="text-slate-500">Đón / trả</dt><dd>{stopName(pickup)} → {stopName(dropoff)}</dd>
              {channel === "PARTNER" && partnerName && <><dt className="text-slate-500">Cộng tác viên</dt><dd>{partnerName}{commission !== "" ? ` · hoa hồng ${money(commission * seats.length)}` : ""}</dd></>}
              {note && <><dt className="text-slate-500">Ghi chú</dt><dd>{note}</dd></>}
            </dl>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
              <button type="button" className="btn-ghost" disabled={sell.isPending} onClick={() => setConfirm(null)}>Quay lại sửa</button>
              <button type="button" className="btn-primary" disabled={sell.isPending} onClick={() => save(confirm)} autoFocus>
                {sell.isPending ? "Đang lưu…" : confirm === "CASH" ? "Đã thu tiền" : "Đã nhận tiền"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </form>
  );
}
