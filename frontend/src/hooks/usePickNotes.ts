import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useScoreFix } from "../store/scoreFix";

export interface PickBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Further than this, a press is a drag */
const STILL = 10;

/**
 * Taps on the notes being fixed, on the sheet or falling, and the box dragged
 * around several of them. Points are in `hostRef`'s pixels. Returns the box while
 * it's drawn.
 */
export function usePickNotes(
  surfaceRef: RefObject<HTMLElement | null>,
  hostRef: RefObject<HTMLElement | null>,
  on: boolean,
  /** `more`: this one too, or not any more */
  onTap: (x: number, y: number, more: boolean) => void,
  onBox: (box: PickBox) => void
): PickBox | null {
  const several = useScoreFix((s) => s.several);
  const [box, setBox] = useState<PickBox | null>(null);
  const act = useRef({ onTap, onBox });
  useLayoutEffect(() => {
    act.current = { onTap, onBox };
  });

  // A finger draws the box instead of scrolling, and the score doesn't take the
  // drag as bars to play
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !on || !several) return;
    const before = surface.style.touchAction;
    surface.style.touchAction = "none";
    const keep = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-sheet-control]")) return;
      e.stopPropagation();
      if (e.type === "mousedown") e.preventDefault(); // nor the browser, as text to select
    };
    const starts = ["mousedown", "touchstart"] as const;
    for (const type of starts) surface.addEventListener(type, keep, true);
    return () => {
      surface.style.touchAction = before;
      for (const type of starts) surface.removeEventListener(type, keep, true);
    };
  }, [surfaceRef, on, several]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !on) return;
    // A tap acts on release, and only if it stayed put: a drag scrolls the score
    let press: { id: number; x: number; y: number; dragged: boolean } | null = null;
    const boxTo = (e: PointerEvent): PickBox | null => {
      const host = hostRef.current?.getBoundingClientRect();
      if (!press || !host) return null;
      return {
        x: Math.min(press.x, e.clientX) - host.left,
        y: Math.min(press.y, e.clientY) - host.top,
        w: Math.abs(e.clientX - press.x),
        h: Math.abs(e.clientY - press.y),
      };
    };
    const onDown = (e: PointerEvent) => {
      if (press) return; // a second finger
      const control = (e.target as Element | null)?.closest?.("[data-sheet-control]");
      if (control || e.button !== 0) return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false };
    };
    const onMove = (e: PointerEvent) => {
      if (press?.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) press.dragged = true;
      if (press.dragged && useScoreFix.getState().several) setBox(boxTo(e));
    };
    const onUp = (e: PointerEvent) => {
      if (press?.id !== e.pointerId) return;
      const around = boxTo(e);
      const { x, y, dragged } = press;
      press = null;
      setBox(null);
      const host = hostRef.current?.getBoundingClientRect();
      if (!host || !around) return;
      const s = useScoreFix.getState();
      if (!dragged) act.current.onTap(x - host.left, y - host.top, s.several || e.shiftKey);
      else if (s.several) act.current.onBox(around);
    };
    const onCancel = (e: PointerEvent) => {
      if (press?.id !== e.pointerId) return;
      press = null;
      setBox(null);
    };
    surface.addEventListener("pointerdown", onDown);
    // On the window: the drag may end outside
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      surface.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [surfaceRef, hostRef, on]);

  return on && several ? box : null;
}
