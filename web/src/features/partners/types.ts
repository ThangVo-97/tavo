import type { Salutation } from "../../lib/format";
import type { BookingStatus, TripStatus } from "../trips/types";

/** Số liệu hoa hồng: đã tính (vé đã thu tiền), chờ thu (vé chưa thu), đã trả, còn nợ CTV. */
export type PartnerMoney = { seats: number; earned: number; pending: number; paidOut: number; owed: number };

export type Partner = PartnerMoney & {
  id: number; name: string; phone: string; commission: number; note: string | null; active: boolean;
  account: { phone: string; active: boolean } | null;
};

export type PartnerBooking = {
  id: number; code: string; name: string; salutation: Salutation | null; phone: string; status: BookingStatus; total: number; createdAt: string; seats: string[]; commission: number;
  trip: { label: string; date: string; departTime: string; route: string; status: TripStatus };
  canCancel?: boolean;
};

export type PartnerDetail = Partner & {
  bookings: PartnerBooking[];
  payouts: { id: number; amount: number; note: string | null; paidAt: string; by: string | null }[];
};

export type PartnerOption = { id: number; name: string; phone: string; commission: number };
