import { useEffect, useRef, type RefObject } from "react";
import { syncEngine } from "../../engine/SyncEngine";
import { useAppStore } from "../../store/useAppStore";
import { findHoveredNote, type SheetNoteBox } from "../../utils/sheetNoteLabels";

/**
 * Click (or tap) a note to hear it.
 *
 * Plays exactly the notehead under the pointer, using the note positions we
 * collect after each render. (alphaTab's own beat click picked a whole beat,
 * often from the other staff when both staves line up, so some notes played
 * the wrong pitches or none.)
 * - Mouse: on mousedown.
 * - Finger or Pencil: on touchend, if it didn't move (a scroll stays silent).
 *   iOS only lets a page wake its sleeping audio inside a touchend (or the
 *   click after it); it doesn't reliably send a mousedown after a tap, and
 *   a pointerup doesn't count, which left notes silent on the iPad.
 *   A Pencil tap on a note also opens the finger picker (SheetPencilTools).
 * - A pen elsewhere (no touch events, e.g. a drawing tablet): on mousedown.
 */
export function useHearNotes(
  noteBoxes: SheetNoteBox[],
  surfaceRef: RefObject<HTMLElement | null>,
  hostRef: RefObject<HTMLElement | null>
) {
  const noteBoxesRef = useRef(noteBoxes);
  useEffect(() => {
    noteBoxesRef.current = noteBoxes;
  }, [noteBoxes]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const hear = (target: EventTarget | null, clientX: number, clientY: number) => {
      if ((target as Element | null)?.closest?.("[data-sheet-control]")) return;
      if (useAppStore.getState().inkMode) return; // drawing, not listening
      const host = hostRef.current?.getBoundingClientRect();
      if (!host) return;
      const box = findHoveredNote(noteBoxesRef.current, clientX - host.left, clientY - host.top);
      if (!box) return;
      // Just to hear it: not counted as playing along (accuracy, tests, wait mode)
      void syncEngine.playMidi(box.midi, 80, { audition: true });
      setTimeout(() => syncEngine.stopMidi(box.midi), 500);
    };
    let lastPointer = "mouse";
    let lastTouchPlay = -Infinity;
    let touch: { id: number; x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      lastPointer = e.pointerType;
    };
    const onMouseDown = (e: MouseEvent) => {
      // After a touch, iOS may also send a mousedown: the touchend already played it
      if (e.button !== 0 || lastPointer === "touch") return;
      if (performance.now() - lastTouchPlay < 1000) return;
      hear(e.target, e.clientX, e.clientY);
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches.length === 1 ? e.touches[0] : null;
      touch = t ? { id: t.identifier, x: t.clientX, y: t.clientY } : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const start = touch;
      touch = null;
      if (!start) return;
      const t = [...e.changedTouches].find((c) => c.identifier === start.id);
      if (!t || Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) return;
      lastTouchPlay = performance.now();
      hear(e.target, t.clientX, t.clientY);
    };
    const onTouchCancel = () => {
      touch = null;
    };
    surface.addEventListener("pointerdown", onPointerDown, true);
    surface.addEventListener("mousedown", onMouseDown);
    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchend", onTouchEnd);
    surface.addEventListener("touchcancel", onTouchCancel);
    return () => {
      surface.removeEventListener("pointerdown", onPointerDown, true);
      surface.removeEventListener("mousedown", onMouseDown);
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [surfaceRef, hostRef]);
}
