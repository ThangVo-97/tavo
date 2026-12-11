export type Category = "FUEL" | "TOLL" | "MAINTENANCE" | "REPAIR" | "SALARY" | "PARKING" | "INSURANCE" | "OTHER";
export const CATEGORY_LABEL: Record<Category, string> = {
  FUEL: "Nhiên liệu", TOLL: "Cầu đường", MAINTENANCE: "Bảo dưỡng", REPAIR: "Sửa chữa", SALARY: "Lương", PARKING: "Bến bãi", INSURANCE: "Bảo hiểm, đăng kiểm", OTHER: "Khác",
};
export type Expense = { id: number; date: string; category: Category; amount: number; note: string | null; vehicleId: number | null; plate: string | null; tripId: number | null; trip: string | null; createdBy: string | null };
type Money = { revenue: number; crewPay: number; expenses: number; profit: number; trips: number };
export type Report = {
  from: string; to: string;
  totals: { revenue: number; expenses: number; profit: number; trips: number; seats: number };
  trips: (Omit<Money, "trips"> & { id: number; label: string; date: string; status: string; route: string; plate: string | null; seats: number })[];
  byRoute: (Money & { name: string })[];
  byVehicle: (Money & { plate: string })[];
  byCategory: { key: string; label: string; amount: number }[];
  unpaid: { count: number; amount: number };
  collectors: { name: string; roles: string[]; method: "CASH" | "TRANSFER" | null; amount: number; bookings: number; parcels: number }[];
};
