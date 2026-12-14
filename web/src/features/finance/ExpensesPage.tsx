import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtDate, money, today } from "../../lib/format";
import { Icon } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { Empty, ErrorBox, Field, Modal, PageTitle, Spinner } from "../../components/ui";
import { useSave, useVehicles } from "../fleet/hooks";
import { CATEGORY_LABEL, type Category, type Expense } from "./types";

/** /expenses: sổ chi phí theo tháng (dầu, cầu đường, bảo dưỡng, lương…). Tài xế ghi dọc đường cũng hiện ở đây. */
export function ExpensesPage() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [cat, setCat] = useState<Category | "">("");
  const [vehicleId, setVehicleId] = useState<number | "">("");
  const vehicles = useVehicles();
  const qs = new URLSearchParams({ month, ...(cat ? { category: cat } : {}), ...(vehicleId ? { vehicleId: String(vehicleId) } : {}) });
  const q = useQuery({ queryKey: ["expenses", qs.toString()], queryFn: () => api.get<Expense[]>(`/admin/expenses?${qs}`) });
  const [edit, setEdit] = useState<Expense | "new" | null>(null);
  const total = q.data?.reduce((s, e) => s + e.amount, 0) ?? 0;
  return (
    <div>
      <PageTitle title="Chi phí" actions={<button type="button" className="btn-primary" onClick={() => setEdit("new")}><Icon name="plus" />Ghi khoản chi</button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <input type="month" className="input w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Tháng" />
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value as Category | "")} aria-label="Loại chi">
          <option value="">Mọi loại chi</option>
          {Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="input w-auto" value={vehicleId} onChange={(e) => setVehicleId(e.target.value ? Number(e.target.value) : "")} aria-label="Xe">
          <option value="">Mọi xe</option>
          {vehicles.data?.map((v) => <option key={v.id} value={v.id}>{v.plate}</option>)}
        </select>
      </div>
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : q.data.length === 0 ? <Empty icon="wallet">Chưa có khoản chi nào trong tháng này.</Empty> : (
        <div className="card overflow-x-auto">
          <div className="px-4 py-3 text-sm text-slate-600">{q.data.length} khoản · tổng <b className="tabular-nums text-slate-900">{money(total)}</b></div>
          {/* điện thoại: mỗi khoản một dòng gọn */}
          <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">
            {q.data.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setEdit(e)} className="flex w-full items-start gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{CATEGORY_LABEL[e.category]}{e.plate && <span className="font-normal text-slate-500"> · {e.plate}</span>}</div>
                    {e.trip && <div className="text-xs text-slate-500">{e.trip}</div>}
                    {e.note && <div className="text-slate-600">{e.note}</div>}
                    <div className="text-xs text-slate-400"><span className="tabular-nums">{fmtDate(e.date)}</span>{e.createdBy && ` · ${e.createdBy}`}</div>
                  </div>
                  <div className="shrink-0 font-semibold tabular-nums text-slate-900">{money(e.amount)}</div>
                </button>
              </li>
            ))}
          </ul>
          <table className="hidden w-full min-w-[44rem] text-sm md:table">
            <thead><tr><th className="th">Ngày</th><th className="th">Loại</th><th className="th">Xe / chuyến</th><th className="th">Ghi chú</th><th className="th">Người ghi</th><th className="th text-right">Số tiền</th></tr></thead>
            <tbody>
              {q.data.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEdit(e)}>
                  <td className="td tabular-nums">{fmtDate(e.date)}</td>
                  <td className="td">{CATEGORY_LABEL[e.category]}</td>
                  <td className="td">{e.plate ?? "--"}{e.trip && <div className="text-xs text-slate-500">{e.trip}</div>}</td>
                  <td className="td">{e.note ?? "--"}</td>
                  <td className="td">{e.createdBy ?? "--"}</td>
                  <td className="td text-right font-medium tabular-nums">{money(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <ExpenseModal e={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ExpenseModal({ e, onClose }: { e: Expense | null; onClose: () => void }) {
  const vehicles = useVehicles();
  const [f, setF] = useState({ date: e?.date ?? today(), category: e?.category ?? ("FUEL" as Category), amount: (e?.amount ?? "") as number | "", vehicleId: (e?.vehicleId ?? "") as number | "", note: e?.note ?? "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const body = { date: f.date, category: f.category, amount: f.amount || 0, vehicleId: f.vehicleId || null, note: f.note || null };
  const save = useSave(() => (e ? api.patch(`/admin/expenses/${e.id}`, body) : api.post("/admin/expenses", body)), ["expenses", "report"]);
  const remove = useSave(() => api.del(`/admin/expenses/${e!.id}`), ["expenses", "report"], "Đã xóa khoản chi");
  return (
    <Modal title={e ? "Sửa khoản chi" : "Ghi khoản chi"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ngày"><input type="date" className="input" value={f.date} onChange={(ev) => set({ date: ev.target.value })} required /></Field>
          <Field label="Loại chi">
            <select className="input" value={f.category} onChange={(ev) => set({ category: ev.target.value as Category })}>
              {Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Số tiền"><MoneyInput value={f.amount} onChange={(v) => set({ amount: v })} aria-label="Số tiền" required /></Field>
          <Field label="Xe" hint="Bỏ trống nếu là chi chung (lương văn phòng, thuê bến…)">
            <select className="input" value={f.vehicleId} onChange={(ev) => set({ vehicleId: ev.target.value ? Number(ev.target.value) : "" })}>
              <option value="">Chi chung</option>
              {vehicles.data?.map((v) => <option key={v.id} value={v.id}>{v.plate}</option>)}
            </select>
          </Field>
        </div>
        {e?.trip && <p className="text-sm text-slate-500">Gắn với chuyến {e.trip}</p>}
        <Field label="Ghi chú"><input className="input" value={f.note} onChange={(ev) => set({ note: ev.target.value })} /></Field>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          {e ? <button type="button" className="btn-danger" onClick={() => window.confirm("Xóa khoản chi này?") && remove.mutate(undefined, { onSuccess: onClose })}>Xóa</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
            <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
