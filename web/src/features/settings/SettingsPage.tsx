import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { shrinkImage, uploadImage } from "../../lib/image";
import { Icon } from "../../components/Icon";
import { ErrorBox, Field, PageTitle, Segmented, Spinner, useToast } from "../../components/ui";
import { useSave } from "../fleet/hooks";

type Settings = {
  name: string; phone: string | null; address: string | null; holdMinutes: number; publicSlug: string;
  bankBin: string | null; bankAccount: string | null; bankAccountName: string | null; banks: { bin: string; name: string }[];
  photos: Photo[];
};
type Photo = { id: number; url: string; width: number; height: number };
const MAX_PHOTOS = 8;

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
  return (
    <div className="max-w-4xl space-y-4">
      <InfoForm s={q.data} />
      <Photos s={q.data} />
    </div>
  );
}

function InfoForm({ s }: { s: Settings }) {
  const [f, setF] = useState({ name: s.name, phone: s.phone ?? "", address: s.address ?? "", holdMinutes: s.holdMinutes, bankBin: s.bankBin ?? "", bankAccount: s.bankAccount ?? "", bankAccountName: s.bankAccountName ?? "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = useSave(() => api.put("/admin/settings", { ...f, phone: f.phone || null, address: f.address || null, bankBin: f.bankBin || null, bankAccountName: f.bankAccountName || null }), ["settings", "me"]);
  const link = `${window.location.origin}/book/${s.publicSlug}`;
  return (
    <form className="grid items-start gap-4 lg:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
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

/** Ảnh xe thật của nhà xe: ảnh bìa ở đầu trang đặt vé, các ảnh còn lại ở mục "Đội xe". */
function Photos({ s }: { s: Settings }) {
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const done = (d: Settings) => {
    qc.setQueryData(["settings"], d);
    qc.invalidateQueries({ queryKey: ["pub"] });
  };
  const act = useMutation({
    mutationFn: ({ id, op }: { id: number; op: "cover" | "del" }) =>
      op === "del" ? api.del<Settings>(`/admin/settings/photos/${id}`) : api.post<Settings>(`/admin/settings/photos/${id}/cover`),
    onSuccess: (d, v) => { done(d); toast(v.op === "del" ? "Đã xóa ảnh" : "Đã đặt làm ảnh bìa"); },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const add = async (files: File[]) => {
    const room = MAX_PHOTOS - s.photos.length;
    if (files.length > room) toast(`Chỉ thêm được ${room} ảnh nữa (tối đa ${MAX_PHOTOS})`, "error");
    const list = files.slice(0, Math.max(0, room));
    setBusy(list.length);
    for (const f of list) {
      try {
        done(await uploadImage<Settings>("/admin/settings/photos", await shrinkImage(f)));
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, "error");
      }
      setBusy((n) => n - 1);
    }
  };
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">Ảnh xe trên trang đặt vé</h2>
          <p className="text-xs text-slate-500">Ảnh đầu tiên là ảnh bìa ở đầu trang. Nên chụp ngang, thấy rõ thân xe và tên nhà xe, ban ngày. Ảnh được thu nhỏ trước khi tải lên.</p>
        </div>
        <button type="button" className="btn-ghost" disabled={!!busy || s.photos.length >= MAX_PHOTOS} onClick={() => input.current?.click()}>
          <Icon name="plus" />{busy ? `Đang tải ${busy} ảnh…` : "Thêm ảnh"}
        </button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} />
      </div>
      {s.photos.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {s.photos.map((p, i) => (
            <li key={p.id} className="overflow-hidden rounded-xl border border-slate-200">
              <div className="relative aspect-video bg-slate-100">
                <img src={p.url} alt={i ? `Ảnh xe ${i + 1}` : "Ảnh bìa"} className="size-full object-cover" loading="lazy" />
                {!i && <span className="absolute top-2 left-2 rounded-full bg-brand-500 px-2 py-0.5 text-xs font-semibold text-white">Ảnh bìa</span>}
              </div>
              <div className="flex items-center justify-between gap-1 p-1.5">
                {i ? <button type="button" className="btn-ghost h-8 px-2 text-xs" disabled={act.isPending} onClick={() => act.mutate({ id: p.id, op: "cover" })}>Làm ảnh bìa</button> : <span className="px-2 text-xs text-slate-500">{p.width}×{p.height}</span>}
                <button type="button" className="btn-ghost h-8 px-2 text-xs" aria-label={`Xóa ảnh ${i + 1}`} disabled={act.isPending}
                  onClick={() => window.confirm("Xóa ảnh này khỏi trang đặt vé?") && act.mutate({ id: p.id, op: "del" })}><Icon name="trash" className="size-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={!!busy}
          className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-200 px-4 py-8 text-sm text-slate-500 hover:border-brand-300 hover:text-brand-600">
          <Icon name="image" className="size-8" />Chưa có ảnh. Thêm ảnh xe thật để trang đặt vé hiện ảnh xe của nhà xe.
        </button>
      )}
    </section>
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
