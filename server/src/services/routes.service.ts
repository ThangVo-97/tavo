import type { User } from "@prisma/client";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { HttpError, prisma } from "../lib/db.js";
import { timeSchema, vnDate, dbDate } from "../lib/time.js";

// ---------- tuyến ----------

const stop = z.object({ id: z.number().int().optional(), name: z.string().trim().min(2, "Nhập tên điểm dừng").max(80), offsetMinutes: z.number().int().min(0).max(48 * 60) });
export const routeInput = z.object({
  name: z.string().trim().min(3, "Nhập tên tuyến").max(80),
  durationMinutes: z.number().int().min(10).max(48 * 60),
  active: z.boolean().default(true),
  stops: z.array(stop).min(2, "Tuyến cần ít nhất điểm đi và điểm đến").max(30),
});

function checkStops(stops: z.infer<typeof stop>[], duration: number) {
  if (stops[0].offsetMinutes !== 0) throw new HttpError(400, "Điểm đầu tiên là bến xuất phát, phải cách 0 phút");
  for (let i = 1; i < stops.length; i++) if (stops[i].offsetMinutes < stops[i - 1].offsetMinutes) throw new HttpError(400, `Điểm "${stops[i].name}" phải sau điểm trước đó`);
  if (stops[stops.length - 1].offsetMinutes > duration) throw new HttpError(400, "Điểm cuối không được muộn hơn thời gian chạy của tuyến");
}

export async function list(orgId: number) {
  const routes = await prisma.route.findMany({
    where: { orgId },
    include: {
      stops: { orderBy: { position: "asc" } },
      schedules: { orderBy: { departTime: "asc" }, include: { layout: { select: { name: true } }, vehicle: { select: { plate: true } }, driver: { select: { name: true } } } },
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return routes.map((r) => ({
    id: r.id, name: r.name, durationMinutes: r.durationMinutes, active: r.active,
    stops: r.stops.map((s) => ({ id: s.id, name: s.name, offsetMinutes: s.offsetMinutes })),
    schedules: r.schedules.map((s) => ({
      id: s.id, departTime: s.departTime, weekdays: s.weekdays, price: s.price, active: s.active,
      layoutId: s.layoutId, layoutName: s.layout.name, vehicleId: s.vehicleId, plate: s.vehicle?.plate ?? null, driverId: s.driverId, driverName: s.driver?.name ?? null,
    })),
  }));
}

export async function create(actor: User, input: z.infer<typeof routeInput>) {
  checkStops(input.stops, input.durationMinutes);
  const r = await prisma.route.create({
    data: {
      orgId: actor.orgId, name: input.name, durationMinutes: input.durationMinutes, active: input.active,
      stops: { create: input.stops.map((s, i) => ({ name: s.name, offsetMinutes: s.offsetMinutes, position: i })) },
    },
  });
  await audit(actor.orgId, actor.id, "route.create", `Thêm tuyến ${r.name}`);
  return { id: r.id };
}

/** Điểm dừng có id thì sửa tại chỗ (vé đã đặt vẫn giữ điểm đón), không còn trong danh sách thì xóa. */
export async function update(actor: User, id: number, input: z.infer<typeof routeInput>) {
  const r = await prisma.route.findFirstOrThrow({ where: { id, orgId: actor.orgId }, include: { stops: true } });
  checkStops(input.stops, input.durationMinutes);
  const keep = new Set(input.stops.filter((s) => s.id).map((s) => s.id!));
  for (const s of input.stops) if (s.id && !r.stops.some((x) => x.id === s.id)) throw new HttpError(400, "Điểm dừng không thuộc tuyến này");
  await prisma.$transaction(async (tx) => {
    await tx.route.update({ where: { id }, data: { name: input.name, durationMinutes: input.durationMinutes, active: input.active } });
    await tx.routeStop.deleteMany({ where: { routeId: id, id: { notIn: [...keep] } } });
    for (const [i, s] of input.stops.entries()) {
      if (s.id) await tx.routeStop.update({ where: { id: s.id }, data: { name: s.name, offsetMinutes: s.offsetMinutes, position: i } });
      else await tx.routeStop.create({ data: { routeId: id, name: s.name, offsetMinutes: s.offsetMinutes, position: i } });
    }
    await audit(actor.orgId, actor.id, "route.update", `Sửa tuyến ${input.name}`, tx);
  });
  return { ok: true };
}

// ---------- lịch chạy ----------

export const scheduleInput = z.object({
  routeId: z.number().int(),
  departTime: timeSchema,
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Chọn ít nhất một ngày chạy"),
  layoutId: z.number().int(),
  price: z.number().int().min(0).max(10_000_000),
  vehicleId: z.number().int().nullish(),
  driverId: z.number().int().nullish(),
  active: z.boolean().default(true),
});
export const schedulePatch = scheduleInput.omit({ routeId: true }).partial();

async function assertRefs(orgId: number, i: { routeId?: number; layoutId?: number; vehicleId?: number | null; driverId?: number | null }) {
  if (i.routeId !== undefined && !(await prisma.route.count({ where: { id: i.routeId, orgId } }))) throw new HttpError(400, "Không tìm thấy tuyến");
  if (i.layoutId !== undefined && !(await prisma.seatLayout.count({ where: { id: i.layoutId, orgId } }))) throw new HttpError(400, "Không tìm thấy sơ đồ ghế");
  if (i.vehicleId && !(await prisma.vehicle.count({ where: { id: i.vehicleId, orgId } }))) throw new HttpError(400, "Không tìm thấy xe");
  if (i.driverId && !(await prisma.user.count({ where: { id: i.driverId, orgId, roles: { has: "DRIVER" } } }))) throw new HttpError(400, "Không tìm thấy tài xế");
}

export async function createSchedule(actor: User, input: z.infer<typeof scheduleInput>) {
  await assertRefs(actor.orgId, input);
  const weekdays = [...new Set(input.weekdays)].sort();
  const s = await prisma.schedule.create({ data: { ...input, weekdays, vehicleId: input.vehicleId ?? null, driverId: input.driverId ?? null, orgId: actor.orgId }, include: { route: true } });
  await audit(actor.orgId, actor.id, "schedule.create", `Thêm lịch ${s.departTime} tuyến ${s.route.name}`);
  return { id: s.id };
}

/**
 * Sửa lịch chạy chỉ áp dụng cho chuyến tạo sau này. Chuyến chưa bán vé nào từ hôm nay trở đi được xóa để tạo lại theo lịch mới;
 * chuyến đã có vé giữ nguyên, điều hành sửa tay.
 */
export async function updateSchedule(actor: User, id: number, input: z.infer<typeof schedulePatch>) {
  const before = await prisma.schedule.findFirstOrThrow({ where: { id, orgId: actor.orgId }, include: { route: true } });
  await assertRefs(actor.orgId, input);
  const weekdays = input.weekdays ? [...new Set(input.weekdays)].sort() : undefined;
  const removed = await prisma.$transaction(async (tx) => {
    await tx.schedule.update({ where: { id }, data: { ...input, weekdays } });
    const { count } = await tx.trip.deleteMany({ where: { scheduleId: id, date: { gte: dbDate(vnDate()) }, status: "SCHEDULED", bookings: { none: {} }, expenses: { none: {} } } });
    await audit(actor.orgId, actor.id, "schedule.update", `Sửa lịch ${before.departTime} tuyến ${before.route.name}${input.active === false ? " (tạm ngừng)" : ""}`, tx);
    return count;
  });
  return { ok: true, refreshedTrips: removed };
}
