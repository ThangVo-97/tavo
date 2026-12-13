import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";

export type Notice = { id: number; kind: string; title: string; body: string; link: string | null; read: boolean; at: string };
type Inbox = { unread: number; items: Notice[] };

/** Chuông: tải lại mỗi 30 giây; có thông báo đẩy tới (service worker báo) thì tải ngay. */
export function useNotifications() {
  const qc = useQueryClient();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const on = (e: MessageEvent) => e.data?.type === "notification" && qc.invalidateQueries({ queryKey: ["notifications"] });
    navigator.serviceWorker.addEventListener("message", on);
    return () => navigator.serviceWorker.removeEventListener("message", on);
  }, [qc]);
  return useQuery({ queryKey: ["notifications"], queryFn: () => api.get<Inbox>("/notifications"), refetchInterval: 30_000 });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: number[]) => api.post("/notifications/read", ids ? { ids } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Bấm vào thông báo đẩy khi app đang mở: service worker nhờ tab này mở trang. */
export function useOpenFromPush(map: (link: string) => string) {
  const nav = useNavigate();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const on = (e: MessageEvent) => { if (e.data?.type === "open") nav(map(e.data.link)); };
    navigator.serviceWorker.addEventListener("message", on);
    return () => navigator.serviceWorker.removeEventListener("message", on);
  }, [nav, map]);
}

// ---------- thông báo đẩy trên máy này ----------

/** unsupported: trình duyệt không hỗ trợ; ios-install: iPhone phải thêm vào màn hình chính trước; off / on / denied. */
export type PushState = "unsupported" | "ios-install" | "off" | "on" | "denied" | "no-server";

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Đăng ký thông báo đẩy hiện có của máy. Không chờ `serviceWorker.ready`: service worker đăng ký hỏng thì nó không bao giờ xong (đăng xuất bị treo). */
async function currentSub() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Service worker đã chạy, để đăng ký thông báo; quá 10 giây thì báo lỗi thay vì treo nút Bật. */
async function readyReg() {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register("/sw.js");
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, no) => setTimeout(() => no(new Error("Trình duyệt chưa sẵn sàng nhận thông báo. Tải lại trang rồi thử lại.")), 10_000)),
  ]);
}

/** Tắt thông báo đẩy của máy này (lúc đăng xuất: máy không còn nhận thông báo của tài khoản cũ). */
export async function dropPush() {
  if (!supported()) return;
  try {
    const sub = await currentSub();
    if (!sub) return;
    await api.post("/notifications/push/remove", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe();
  } catch { /* không có service worker: bỏ qua */ }
}

export function usePush() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      if (!supported()) return setState(isIos() && !standalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const { key } = await api.get<{ key: string | null }>("/notifications/push-key");
      if (!key) return live && setState("no-server");
      const sub = await currentSub();
      // đã bật: gửi lại để máy gắn với người đang đăng nhập (đổi tài khoản trên cùng máy)
      if (sub) await api.post("/notifications/push", sub.toJSON()).catch(() => {});
      if (live) setState(sub ? "on" : "off");
    })().catch(() => live && setState("unsupported"));
    return () => { live = false; };
  }, []);
  /** Xin quyền rồi đăng ký; trả về trạng thái sau cùng. */
  const enable = async (): Promise<PushState> => {
    setBusy(true);
    const done = (s: PushState) => { setState(s); return s; };
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return done(perm === "denied" ? "denied" : "off");
      const { key } = await api.get<{ key: string | null }>("/notifications/push-key");
      if (!key) return done("no-server");
      const reg = await readyReg();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }).catch(() => {
        // Chrome ẩn danh, trình duyệt không có dịch vụ đẩy…: lỗi tiếng Anh khó hiểu, báo lại cho dễ hiểu
        throw new Error("Trình duyệt này chưa bật được thông báo. Mở Tavo bằng trình duyệt thường (không ẩn danh) rồi thử lại.");
      });
      await api.post("/notifications/push", sub.toJSON());
      return done("on");
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    setBusy(true);
    try {
      await dropPush();
      setState("off");
    } finally {
      setBusy(false);
    }
  };
  return { state, busy, enable, disable };
}
