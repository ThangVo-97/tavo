import type { SeatLayout, User, Vehicle } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { buildSeats, cellsProblem, PRESETS, type PresetKey, type Seat } from "../lib/seats.js";
import { dateSchema, dateStr, daysFromToday, dbDate } from "../lib/time.js";

// ---------- sơ đồ ghế ----------

const cell = z.object({ floor: z.number().int(), row: z.number().int(), col: z.number().int() });
export const layoutInput = z.object({
  name: z.string().trim().min(2, "Nhập tên sơ đồ").max(60),
  floors: z.number().int().min(1).max(2),
  rows: z.number().int().min(1).max(20),
  cols: z.number().int().min(1).max(6),
  cells: z.array(cell).max(80),
});
export const presetInput = z.object({ preset: z.enum(Object.keys(PRESETS) as [PresetKey, ...PresetKey[]]) });

export const seatsOf = (l: SeatLayout) => l.seats as unknown as Seat[];
const layoutView = (l: SeatLayout & { _count?: { vehicles: number } }) => ({
  id: l.id, name: l.name, floors: l.floors, rows: l.rows, cols: l.cols, seats: seatsOf(l), seatCount: seatsOf(l).length, vehicles: l._count?.vehicles ?? 0,
});

export async function layouts(orgId: number) {
  const ls = await prisma.seatLayout.findMany({ where: { orgId }, include: { _count: { select: { vehicles: true } } }, orderBy: { name: "asc" } });
  return { layouts: ls.map(layoutView), presets: Object.entries(PRESETS).map(([key, p]) => ({ key, name: p.name })) };
}

export async function createLayout(actor: User, input: z.infer<typeof layoutInput> | z.infer<typeof presetInput>) {
  const data = "preset" in input
    ? (() => { const p = PRESETS[input.preset]; return { name: p.name, floors: p.floors, rows: p.rows, cols: p.cols, cells: p.cells() }; })()
    : input;
  const problem = cellsProblem(data.floors, data.rows, data.cols, data.cells);
  if (problem) throw new HttpError(400, problem);
  const l = await prisma.seatLayout.create({
    data: { orgId: actor.orgId, name: data.name, floors: data.floors, rows: data.rows, cols: data.cols, seats: buildSeats(data.floors, data.cells) },
  });
  await audit(actor.orgId, actor.id, "layout.create", `Thêm sơ đồ ${l.name} (${seatsOf(l).length} chỗ)`);
  return layoutView(l);
}

/** Đổi sơ đồ làm mã ghế đánh lại: không cho đổi khi chuyến sắp chạy dùng sơ đồ này đã bán vé. */
export async function updateLayout(actor: User, id: number, input: z.infer<typeof layoutInput>) {
  const l = await prisma.seatLayout.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  const problem = cellsProblem(input.floors, input.rows, input.cols, input.cells);
  if (problem) throw new HttpError(400, problem);
  const seats = buildSeats(input.floors, input.cells);
  const changed = JSON.stringify(seats) !== JSON.stringify(seatsOf(l));
  if (changed) {
    const sold = await prisma.ticket.count({ where: { active: true, trip: { layoutId: id, departAt: { gte: new Date() } } } });
    if (sold) throw new HttpError(400, `Đã bán ${sold} vé trên các chuyến sắp chạy dùng sơ đồ này. Hãy tạo sơ đồ mới thay vì sửa.`);
  }
  const after = await prisma.seatLayout.update({ where: { id }, data: { name: input.name, floors: input.floors, rows: input.rows, cols: input.cols, seats } });
  await audit(actor.orgId, actor.id, "layout.update", `Sửa sơ đồ ${after.name}`);
  return layoutView(after);
}

export async function removeLayout(actor: User, id: number) {
  const l = await prisma.seatLayout.findFirstOrThrow({ where: { id, orgId: actor.orgId }, include: { _count: { select: { vehicles: true, schedules: true, trips: true } } } });
  if (l._count.vehicles || l._count.schedules || l._count.trips) throw new HttpError(400, "Sơ đồ đang dùng cho xe, lịch chạy hoặc chuyến, không xóa được");
  await prisma.seatLayout.delete({ where: { id } });
  await audit(actor.orgId, actor.id, "layout.remove", `Xóa sơ đồ ${l.name}`);
  return { ok: true };
}

// ---------- xe ----------

export const vehicleInput = z.object({
  plate: z.string().trim().toUpperCase().min(5, "Nhập biển số").max(15),
  layoutId: z.number().int(),
  status: z.enum(["ACTIVE", "MAINTENANCE", "RETIRED"]).default("ACTIVE"),
  registrationExpiry: dateSchema.nullish(),
  insuranceExpiry: dateSchema.nullish(),
  badgeExpiry: dateSchema.nullish(),
  odometer: z.number().int().min(0).nullish(),
  note: z.string().trim().max(300).nullish(),
});
export const vehiclePatch = vehicleInput.partial();

/** Giấy tờ còn dưới chừng này ngày thì nhắc. */
export const DOC_WARN_DAYS = 30;
const DOCS = [["registrationExpiry", "Đăng kiểm"], ["insuranceExpiry", "Bảo hiểm"], ["badgeExpiry", "Phù hiệu"]] as const;

/** Giấy tờ xe hết hạn hoặc sắp hết hạn (so với ngày `on`). */
export function docWarnings(v: Vehicle, on?: string) {
  const out: { doc: string; date: string; days: number }[] = [];
  for (const [k, label] of DOCS) {
    const d = v[k];
    if (!d) continue;
    const days = daysFromToday(dateStr(d), on);
    if (days <= DOC_WARN_DAYS) out.push({ doc: label, date: dateStr(d), days });
  }
  return out;
}

const vehicleView = (v: Vehicle & { layout: SeatLayout }) => ({
  id: v.id, plate: v.plate, status: v.status, layoutId: v.layoutId, layoutName: v.layout.name, seatCount: seatsOf(v.layout).length,
  registrationExpiry: v.registrationExpiry ? dateStr(v.registrationExpiry) : null,
  insuranceExpiry: v.insuranceExpiry ? dateStr(v.insuranceExpiry) : null,
  badgeExpiry: v.badgeExpiry ? dateStr(v.badgeExpiry) : null,
  odometer: v.odometer, note: v.note, warnings: docWarnings(v),
});

export async function vehicles(orgId: number) {
  const vs = await prisma.vehicle.findMany({ where: { orgId }, include: { layout: true }, orderBy: [{ status: "asc" }, { plate: "asc" }] });
  return vs.map(vehicleView);
}

const dates = (i: z.infer<typeof vehiclePatch>) => Object.fromEntries(
  (["registrationExpiry", "insuranceExpiry", "badgeExpiry"] as const).filter((k) => i[k] !== undefined).map((k) => [k, i[k] ? dbDate(i[k]!) : null]),
);

async function assertLayout(orgId: number, id: number | undefined) {
  if (id !== undefined && !(await prisma.seatLayout.count({ where: { id, orgId } }))) throw new HttpError(400, "Không tìm thấy sơ đồ ghế");
}

export async function createVehicle(actor: User, input: z.infer<typeof vehicleInput>) {
  await assertLayout(actor.orgId, input.layoutId);
  if (await prisma.vehicle.count({ where: { orgId: actor.orgId, plate: input.plate } })) throw new HttpError(409, `Biển số ${input.plate} đã có`);
  const v = await prisma.vehicle.create({
    data: { orgId: actor.orgId, plate: input.plate, layoutId: input.layoutId, status: input.status, odometer: input.odometer ?? null, note: input.note ?? null, ...dates(input) },
    include: { layout: true },
  });
  await audit(actor.orgId, actor.id, "vehicle.create", `Thêm xe ${v.plate}`);
  return vehicleView(v);
}

export async function updateVehicle(actor: User, id: number, input: z.infer<typeof vehiclePatch>) {
  const before = await prisma.vehicle.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  await assertLayout(actor.orgId, input.layoutId);
  if (input.plate && input.plate !== before.plate && (await prisma.vehicle.count({ where: { orgId: actor.orgId, plate: input.plate } }))) throw new HttpError(409, `Biển số ${input.plate} đã có`);
  const v = await prisma.vehicle.update({
    where: { id },
    data: { plate: input.plate, layoutId: input.layoutId, status: input.status, odometer: input.odometer, note: input.note, ...dates(input) },
    include: { layout: true },
  });
  await audit(actor.orgId, actor.id, "vehicle.update", `Sửa xe ${v.plate}${input.status && input.status !== before.status ? ` (${input.status === "MAINTENANCE" ? "vào bảo dưỡng" : input.status === "RETIRED" ? "ngừng chạy" : "chạy lại"})` : ""}`);
  return vehicleView(v);
}

/** Xe đã chạy chuyến thì không xóa, chuyển sang Ngừng chạy. */
export async function removeVehicle(actor: User, id: number) {
  const v = await prisma.vehicle.findFirstOrThrow({ where: { id, orgId: actor.orgId }, include: { _count: { select: { trips: true, expenses: true } } } });
  if (v._count.trips || v._count.expenses) throw new HttpError(400, "Xe đã có chuyến hoặc chi phí. Chuyển trạng thái sang Ngừng chạy thay vì xóa.");
  await prisma.vehicle.delete({ where: { id } });
  await audit(actor.orgId, actor.id, "vehicle.remove", `Xóa xe ${v.plate}`);
  return { ok: true };
}
