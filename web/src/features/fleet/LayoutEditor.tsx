import { useState } from "react";
import { api } from "../../lib/api";
import { Field, Modal } from "../../components/ui";
import { useSave } from "./hooks";
import type { Layout } from "./types";

const key = (f: number, r: number, c: number) => `${f}-${r}-${c}`;

/** Vẽ sơ đồ ghế: chọn số tầng, hàng, cột rồi bấm từng ô để thêm / bỏ ghế. Mã ghế tự đánh theo thứ tự đọc. */
export function LayoutEditor({ layout, onClose }: { layout: Layout | null; onClose: () => void }) {
  const [name, setName] = useState(layout?.name ?? "");
  const [floors, setFloors] = useState(layout?.floors ?? 1);
  const [rows, setRows] = useState(layout?.rows ?? 8);
  const [cols, setCols] = useState(layout?.cols ?? 4);
  const [cells, setCells] = useState<Set<string>>(() => new Set(layout?.seats.map((s) => key(s.floor, s.row, s.col)) ?? []));
  const toggle = (k: string) => setCells((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const inside = [...cells].map((k) => k.split("-").map(Number)).filter(([f, r, c]) => f <= floors && r < rows && c < cols);
  const body = { name, floors, rows, cols, cells: inside.map(([floor, row, col]) => ({ floor, row, col })) };
  const save = useSave(() => (layout ? api.put(`/admin/layouts/${layout.id}`, body) : api.post("/admin/layouts", body)), ["layouts", "vehicles"]);
  const remove = useSave(() => api.del(`/admin/layouts/${layout!.id}`), ["layouts"], "Đã xóa sơ đồ");
  // mã ghế xem trước: theo tầng → hàng → cột, giống server
  const codes = new Map<string, string>();
  const per = new Map<number, number>();
  for (const [f, r, c] of [...inside].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])) {
    const n = (per.get(f) ?? 0) + 1;
    per.set(f, n);
    codes.set(key(f, r, c), `${floors > 1 ? String.fromCharCode(64 + f) : ""}${String(n).padStart(2, "0")}`);
  }
  const num = (v: string, max: number) => Math.max(1, Math.min(max, Number(v) || 1));
  return (
    <Modal title={layout ? `Sửa sơ đồ ${layout.name}` : "Vẽ sơ đồ ghế"} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        {/* điện thoại: tên một dòng, tầng / hàng / cột chung một dòng */}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-[1fr_6rem_6rem_6rem]">
          <div className="col-span-3 sm:col-span-1"><Field label="Tên sơ đồ"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Giường nằm 40 chỗ" required /></Field></div>
          <Field label="Số tầng"><select className="input" value={floors} onChange={(e) => setFloors(Number(e.target.value))}><option value={1}>1</option><option value={2}>2</option></select></Field>
          <Field label="Số hàng"><input className="input" inputMode="numeric" value={rows} onChange={(e) => setRows(num(e.target.value, 20))} /></Field>
          <Field label="Số cột"><input className="input" inputMode="numeric" value={cols} onChange={(e) => setCols(num(e.target.value, 6))} /></Field>
        </div>
        <p className="text-sm text-slate-600">Bấm ô để thêm hoặc bỏ ghế. Hàng đầu là phía đầu xe. <b>{inside.length}</b> chỗ.</p>
        <div className="flex flex-wrap justify-center gap-4 overflow-x-auto">
          {Array.from({ length: floors }, (_, fi) => (
            <div key={fi} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
              {floors > 1 && <div className="mb-1.5 text-center text-xs font-medium text-slate-500">Tầng {fi === 0 ? "dưới" : "trên"}</div>}
              <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, 2.75rem)` }}>
                {Array.from({ length: rows * cols }, (_, i) => {
                  const k = key(fi + 1, Math.floor(i / cols), i % cols);
                  const on = codes.has(k);
                  return (
                    <button key={k} type="button" onClick={() => toggle(k)} aria-pressed={on} aria-label={on ? `Ghế ${codes.get(k)}, bấm để bỏ` : "Ô trống, bấm để thêm ghế"}
                      className={`h-10 rounded-lg border text-xs font-semibold ${on ? "border-brand-500 bg-white text-brand-800" : "border-dashed border-slate-300 text-slate-300 hover:border-brand-500"}`}>
                      {codes.get(k) ?? "+"}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {layout && <p className="text-xs text-slate-500">Đổi ghế làm mã ghế đánh lại. Nếu chuyến sắp chạy dùng sơ đồ này đã bán vé, hệ thống không cho sửa: hãy tạo sơ đồ mới.</p>}
        <div className="flex flex-wrap justify-between gap-2">
          {layout ? <button type="button" className="btn-danger" onClick={() => window.confirm(`Xóa sơ đồ ${layout.name}?`) && remove.mutate(undefined, { onSuccess: onClose })}>Xóa sơ đồ</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>Đóng</button>
            <button className="btn-primary" disabled={save.isPending || !inside.length}>{save.isPending ? "Đang lưu…" : "Lưu sơ đồ"}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
