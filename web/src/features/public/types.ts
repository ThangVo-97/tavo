export type PublicRoute = { id: number; name: string; durationMinutes: number; stops: { id: number; name: string; offsetMinutes: number }[]; departTimes: string[]; fromPrice: number | null };
export type PublicPhoto = { id: number; url: string; width: number; height: number };
export type OrgInfo = { name: string; phone: string | null; address: string | null; maxAheadDays: number; holdMinutes: number; photos: PublicPhoto[]; routes: PublicRoute[] };
export type PublicTrip = { id: number; departTime: string; arriveTime: string; arriveDate: string; price: number; layout: string; free: number };
export type PublicSeats = {
  trip: { id: number; route: string; date: string; departTime: string; price: number; holdMinutes: number };
  stops: { id: number; name: string; time: string }[];
  layout: { name: string; floors: number; rows: number; cols: number };
  seats: { code: string; floor: number; row: number; col: number; taken: boolean }[];
};
export type PublicTicket = {
  code: string; name: string; phone: string; status: "HOLD" | "BOOKED" | "PAID" | "CANCELLED"; holdUntil: string | null; total: number; paidAmount: number; seats: string[];
  pickup: { name: string; time: string } | null; dropoff: string | null;
  trip: { route: string; date: string; departTime: string; plate: string | null; status: string };
  org: { name: string; phone: string | null };
  payment: { bank: string; account: string; accountName: string | null; amount: number; memo: string; qr: string } | null;
};
