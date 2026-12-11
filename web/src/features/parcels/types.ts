import type { TripStatus } from "../trips/types";

export type ParcelStatus = "WAITING" | "LOADED" | "DELIVERED" | "CANCELLED";
export type ParcelPayer = "SENDER" | "RECEIVER";
type StopAt = { id: number; name: string; time: string; position: number };

export type Parcel = {
  id: number; code: string; description: string; pieces: number; note: string | null;
  sender: { name: string; phone: string }; receiver: { name: string; phone: string };
  from: StopAt | null; to: StopAt | null;
  fee: number; payer: ParcelPayer; status: ParcelStatus; paid: boolean; refunded: number; payMethod: "CASH" | "TRANSFER" | null;
  /** còn phải thu của người nhận khi giao */
  toCollect: number;
  collectedBy: string | null; createdBy: string | null; loadedAt: string | null; deliveredAt: string | null; createdAt: string;
  trip: { id: number; label: string; date: string; departTime: string; route: string; routeId: number; status: TripStatus; plate: string | null };
};

export const PARCEL_LABEL: Record<ParcelStatus, string> = { WAITING: "Chờ lên xe", LOADED: "Trên xe", DELIVERED: "Đã giao", CANCELLED: "Đã hủy" };
export const PARCEL_TONE: Record<ParcelStatus, string> = {
  WAITING: "bg-slate-100 text-slate-700", LOADED: "bg-sky-100 text-sky-800", DELIVERED: "bg-ok-50 text-ok-800", CANCELLED: "bg-red-50 text-red-700",
};
