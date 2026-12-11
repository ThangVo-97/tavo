import { useLayoutEffect, useRef } from "react";

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bong bóng đánh dấu mục đang chọn. Bấm mục khác thì bong bóng nhảy qua: nhấc lên, giãn dài theo hướng đi,
 * tới nơi thì đáp xuống và nảy về tròn như giọt nước.
 */
export function Bubble({ pos, size, axis, className }: { pos: number | null; size: number; axis: "x" | "y"; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || pos === null) return;
    const t = (p: number, along = 1, across = 1) =>
      axis === "x" ? `translateX(${p}px) scale(${along}, ${across})` : `translateY(${p}px) scale(${across}, ${along})`;
    if (prev.current === pos) return;
    // đang trượt dở mà đổi đích: đi tiếp từ chỗ đang thấy, không nhảy về
    let from = prev.current;
    if (from !== null && el.getAnimations().length) {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      from = axis === "x" ? m.e : m.f;
      el.getAnimations().forEach((a) => a.cancel());
    }
    prev.current = pos;
    el.style.transform = t(pos);
    if (from === null || Math.abs(from - pos) < 1 || reduceMotion()) return;
    const k = Math.min(0.5, Math.abs(pos - from) / (size * 3)); // đi càng xa càng giãn
    el.animate([
      { transform: t(from), filter: "brightness(1)" },
      { transform: t(from + (pos - from) * 0.12, 1.06, 1.06), filter: "brightness(1.25)", offset: 0.12 }, // nhấc lên
      { transform: t(from + (pos - from) * 0.6, 1.04 + k, 1.04 - k * 0.4), filter: "brightness(1.25)", offset: 0.48 }, // bay qua, giãn dài
      { transform: t(pos, 1 - k * 0.22, 1 + k * 0.14), filter: "brightness(1.05)", offset: 0.78 }, // đáp xuống, bẹt ra
      { transform: t(pos), filter: "brightness(1)" },
    ], { duration: 600, easing: "cubic-bezier(0.25, 0.9, 0.3, 1)" });
  }, [pos, size, axis]);
  return (
    <span ref={ref} aria-hidden className={`pointer-events-none absolute top-0 left-0 transition-opacity duration-300 ${pos === null ? "opacity-0" : "opacity-100"}`}
      style={axis === "x" ? { width: size, height: "100%" } : { height: size, width: "100%" }}>
      <span className={`block size-full ${className}`} />
    </span>
  );
}
