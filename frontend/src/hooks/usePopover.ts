import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

/**
 * A menu or panel above the button that opens it. It closes on a click outside
 * and on Escape, which puts the focus back on the button. `place` is a fixed
 * position, so the box escapes the bottom bar, which clips; it lines up with
 * the button's left or right side.
 */
export function usePopover<T extends HTMLElement = HTMLDivElement>(side: "left" | "right") {
  /** Around the button and the box */
  const ref = useRef<T>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const open = place !== null;

  const close = useCallback(() => setPlace(null), []);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (open || !r) return close();
    const bottom = window.innerHeight - r.top + 8;
    setPlace({
      position: "fixed",
      bottom,
      maxHeight: `calc(100dvh - ${bottom + 8}px)`,
      overflowY: "auto",
      ...(side === "left"
        ? { left: Math.max(8, r.left) }
        : { right: Math.max(8, window.innerWidth - r.right) }),
    });
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  return { ref, open, place, toggle, close };
}
