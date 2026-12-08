import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { Partner, PartnerDetail, PartnerOption } from "./types";

export const usePartners = () => useQuery({ queryKey: ["partners"], queryFn: () => api.get<Partner[]>("/admin/partners") });
export const usePartner = (id: number | null) =>
  useQuery({ queryKey: ["partners", id], queryFn: () => api.get<PartnerDetail>(`/admin/partners/${id}`), enabled: !!id });
/** CTV đang hợp tác, để chọn khi bán vé. Chỉ tải khi cần. */
export const usePartnerOptions = (enabled: boolean) =>
  useQuery({ queryKey: ["partnerOptions"], queryFn: () => api.get<PartnerOption[]>("/admin/partners/options"), enabled, staleTime: 60_000 });
