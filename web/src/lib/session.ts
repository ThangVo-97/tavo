import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, ApiError, isNarrow, PHONE_QUERY, type Me, type Perm } from "./api";

/** Màn hình đang hẹp kiểu điện thoại dọc; đổi ngay khi xoay máy hay kéo cửa sổ. */
export function useNarrow() {
  return useSyncExternalStore((cb) => {
    const mq = window.matchMedia(PHONE_QUERY);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  }, isNarrow, () => false);
}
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
