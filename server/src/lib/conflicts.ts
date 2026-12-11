/** Chuyến cần kiểm tra trùng: khoảng thời gian chạy, xe, tài xế / phụ xe. */
export type Slot = { id: number; departAt: Date; arriveAt: Date; vehicleId: number | null; crewIds: number[]; label: string };

/** Xe quay đầu cần ít nhất chừng này phút sau khi tới bến mới chạy chuyến khác. */
export const TURNAROUND_MIN = 30;

/** Hai khoảng chạy chồng nhau, tính cả thời gian quay đầu. */
export const overlaps = (a: Pick<Slot, "departAt" | "arriveAt">, b: Pick<Slot, "departAt" | "arriveAt">) =>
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

/** Giờ chạy cố định trong tuần: giờ xuất bến "HH:mm", các thứ chạy (1 = thứ Hai … 7 = Chủ nhật), số phút chạy. */
export type WeeklySlot = { departTime: string; weekdays: number[]; minutes: number };

/**
 * Hai giờ chạy cố định có lúc nào chồng nhau không (tính cả quay đầu), xét vòng tuần để chuyến đêm Chủ nhật
 * chạy sang thứ Hai vẫn bắt được. Trả về thứ đầu tiên của `a` bị chồng, không chồng thì null.
 */
export function weeklyClash(a: WeeklySlot, b: WeeklySlot): number | null {
  const WEEK = 7 * 1440;
  const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const runs = (s: WeeklySlot) => s.weekdays.map((d) => ({ d, start: (d - 1) * 1440 + at(s.departTime) }));
  for (const x of runs(a)) {
    for (const y of runs(b)) {
      // so cả tuần trước, tuần này, tuần sau của b
      for (const shift of [-WEEK, 0, WEEK]) {
        const ys = y.start + shift;
        if (x.start < ys + b.minutes + TURNAROUND_MIN && ys < x.start + a.minutes + TURNAROUND_MIN) return x.d;
      }
    }
  }
  return null;
}
