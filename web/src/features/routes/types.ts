import type { Stop } from "../trips/types";

export type Schedule = {
  id: number; departTime: string; weekdays: number[]; price: number; active: boolean;
  layoutId: number; layoutName: string; vehicleId: number | null; plate: string | null; driverId: number | null; driverName: string | null;
  /** chuyến sắp tới của lịch không gắn cố định xe: đã xếp xe, tài xế nào */
  next: { date: string; plate: string | null; driverName: string | null } | null;
};
export type Route = { id: number; name: string; durationMinutes: number; active: boolean; stops: Stop[]; schedules: Schedule[] };
