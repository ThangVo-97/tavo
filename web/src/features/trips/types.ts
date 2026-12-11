import type { Salutation } from "../../lib/format";

export type TripStatus = "SCHEDULED" | "BOARDING" | "DEPARTED" | "ARRIVED" | "CANCELLED";
export type BookingStatus = "HOLD" | "BOOKED" | "PAID" | "CANCELLED";
export type Stop = { id: number; name: string; offsetMinutes: number };

export type Trip = {
  id: number; date: string; departTime: string; arriveTime: string; departAt: string; arriveAt: string;
  status: TripStatus; price: number; note: string | null; scheduled: boolean;
  route: { id: number; name: string; stops: Stop[] };
  layout: { id: number; name: string; seatCount: number };
  vehicle: { id: number; plate: string; layoutId: number } | null;
  crew: { userId: number; name: string; phone: string; role: "DRIVER" | "ASSISTANT" }[];
  seats: { total: number; sold: number; boarded: number; held: number; unpaid: number };
  revenue: number;
  parcels: { count: number; pieces: number; waiting: number; delivered: number };
  warnings: string[];
};

export type SeatTicket = {
  id: number; bookingId: number; code: string; name: string; salutation: Salutation | null; phone: string; status: BookingStatus; channel: Channel;
  holdUntil: string | null; pickup: string | null; note: string | null; boarded: boolean; noShow: boolean; price: number; partner: string | null;
};
export type SeatMapData = {
  layout: { id: number; name: string; floors: number; rows: number; cols: number };
  seats: { code: string; floor: number; row: number; col: number; ticket: SeatTicket | null }[];
};

export type Booking = {
  id: number; code: string; name: string; salutation: Salutation | null; phone: string; note: string | null; channel: Channel; status: BookingStatus;
  partner: { id: number; name: string } | null; commission: number;
  holdUntil: string | null; total: number; paidAmount: number; refunded: number; payMethod: "CASH" | "TRANSFER" | null;
  paidAt: string | null; collectedBy: string | null; createdBy: string | null; createdAt: string;
  pickup: { id: number; name: string } | null; dropoff: { id: number; name: string } | null;
  seats: { ticketId: number; code: string; price: number; boarded: boolean; noShow: boolean }[]; cancelledSeats: string[];
  trip: { id: number; label: string; date: string; departTime: string; route: string; status: TripStatus };
};

export const STATUS_LABEL: Record<TripStatus, string> = { SCHEDULED: "Chờ chạy", BOARDING: "Đang đón khách", DEPARTED: "Đã xuất bến", ARRIVED: "Đã tới nơi", CANCELLED: "Đã hủy" };
export const STATUS_TONE: Record<TripStatus, string> = {
  SCHEDULED: "bg-slate-100 text-slate-700", BOARDING: "bg-accent-100 text-accent-800", DEPARTED: "bg-sky-100 text-sky-800", ARRIVED: "bg-ok-50 text-ok-800", CANCELLED: "bg-red-50 text-red-700",
};
export const BOOKING_LABEL: Record<BookingStatus, string> = { HOLD: "Giữ chỗ online", BOOKED: "Chưa thu tiền", PAID: "Đã thu tiền", CANCELLED: "Đã hủy" };
export const BOOKING_TONE: Record<BookingStatus, string> = { HOLD: "bg-accent-100 text-accent-800", BOOKED: "bg-sky-100 text-sky-800", PAID: "bg-ok-50 text-ok-800", CANCELLED: "bg-red-50 text-red-700" };
export type Channel = "COUNTER" | "PHONE" | "ONLINE" | "PARTNER" | "ONBOARD";
export const CHANNEL_LABEL = { COUNTER: "Tại quầy", PHONE: "Qua điện thoại", ONLINE: "Online", PARTNER: "Qua cộng tác viên", ONBOARD: "Tài xế bán dọc đường" } as const;
