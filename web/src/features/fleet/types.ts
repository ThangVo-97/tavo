export type Seat = { code: string; floor: number; row: number; col: number };
export type Layout = { id: number; name: string; floors: number; rows: number; cols: number; seats: Seat[]; seatCount: number; vehicles: number };
export type VehicleStatus = "ACTIVE" | "MAINTENANCE" | "RETIRED";
export type Vehicle = {
  id: number; plate: string; status: VehicleStatus; layoutId: number; layoutName: string; seatCount: number;
  registrationExpiry: string | null; insuranceExpiry: string | null; badgeExpiry: string | null; odometer: number | null; note: string | null;
  warnings: { doc: string; date: string; days: number }[];
};
export type Staff = {
  id: number; name: string; phone: string; role: "OWNER" | "DISPATCHER" | "AGENT" | "ACCOUNTANT" | "DRIVER" | "ASSISTANT"; roleLabel: string; active: boolean;
  licenseNo: string | null; licenseClass: string | null; licenseExpiry: string | null; tripPay: number;
};
export const VEHICLE_STATUS: Record<VehicleStatus, string> = { ACTIVE: "Đang chạy", MAINTENANCE: "Bảo dưỡng", RETIRED: "Ngừng chạy" };
