import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useToast } from "../../components/ui";
import type { Parcel } from "./types";

/** Hàng gửi theo các chuyến trong ngày. Tài xế báo lên xe, giao hàng trên máy khác: tải lại mỗi 15 giây. */
export function useParcels(date: string) {
  return useQuery({ queryKey: ["parcels", date], queryFn: () => api.get<Parcel[]>(`/admin/parcels?date=${date}`), refetchInterval: 15_000 });
}
export function useParcelSearch(q: string) {
  return useQuery({ queryKey: ["parcels", "search", q], queryFn: () => api.get<Parcel[]>(`/admin/parcels/search?q=${encodeURIComponent(q)}`), enabled: q.length >= 3 });
}

/** Thao tác trên đơn hàng làm đổi bảng điều xe, tổng quan, app tài xế: làm mới cả nhóm. */
export function useParcelAction<B>(fn: (b: B) => Promise<unknown>, ok?: string | ((r: unknown) => string)) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      for (const k of ["parcels", "trips", "dashboard", "manifest", "driverTrips"]) qc.invalidateQueries({ queryKey: [k] });
      if (ok) toast(typeof ok === "string" ? ok : ok(r));
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
}
