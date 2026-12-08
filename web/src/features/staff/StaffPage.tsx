import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Role } from "../../lib/api";
import { daysUntil, fmtDate, fmtPhone, money } from "../../lib/format";
import { useMe } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { MoneyInput } from "../../components/MoneyInput";
import { ErrorBox, Field, Modal, PageTitle, Spinner } from "../../components/ui";
import { useSave } from "../fleet/hooks";
import type { Staff } from "../fleet/types";
import { PhoneInput } from "../../components/PhoneInput";

const ROLES: { v: Role; label: string; help: string }[] = [
  { v: "OWNER", label: "Chủ nhà xe", help: "Toàn quyền, kể cả nhân viên và cài đặt" },
  { v: "DISPATCHER", label: "Điều hành", help: "Xe, tuyến, lịch chạy, điều xe, bán vé, ghi chi phí" },
  { v: "AGENT", label: "Phòng vé", help: "Bán vé, thu tiền, đổi / hủy vé" },
  { v: "ACCOUNTANT", label: "Kế toán", help: "Chi phí, lãi lỗ, đối soát tiền" },
  { v: "DRIVER", label: "Tài xế", help: "App tài xế: chuyến của mình, danh sách khách, thu tiền, ghi chi phí" },
  { v: "ASSISTANT", label: "Phụ xe", help: "Như tài xế, không được xếp lái" },
];
const MANAGE: Role[] = ["DISPATCHER", "AGENT", "ACCOUNTANT"];

/** Tick một vai trò, giữ bộ vai trò hợp lệ: chủ nhà xe đã đủ quyền quản lý, tài xế đã làm được phụ xe. */
function toggleRole(rs: Role[], r: Role, on: boolean): Role[] {
  if (!on) return rs.filter((x) => x !== r);
  let next = [...rs, r];
  if (r === "OWNER") next = next.filter((x) => !MANAGE.includes(x));
  if (MANAGE.includes(r)) next = next.filter((x) => x !== "OWNER");
  if (r === "DRIVER") next = next.filter((x) => x !== "ASSISTANT");
  if (r === "ASSISTANT") next = next.filter((x) => x !== "DRIVER");
  return ROLES.map((x) => x.v).filter((x) => next.includes(x));
}

/** /staff: nhân viên và tài khoản đăng nhập (chủ nhà xe). */
export function StaffPage() {
  const q = useQuery({ queryKey: ["staff"], queryFn: () => api.get<Staff[]>("/admin/staff") });
  const [edit, setEdit] = useState<Staff | "new" | null>(null);
  return (
    <div>
      <PageTitle title="Nhân viên" sub="Mỗi người đăng nhập bằng số điện thoại của mình. Tài xế, phụ xe dùng app tài xế trên điện thoại."
        actions={<button type="button" className="btn-primary" onClick={() => setEdit("new")}><Icon name="plus" />Thêm nhân viên</button>} />
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead><tr><th className="th">Họ tên</th><th className="th">Vai trò</th><th className="th">Số điện thoại</th><th className="th">GPLX</th><th className="th text-right">Công mỗi chuyến</th></tr></thead>
            <tbody>
              {q.data.map((u) => {
                const d = u.licenseExpiry ? daysUntil(u.licenseExpiry) : null;
                return (
                  <tr key={u.id} className={`cursor-pointer hover:bg-slate-50 ${u.active ? "" : "opacity-50"}`} onClick={() => setEdit(u)}>
                    <td className="td font-medium">{u.name}{!u.active && <span className="badge ml-2 bg-slate-100 text-slate-600">Đã khóa</span>}</td>
                    <td className="td">{u.roleLabel}</td>
                    <td className="td tabular-nums">{fmtPhone(u.phone)}</td>
                    <td className="td">{u.roles.includes("DRIVER") ? <>{u.licenseClass ?? "--"} · <span className={d !== null && d < 0 ? "font-medium text-red-600" : d !== null && d <= 30 ? "font-medium text-accent-800" : ""}>hạn {fmtDate(u.licenseExpiry)}</span></> : "--"}</td>
                    <td className="td text-right tabular-nums">{u.tripPay ? money(u.tripPay) : "--"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edit && <StaffModal u={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function StaffModal({ u, onClose }: { u: Staff | null; onClose: () => void }) {
  const me = useMe().data!;
  const [f, setF] = useState({
    name: u?.name ?? "", phone: u?.phone ?? "", roles: u?.roles ?? (["DRIVER"] as Role[]), password: "",
    licenseNo: u?.licenseNo ?? "", licenseClass: u?.licenseClass ?? "", licenseExpiry: u?.licenseExpiry ?? "", tripPay: (u?.tripPay ?? 0) as number | "", active: u?.active ?? true,
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const driver = f.roles.includes("DRIVER");
  const crew = driver || f.roles.includes("ASSISTANT");
  const body = {
    name: f.name, phone: f.phone, roles: f.roles, active: f.active, tripPay: crew ? f.tripPay || 0 : 0, ...(f.password ? { password: f.password } : {}),
    licenseNo: driver ? f.licenseNo || null : null, licenseClass: driver ? f.licenseClass || null : null, licenseExpiry: driver ? f.licenseExpiry || null : null,
  };
  const save = useSave(() => (u ? api.patch(`/admin/staff/${u.id}`, body) : api.post("/admin/staff", body)), ["staff", "crew"]);
  const self = u?.id === me.id;
  return (
    <Modal title={u ? u.name : "Thêm nhân viên"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Họ tên"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
          <Field label="Số điện thoại (đăng nhập)"><PhoneInput value={f.phone} onChange={(phone) => set({ phone })} required /></Field>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">Vai trò <span className="font-normal text-slate-500">· chọn nhiều nếu người này kiêm việc</span></legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {ROLES.map((r) => (
              <label key={r.v} className={`flex gap-2 rounded-lg border p-2.5 text-sm ${f.roles.includes(r.v) ? "border-brand-300 bg-brand-50" : "border-slate-200"} ${self ? "opacity-60" : "cursor-pointer"}`}>
                <input type="checkbox" className="mt-0.5 accent-brand-600" checked={f.roles.includes(r.v)} disabled={self}
                  onChange={(e) => set({ roles: toggleRole(f.roles, r.v, e.target.checked) })} />
                <span><span className="font-medium">{r.label}</span><span className="block text-xs text-slate-500">{r.help}</span></span>
              </label>
            ))}
          </div>
          {self && <p className="mt-1 text-xs text-slate-500">Không tự đổi vai trò của chính mình.</p>}
        </fieldset>
        {driver && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Số GPLX"><input className="input" value={f.licenseNo} onChange={(e) => set({ licenseNo: e.target.value })} /></Field>
            <Field label="Hạng"><input className="input" value={f.licenseClass} onChange={(e) => set({ licenseClass: e.target.value.toUpperCase() })} placeholder="E, FC" /></Field>
            <Field label="Hạn GPLX"><input type="date" className="input" value={f.licenseExpiry} onChange={(e) => set({ licenseExpiry: e.target.value })} /></Field>
          </div>
        )}
        {crew && <Field label="Tiền công mỗi chuyến" hint="Tính vào chi phí của chuyến khi chuyến đã chạy"><MoneyInput value={f.tripPay} onChange={(v) => set({ tripPay: v })} aria-label="Tiền công mỗi chuyến" /></Field>}
        <Field label={u ? "Đặt lại mật khẩu" : "Mật khẩu ban đầu"} hint={u ? "Bỏ trống để giữ mật khẩu cũ" : "Ít nhất 6 ký tự. Gửi cho nhân viên, họ tự đổi sau."}>
          <input className="input" type="text" autoComplete="new-password" value={f.password} onChange={(e) => set({ password: e.target.value })} required={!u} minLength={6} />
        </Field>
        {u && !self && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />Còn làm (bỏ chọn để khóa đăng nhập)</label>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={save.isPending || !f.roles.length}>{save.isPending ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </Modal>
  );
}
