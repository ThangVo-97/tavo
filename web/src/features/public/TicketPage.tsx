import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useParams, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { fmtDay, fmtPhone, fmtTime, money } from "../../lib/format";
import { ErrorBox, Field, Spinner } from "../../components/ui";
import type { PublicTicket } from "./types";

const STATUS = {
  HOLD: { label: "Đang giữ chỗ", tone: "bg-accent-100 text-accent-800" },
  BOOKED: { label: "Đã xác nhận, trả tiền khi lên xe", tone: "bg-sky-100 text-sky-800" },
  PAID: { label: "Đã thanh toán", tone: "bg-brand-50 text-brand-800" },
  CANCELLED: { label: "Đã hủy hoặc hết hạn giữ chỗ", tone: "bg-red-50 text-red-700" },
} as const;

/** /ticket/:code?phone=: khách xem vé bằng mã vé + SĐT. Chưa trả tiền thì có mã VietQR chuyển khoản. */
export function TicketPage() {
  const { code = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const phone = params.get("phone") ?? "";
  const [typed, setTyped] = useState(phone);
  const q = useQuery({ queryKey: ["ticket", code, phone], queryFn: () => api.get<PublicTicket>(`/tickets/${code}?phone=${encodeURIComponent(phone)}`), enabled: !!phone, refetchInterval: 30_000 });
  return (
    <div className="mx-auto min-h-dvh max-w-md space-y-4 p-4">
      <h1 className="pt-4 text-center text-xl font-semibold">Vé {code.toUpperCase()}</h1>
      {!phone ? (
        <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); setParams({ phone: typed }); }}>
          <Field label="Số điện thoại đặt vé"><input className="input" inputMode="tel" value={typed} onChange={(e) => setTyped(e.target.value)} required /></Field>
          <button className="btn-primary w-full">Xem vé</button>
        </form>
      ) : q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : <Ticket t={q.data} />}
    </div>
  );
}

function Ticket({ t }: { t: PublicTicket }) {
  const s = STATUS[t.status];
  return (
    <>
      <div className="card overflow-hidden">
        <div className="bg-brand-900 px-4 py-3 text-white">
          <div className="text-sm text-brand-100">{t.org.name}</div>
          <div className="text-lg font-semibold">{t.trip.route}</div>
        </div>
        <div className="space-y-3 p-4">
          <span className={`badge ${s.tone}`}>{s.label}</span>
          {t.status === "HOLD" && t.holdUntil && <p className="text-sm text-accent-800">Giữ chỗ tới {fmtTime(t.holdUntil)}. Chuyển khoản trước giờ này hoặc chờ nhà xe gọi xác nhận, nếu không ghế sẽ được nhả.</p>}
          <dl className="grid grid-cols-[6.5rem_1fr] gap-y-1.5 text-sm">
            <dt className="text-slate-500">Ngày đi</dt><dd className="font-medium">{fmtDay(t.trip.date)}</dd>
            <dt className="text-slate-500">Giờ xuất bến</dt><dd className="font-medium">{t.trip.departTime}</dd>
            <dt className="text-slate-500">Đón tại</dt><dd>{t.pickup ? `${t.pickup.name}, khoảng ${t.pickup.time}` : "Bến xuất phát"}</dd>
            <dt className="text-slate-500">Xuống tại</dt><dd>{t.dropoff ?? "Bến cuối"}</dd>
            <dt className="text-slate-500">Ghế</dt><dd className="font-semibold">{t.seats.join(", ") || "--"}</dd>
            <dt className="text-slate-500">Người đi</dt><dd>{t.name} · {fmtPhone(t.phone)}</dd>
            {t.trip.plate && <><dt className="text-slate-500">Biển số xe</dt><dd>{t.trip.plate}</dd></>}
            <dt className="text-slate-500">Tiền vé</dt><dd className="tabular-nums">{money(t.total)}{t.paidAmount > 0 && ` · đã trả ${money(t.paidAmount)}`}</dd>
          </dl>
        </div>
      </div>
      {t.payment && <PayBox p={t.payment} />}
      {t.org.phone && <a href={`tel:${t.org.phone.replace(/\s/g, "")}`} className="btn-ghost w-full">Gọi nhà xe {t.org.phone}</a>}
      <p className="text-center text-xs text-slate-500">Lưu lại trang này để xem vé. Có mặt tại điểm đón trước 15 phút.</p>
    </>
  );
}

function PayBox({ p }: { p: NonNullable<PublicTicket["payment"]> }) {
  const [img, setImg] = useState("");
  useEffect(() => {
    QRCode.toDataURL(p.qr, { margin: 1, width: 240 }).then(setImg).catch(() => setImg(""));
  }, [p.qr]);
  return (
    <div className="card space-y-3 p-4 text-center">
      <h2 className="font-semibold">Chuyển khoản {money(p.amount)}</h2>
      {img && <img src={img} alt="Mã VietQR chuyển khoản" className="mx-auto size-56" />}
      <p className="text-sm text-slate-600">Mở app ngân hàng, quét mã. Số tiền và nội dung đã điền sẵn.</p>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-left text-sm">
        <dt className="text-slate-500">Ngân hàng</dt><dd>{p.bank}</dd>
        <dt className="text-slate-500">Số tài khoản</dt><dd className="font-medium tabular-nums">{p.account}</dd>
        {p.accountName && <><dt className="text-slate-500">Chủ tài khoản</dt><dd>{p.accountName}</dd></>}
        <dt className="text-slate-500">Nội dung</dt><dd className="font-medium">{p.memo}</dd>
      </dl>
    </div>
  );
}
