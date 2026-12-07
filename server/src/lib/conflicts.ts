/** Chuyến cần kiểm tra trùng: khoảng thời gian chạy, xe, tài xế / phụ xe. */
export type Slot = { id: number; departAt: Date; arriveAt: Date; vehicleId: number | null; crewIds: number[]; label: string };

/** Xe quay đầu cần ít nhất chừng này phút sau khi tới bến mới chạy chuyến khác. */
export const TURNAROUND_MIN = 30;

const overlaps = (a: Slot, b: Slot) =>
  a.departAt.getTime() < b.arriveAt.getTime() + TURNAROUND_MIN * 60_000 && b.departAt.getTime() < a.arriveAt.getTime() + TURNAROUND_MIN * 60_000;

/**
 * Tìm xe hoặc người bị xếp vào hai chuyến chồng giờ (tính cả thời gian quay đầu).
 * Trả về id chuyến → các câu cảnh báo, chỉ cho chuyến trong `ids`.
 */
export function findConflicts(slots: Slot[], ids: Set<number>, names: Map<number, string>, plates: Map<number, string>) {
  const out = new Map<number, string[]>();
  const add = (id: number, msg: string) => {
    if (!ids.has(id)) return;
    const l = out.get(id) ?? [];
    if (!l.includes(msg)) l.push(msg);
    out.set(id, l);
  };
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i], b = slots[j];
      if (!overlaps(a, b)) continue;
      if (a.vehicleId && a.vehicleId === b.vehicleId) {
        const p = plates.get(a.vehicleId) ?? "Xe";
        add(a.id, `${p} trùng giờ với chuyến ${b.label}`);
        add(b.id, `${p} trùng giờ với chuyến ${a.label}`);
      }
      for (const u of a.crewIds) {
        if (!b.crewIds.includes(u)) continue;
        const n = names.get(u) ?? "Nhân viên";
        add(a.id, `${n} trùng giờ với chuyến ${b.label}`);
        add(b.id, `${n} trùng giờ với chuyến ${a.label}`);
      }
    }
  }
  return out;
}
