import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useToast } from "../../components/ui";
import type { Booking, SeatMapData, Trip, TripStatus } from "./types";

/** Chuyến trong ngày. Tài xế đổi trạng thái, báo sự cố trên máy khác: tải lại mỗi 10 giây để văn phòng thấy gần như ngay. */
export function useBoard(date: string) {
  return useQuery({ queryKey: ["trips", date], queryFn: () => api.get<{ date: string; trips: Trip[] }>(`/admin/trips?date=${date}`), enabled: !!date, refetchInterval: 10_000 });
}
export function useSeatMap(tripId: number | null) {
  return useQuery({ queryKey: ["seats", tripId], queryFn: () => api.get<SeatMapData>(`/admin/trips/${tripId}/seats`), enabled: !!tripId, refetchInterval: 15_000 });
}
export function useTripBookings(tripId: number | null) {
  return useQuery({ queryKey: ["tripBookings", tripId], queryFn: () => api.get<Booking[]>(`/admin/trips/${tripId}/bookings`), enabled: !!tripId });
}
export function useBooking(id: number | null) {
  return useQuery({ queryKey: ["booking", id], queryFn: () => api.get<Booking>(`/admin/bookings/${id}`), enabled: !!id });
}

/** Mọi thao tác vé / chuyến làm thay đổi sơ đồ ghế, bảng điều xe, tổng quan: làm mới cả nhóm. */
export function useTicketAction<B>(fn: (b: B) => Promise<unknown>, ok?: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const k of ["trips", "seats", "tripBookings", "booking", "dashboard", "searchBookings", "holds", "availability", "busy"]) qc.invalidateQueries({ queryKey: [k] });
      if (ok) toast(ok);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
}

export const useTripStatus = () =>
  useTicketAction(({ id, status }: { id: number; status: TripStatus }) => api.post(`/admin/trips/${id}/status`, { status }), "Đã cập nhật trạng thái chuyến");
