import { useState } from "react";
import { api } from "../../lib/api";
import { fmtDateTime, fmtPhone, money } from "../../lib/format";
import { useCan } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { CountUp, Empty, ErrorBox, Field, Modal, PageTitle, Spinner, Stat } from "../../components/ui";
import { useSave } from "../fleet/hooks";
import { BOOKING_LABEL, BOOKING_TONE } from "../trips/types";
import { usePartner, usePartners } from "./hooks";
import type { Partner } from "./types";
import { PhoneInput } from "../../components/PhoneInput";

const KEYS = ["partners", "partnerOptions"];

/** /partners: danh sách cộng tác viên, hoa hồng đã tính / đã trả / còn nợ, thêm sửa, trả hoa hồng. */
export function PartnersPage() {
  const q = usePartners();
  const [edit, setEdit] = useState<Partner | "new" | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const list = q.data ?? [];
  const sum = (k: "owed" | "pending" | "paidOut") => list.reduce((s, p) => s + p[k], 0);
  return (
    <div>
      <PageTitle title="Cộng tác viên" sub="Bán vé ăn hoa hồng cố định mỗi vé. Nhà xe thu tiền vé; hoa hồng tính khi khách đã trả tiền, vé hủy không tính."
        actions={<button type="button" className="btn-primary" onClick={() => setEdit("new")}><Icon name="plus" />Thêm cộng tác viên</button>} />
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : (
        <div className="space-y-4">
          <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon="wallet" label="Còn nợ hoa hồng" value={<CountUp value={sum("owed")} format={money} />} tone={sum("owed") > 0 ? "warn" : undefined} hint="vé đã thu tiền, chưa trả CTV" />
            <Stat icon="clock" label="Chờ khách trả tiền" value={<CountUp value={sum("pending")} format={money} />} hint="tính khi thu được tiền vé" />
            <Stat icon="check" label="Đã trả CTV" value={<CountUp value={sum("paidOut")} format={money} />} tone="ok" />
            <Stat icon="partner" label="Đang hợp tác" value={<CountUp value={list.filter((p) => p.active).length} />} hint={`${list.filter((p) => p.account?.active).length} người tự đặt vé`} />
          </div>
          {list.length === 0 ? <Empty icon="partner">Chưa có cộng tác viên. Thêm khách sạn, đại lý, người quen bán vé giúp nhà xe.</Empty> : (
            <>
            {/* điện thoại: mỗi CTV một thẻ, nổi bật số còn nợ */}
            <ul className="space-y-2 md:hidden">
              {list.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setOpen(p.id)} className={`card pressable flex w-full items-center gap-3 p-3.5 text-left text-sm ${p.active ? "" : "opacity-50"}`}>
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-700">{p.name[0]}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900">{p.name}{!p.active && <span className="badge ml-2 bg-slate-100 text-slate-600">Ngừng</span>}</div>
                      <div className="text-xs text-slate-500"><span className="tabular-nums">{p.seats}</span> vé · {money(p.commission)}/vé{p.account?.active && <span className="text-ok-700"> · tự đặt vé</span>}</div>
                      {p.pending > 0 && <div className="text-xs text-slate-500">+{money(p.pending)} chờ khách trả</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xs text-slate-500">còn nợ</div>
                      <div className={`font-semibold tabular-nums ${p.owed > 0 ? "text-accent-800" : "text-slate-400"}`}>{money(p.owed)}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="card hidden animate-fade-up overflow-x-auto md:block">
              <table className="w-full min-w-[46rem] text-sm">
                <thead><tr>
                  <th className="th">Cộng tác viên</th><th className="th text-right">Hoa hồng / vé</th><th className="th text-right">Vé</th>
                  <th className="th text-right">Đã tính</th><th className="th text-right">Đã trả</th><th className="th text-right">Còn nợ</th>
                </tr></thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id} className={`cursor-pointer hover:bg-slate-50 ${p.active ? "" : "opacity-50"}`} onClick={() => setOpen(p.id)}>
                      <td className="td">
                        <div className="flex items-center gap-2.5">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-700">{p.name[0]}</span>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900">{p.name}{!p.active && <span className="badge ml-2 bg-slate-100 text-slate-600">Ngừng</span>}</div>
                            <div className="text-xs text-slate-500">{fmtPhone(p.phone)}{p.account?.active && <span className="ml-1.5 text-ok-700">· tự đặt vé</span>}</div>
                          </div>
                        </div>
                      </td>
                      <td className="td text-right tabular-nums">{money(p.commission)}</td>
                      <td className="td text-right tabular-nums">{p.seats}</td>
                      <td className="td text-right tabular-nums">{money(p.earned)}{p.pending > 0 && <div className="text-xs text-slate-500">+{money(p.pending)} chờ thu</div>}</td>
                      <td className="td text-right tabular-nums">{money(p.paidOut)}</td>
                      <td className={`td text-right font-semibold tabular-nums ${p.owed > 0 ? "text-accent-800" : "text-slate-400"}`}>{money(p.owed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      )}
      {open && <PartnerModal id={open} onClose={() => setOpen(null)} onEdit={(p) => { setOpen(null); setEdit(p); }} />}
      {edit && <PartnerForm p={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Chi tiết CTV: số liệu, trả hoa hồng, vé đã bán, các lần đã trả. */
function PartnerModal({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (p: Partner) => void }) {
  const q = usePartner(id);
  const can = useCan();
  const [amount, setAmount] = useState<number | "">("");
  const [note, setNote] = useState("");
  const pay = useSave(() => api.post(`/admin/partners/${id}/payouts`, { amount, note: note || null }), KEYS, "Đã ghi trả hoa hồng");
  const p = q.data;
  return (
    <Modal title={p?.name ?? "Cộng tác viên"} onClose={onClose} wide>
      {q.isPending ? <Spinner full /> : !p ? <ErrorBox error={q.error} /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span>{fmtPhone(p.phone)} · hoa hồng <b className="text-slate-900">{money(p.commission)}</b>/vé{p.note ? ` · ${p.note}` : ""}</span>
            <button type="button" className="btn-ghost" onClick={() => onEdit(p)}><Icon name="settings" className="size-4" />Sửa</button>
          </div>
          <div className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[["Vé đã bán", String(p.seats)], ["Đã tính", money(p.earned)], ["Đã trả", money(p.paidOut)], ["Còn nợ", money(p.owed)]].map(([k, v], i) => (
              <div key={k} className={`rounded-xl px-3 py-2.5 ${i === 3 && p.owed > 0 ? "bg-accent-100 text-accent-800" : "bg-slate-50"}`}>
                <div className="text-xs text-slate-500">{k}</div><div className="text-lg font-bold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          {p.pending > 0 && <p className="text-sm text-slate-500">Thêm {money(p.pending)} hoa hồng sẽ tính khi khách của CTV trả tiền vé.</p>}

          {can("finance") && p.owed > 0 && (
            <form className="animate-fade-up rounded-2xl border border-brand-100 bg-brand-50/50 p-3 sm:p-4" onSubmit={(e) => { e.preventDefault(); pay.mutate(undefined, { onSuccess: () => { setAmount(""); setNote(""); } }); }}>
              <div className="mb-2 font-semibold text-slate-900">Trả hoa hồng</div>
              <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                <Field label="Số tiền"><MoneyInput thousands value={amount} onChange={setAmount} aria-label="Số tiền trả" required /></Field>
                <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tiền mặt / chuyển khoản…" /></Field>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost" onClick={() => setAmount(p.owed)}>Trả hết</button>
                  <button className="btn-primary" disabled={pay.isPending || !amount}>Ghi trả</button>
                </div>
              </div>
            </form>
          )}

          <section>
            <h3 className="mb-2 font-semibold text-slate-900">Vé gần đây</h3>
            {p.bookings.length === 0 ? <p className="text-sm text-slate-500">Chưa bán vé nào.</p> : (
              <ul className="stagger divide-y divide-slate-100 rounded-xl border border-slate-200">
                {p.bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1"><b>{b.name}</b> <span className="text-slate-500">· {b.trip.label} · ghế {b.seats.join(", ") || "--"}</span></span>
                    <span className={`badge ${BOOKING_TONE[b.status]}`}>{BOOKING_LABEL[b.status]}</span>
                    <span className="w-24 text-right tabular-nums text-slate-700">{b.status === "CANCELLED" ? "--" : money(b.commission)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {p.payouts.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold text-slate-900">Đã trả</h3>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {p.payouts.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="text-slate-600">{fmtDateTime(x.paidAt)}{x.note ? ` · ${x.note}` : ""}{x.by ? ` · ${x.by}` : ""}</span>
                    <b className="tabular-nums text-ok-700">{money(x.amount)}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Thêm / sửa CTV. Bật "tự đặt vé" thì CTV đăng nhập bằng SĐT của mình. */
function PartnerForm({ p, onClose }: { p: Partner | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: p?.name ?? "", phone: p?.phone ?? "", commission: (p?.commission ?? 30_000) as number | "", note: p?.note ?? "",
    active: p?.active ?? true, account: !!p?.account?.active, password: "",
  });
  const set = (x: Partial<typeof f>) => setF((s) => ({ ...s, ...x }));
  const needPassword = f.account && !p?.account;
  const body = {
    name: f.name, phone: f.phone, commission: f.commission || 0, note: f.note || null, active: f.active, account: f.account,
    ...(f.password ? { password: f.password } : {}),
  };
  const save = useSave(() => (p ? api.patch(`/admin/partners/${p.id}`, body) : api.post("/admin/partners", body)), KEYS);
  return (
    <Modal title={p ? `Sửa ${p.name}` : "Thêm cộng tác viên"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tên cộng tác viên"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Khách sạn, đại lý, tên người…" required /></Field>
          <Field label="Số điện thoại"><PhoneInput value={f.phone} onChange={(phone) => set({ phone })} required /></Field>
        </div>
        <Field label="Hoa hồng mỗi vé" hint={p && f.commission !== p.commission ? "Áp dụng cho vé bán sau, vé đã bán giữ mức cũ" : "Phòng vé sửa được từng lần bán"}>
          <MoneyInput thousands value={f.commission} onChange={(v) => set({ commission: v })} aria-label="Hoa hồng mỗi vé" required />
        </Field>
        <Field label="Ghi chú"><input className="input" value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="Ví dụ: lễ tân đặt cho khách lưu trú" /></Field>
        <div className={`rounded-2xl border p-3 transition-colors ${f.account ? "border-brand-200 bg-brand-50/60" : "border-slate-200"}`}>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 accent-brand-500" checked={f.account} onChange={(e) => set({ account: e.target.checked })} />
            <span><b>Cho tự đặt vé trên điện thoại</b><span className="block text-xs text-slate-500">CTV đăng nhập bằng số điện thoại trên, xem ghế trống và đặt cho khách. Không thấy thông tin khách của người khác.</span></span>
          </label>
          {f.account && (
            <div className="mt-3 animate-fade-up">
              <Field label={needPassword ? "Mật khẩu ban đầu" : "Đặt lại mật khẩu"} hint={needPassword ? "Ít nhất 6 ký tự, gửi cho CTV" : "Bỏ trống để giữ mật khẩu cũ"}>
                <input className="input" autoComplete="new-password" value={f.password} onChange={(e) => set({ password: e.target.value })} required={needPassword} minLength={6} />
              </Field>
            </div>
          )}
        </div>
        {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-500" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />Đang hợp tác (bỏ chọn để ngừng, khóa luôn tài khoản)</label>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </Modal>
  );
}
