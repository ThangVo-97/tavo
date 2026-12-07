import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { ErrorBox, Field, PageTitle, Segmented, Spinner } from "../../components/ui";
import { useSave } from "../fleet/hooks";

type Settings = {
  name: string; phone: string | null; address: string | null; holdMinutes: number; publicSlug: string;
  bankBin: string | null; bankAccount: string | null; bankAccountName: string | null; banks: { bin: string; name: string }[];
};

/** /settings: thông tin nhà xe, đặt vé online, tài khoản nhận chuyển khoản; nhật ký thao tác. */
export function SettingsPage() {
  const [tab, setTab] = useState<"info" | "logs">("info");
  return (
    <div>
      <PageTitle title="Cài đặt" actions={<Segmented value={tab} onChange={setTab} options={[{ value: "info", label: "Nhà xe" }, { value: "logs", label: "Nhật ký" }]} />} />
      {tab === "info" ? <Info /> : <Logs />}
    </div>
  );
}

function Info() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  return <InfoForm s={q.data} />;
}

function InfoForm({ s }: { s: Settings }) {
  const [f, setF] = useState({ name: s.name, phone: s.phone ?? "", address: s.address ?? "", holdMinutes: s.holdMinutes, bankBin: s.bankBin ?? "", bankAccount: s.bankAccount ?? "", bankAccountName: s.bankAccountName ?? "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = useSave(() => api.put("/admin/settings", { ...f, phone: f.phone || null, address: f.address || null, bankBin: f.bankBin || null, bankAccountName: f.bankAccountName || null }), ["settings", "me"]);
  const link = `${window.location.origin}/book/${s.publicSlug}`;
  return (
    <form className="grid max-w-4xl items-start gap-4 lg:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold text-slate-900">Nhà xe</h2>
        <Field label="Tên nhà xe"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <Field label="Số điện thoại đặt vé" hint="Hiện trên trang đặt vé và vé của khách"><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Địa chỉ"><input className="input" value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold text-slate-900">Đặt vé online</h2>
        <Field label="Link đặt vé gửi khách" hint="Dán vào Facebook, Zalo, Google Maps của nhà xe">
          <div className="flex gap-2"><input className="input" readOnly value={link} onFocus={(e) => e.target.select()} /><a className="btn-ghost" href={link} target="_blank" rel="noreferrer">Mở</a></div>
        </Field>
        <Field label="Giữ chỗ chưa xác nhận trong (phút)" hint="Hết thời gian mà phòng vé chưa xác nhận, khách chưa chuyển khoản thì ghế tự nhả">
          <input className="input" inputMode="numeric" value={f.holdMinutes} onChange={(e) => set({ holdMinutes: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
        </Field>
        <Field label="Ngân hàng nhận chuyển khoản">
          <select className="input" value={f.bankBin} onChange={(e) => set({ bankBin: e.target.value })}>
            <option value="">Không nhận chuyển khoản</option>
            {s.banks.map((b) => <option key={b.bin} value={b.bin}>{b.name}</option>)}
          </select>
        </Field>
        {f.bankBin && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Số tài khoản"><input className="input" inputMode="numeric" value={f.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} required /></Field>
            <Field label="Tên chủ tài khoản"><input className="input uppercase" value={f.bankAccountName} onChange={(e) => set({ bankAccountName: e.target.value })} /></Field>
          </div>
        )}
        <p className="text-xs text-slate-500">Có tài khoản thì vé chưa trả tiền của khách kèm mã VietQR, nội dung chuyển khoản là mã vé để phòng vé đối chiếu.</p>
      </section>
      <div className="lg:col-span-2"><button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu cài đặt"}</button></div>
    </form>
  );
}

function Logs() {
  const q = useQuery({ queryKey: ["logs"], queryFn: () => api.get<{ id: number; at: string; user: string; summary: string }[]>("/admin/logs") });
  if (q.isPending) return <Spinner full />;
  if (!q.data) return <ErrorBox error={q.error} />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[36rem] text-sm">
        <thead><tr><th className="th w-32">Lúc</th><th className="th w-44">Người làm</th><th className="th">Việc</th></tr></thead>
        <tbody>{q.data.map((l) => <tr key={l.id}><td className="td tabular-nums text-slate-500">{fmtDateTime(l.at)}</td><td className="td">{l.user}</td><td className="td">{l.summary}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
