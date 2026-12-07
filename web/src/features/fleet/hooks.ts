import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useToast } from "../../components/ui";
import type { Layout, Staff, Vehicle } from "./types";

export const useLayouts = () => useQuery({ queryKey: ["layouts"], queryFn: () => api.get<{ layouts: Layout[]; presets: { key: string; name: string }[] }>("/admin/layouts") });
export const useVehicles = () => useQuery({ queryKey: ["vehicles"], queryFn: () => api.get<Vehicle[]>("/admin/vehicles") });
export const useCrew = () => useQuery({ queryKey: ["crew"], queryFn: () => api.get<Staff[]>("/admin/crew") });

/** Thao tác ghi ở mục Xe / Tuyến / Nhân viên: làm mới các danh sách liên quan, báo lỗi bằng toast. */
export function useSave<B>(fn: (b: B) => Promise<unknown>, keys: string[], ok = "Đã lưu") {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const k of [...keys, "trips", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
      toast(ok);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
}
