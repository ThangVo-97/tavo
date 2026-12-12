import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Me, type Perm } from "./api";
import { dropPush } from "../features/notifications/hooks";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<Me>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useCan() {
  const me = useMe().data;
  return (p: Perm) => !!me?.perms.includes(p);
}

/** Đăng xuất: về trang đăng nhập trước, rồi mới xóa dữ liệu (để trang đang mở không vẽ lại với người dùng rỗng). */
export function useLogout() {
  const qc = useQueryClient();
  const nav = useNavigate();
  return useMutation({
    // máy này thôi nhận thông báo của tài khoản vừa đăng xuất
    mutationFn: async () => { await dropPush(); return api.post("/auth/logout"); },
    onSuccess: () => {
      nav("/login", { replace: true });
      qc.setQueryData(["me"], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    },
  });
}
