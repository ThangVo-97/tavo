/*
 * Service worker của Tavo: chỉ nhận thông báo đẩy, không lưu đệm trang (luôn tải bản mới từ máy chủ).
 * push: hiện thông báo của hệ điều hành, báo các tab đang mở để chuông cập nhật ngay.
 * notificationclick: mở (hoặc chuyển tới) trang của thông báo.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Tavo", body: e.data ? e.data.text() : "" }; }
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of tabs) c.postMessage({ type: "notification" });
    await self.registration.showNotification(d.title || "Tavo", {
      body: d.body || "", tag: d.tag, renotify: !!d.tag, data: { link: d.link || "/" },
      icon: "/icons/tavo-icon-192.png", badge: "/icons/tavo-icon-192.png", lang: "vi",
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.link || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin);
    if (tab) {
      await tab.focus();
      tab.postMessage({ type: "open", link: e.notification.data?.link || "/" });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
