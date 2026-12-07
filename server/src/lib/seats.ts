/** Sơ đồ ghế: mỗi ghế có mã, tầng (từ 1), hàng, cột (từ 0). Mã đánh theo thứ tự đọc: A01, A02… (tầng 2 là B01…). */
export type Seat = { code: string; floor: number; row: number; col: number };
export type Cell = { floor: number; row: number; col: number };

/** Đánh mã cho các ô có ghế, theo tầng → hàng → cột. Một tầng thì không có chữ tầng: 01, 02… */
export function buildSeats(floors: number, cells: Cell[]): Seat[] {
  const sorted = [...cells].sort((a, b) => a.floor - b.floor || a.row - b.row || a.col - b.col);
  const count = new Map<number, number>();
  return sorted.map((c) => {
    const n = (count.get(c.floor) ?? 0) + 1;
    count.set(c.floor, n);
    const prefix = floors > 1 ? String.fromCharCode(64 + c.floor) : "";
    return { ...c, code: `${prefix}${String(n).padStart(2, "0")}` };
  });
}

/** Kiểm tra ô nằm trong khung, không trùng. Trả câu lỗi hoặc null. */
export function cellsProblem(floors: number, rows: number, cols: number, cells: Cell[]): string | null {
  if (cells.length === 0) return "Sơ đồ phải có ít nhất 1 ghế";
  const seen = new Set<string>();
  for (const c of cells) {
    if (c.floor < 1 || c.floor > floors || c.row < 0 || c.row >= rows || c.col < 0 || c.col >= cols) return "Có ghế nằm ngoài khung sơ đồ";
    const k = `${c.floor}-${c.row}-${c.col}`;
    if (seen.has(k)) return "Có hai ghế trùng một ô";
    seen.add(k);
  }
  return null;
}

const grid = (floors: number, rows: number, cols: number, keep: (row: number, col: number) => boolean): Cell[] => {
  const out: Cell[] = [];
  for (let f = 1; f <= floors; f++) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (keep(r, c)) out.push({ floor: f, row: r, col: c });
  return out;
};

/** Mẫu sơ đồ hay gặp ở xe khách Việt Nam. Chủ xe chỉnh lại từng ô sau khi tạo. */
export const PRESETS = {
  sleeper40: { name: "Giường nằm 40 chỗ (2 tầng)", floors: 2, rows: 7, cols: 3, cells: () => grid(2, 7, 3, (r, c) => r < 6 || c !== 1) },
  sleeper34: { name: "Giường nằm 34 phòng (2 tầng)", floors: 2, rows: 6, cols: 3, cells: () => grid(2, 6, 3, (r, c) => r < 5 || c !== 1) },
  limo22: { name: "Limousine 22 phòng (2 tầng)", floors: 2, rows: 6, cols: 2, cells: () => grid(2, 6, 2, (r, c) => r < 5 || c === 0) },
  seat29: { name: "Ghế ngồi 29 chỗ", floors: 1, rows: 7, cols: 5, cells: () => grid(1, 7, 5, (r, c) => r === 6 || c !== 2) },
  seat45: { name: "Ghế ngồi 45 chỗ", floors: 1, rows: 11, cols: 5, cells: () => grid(1, 11, 5, (r, c) => r === 10 || c !== 2) },
  limo9: { name: "Limousine 9 chỗ", floors: 1, rows: 4, cols: 3, cells: () => grid(1, 4, 3, (r, c) => r === 3 || c !== 1) },
} as const;
export type PresetKey = keyof typeof PRESETS;
