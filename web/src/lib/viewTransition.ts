/**
 * Chuyển trang có hiệu ứng (View Transitions của trình duyệt): ảnh trang cũ mờ đi, trang mới trồi lên, menu bên đứng yên.
 * React Router đổi trang trong startTransition nên không dùng flushSync được: hiệu ứng chờ tới khi trang mới đã vào DOM
 * (Shell gọi `pageReady()` trong useLayoutEffect khi đường dẫn đổi). Trình duyệt chưa hỗ trợ, hoặc người dùng tắt chuyển động,
 * thì chuyển trang như thường.
 */
type VTDocument = Document & { startViewTransition?: (update: () => Promise<void>) => { finished: Promise<void> } };

let ready: (() => void) | null = null;
let running = false;

/** Đang chạy hiệu ứng chuyển trang: trang mới không tự chạy hiệu ứng hiện lên của nó nữa. */
export const pageTransitionRunning = () => running;

export function pageTransition(go: () => void) {
  const d = document as VTDocument;
  if (!d.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
  running = true;
  const t = d.startViewTransition(() => new Promise<void>((res) => {
    ready = res;
    go();
    setTimeout(pageReady, 1000); // phòng khi đường dẫn không đổi
  }));
  t.finished.finally(() => { running = false; });
}

/** Trang mới đã vào DOM: cho hiệu ứng chạy. */
export function pageReady() {
  ready?.();
  ready = null;
}
