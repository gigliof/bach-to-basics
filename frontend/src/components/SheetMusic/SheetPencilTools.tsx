import { useEffect, useRef, useState, type RefObject } from "react";
import type { Finger } from "@bach-to-basics/shared";
import { useAppStore } from "../../store/useAppStore";
import { findHoveredNote, previewLabel, type SheetNoteBox } from "../../utils/sheetNoteLabels";
import {
  barsInLoop,
  findBarAt,
  findDocNote,
  loopForBars,
  type SheetBarBox,
} from "../../utils/sheetEditing";

const FINGERS: Finger[] = [1, 2, 3, 4, 5];
/** A first bar tap waits this long for the second one */
const PENDING_BAR_MS = 15_000;

/**
 * Editing from the sheet with the Apple Pencil. Finger touches keep scrolling
 * and the mouse keeps its usual behaviour; only the Pencil does this:
 *  - tap a notehead: pick its finger (1-5, or clear it)
 *  - tap a bar, then another (or the same one again): loop those bars
 * The current loop is shaded on the sheet for every input type.
 */
export function SheetPencilTools({
  boxes,
  bars,
  surfaceRef,
  hostRef,
  offsetX,
  offsetY,
  onPickerChange,
}: {
  boxes: SheetNoteBox[];
  bars: SheetBarBox[];
  /** Element that receives the pointer events (the sheet's wrapper) */
  surfaceRef: RefObject<HTMLElement | null>;
  /** alphaTab's host: boxes and bars are in its pixel space */
  hostRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
  onPickerChange?: (open: boolean) => void;
}) {
  const doc = useAppStore((s) => s.document);
  const loopStart = useAppStore((s) => s.loopStart);
  const loopEnd = useAppStore((s) => s.loopEnd);
  const settings = useAppStore((s) => s.settings);
  const setNoteFinger = useAppStore((s) => s.setNoteFinger);

  // Each remembers the layout it was made on: a new layout (resize, re-render,
  // another song) moves everything, so a stale one is simply dropped
  const [pickerState, setPicker] = useState<{
    box: SheetNoteBox;
    noteId: string;
    layout: SheetNoteBox[];
  } | null>(null);
  const [pendingState, setPendingBar] = useState<{
    bar: SheetBarBox;
    layout: SheetBarBox[];
  } | null>(null);
  const picker = pickerState?.layout === boxes ? pickerState : null;
  const pendingBar = pendingState?.layout === bars ? pendingState.bar : null;
  const pickerRef = useRef<HTMLDivElement>(null);
  // Latest values for the native listener, without re-binding it on every change
  const live = useRef({ boxes, bars, picker, pendingBar });
  useEffect(() => {
    live.current = { boxes, bars, picker, pendingBar };
  });

  useEffect(() => onPickerChange?.(picker !== null), [picker, onPickerChange]);

  useEffect(() => {
    if (!pendingBar) return;
    const t = setTimeout(() => setPendingBar(null), PENDING_BAR_MS);
    return () => clearTimeout(t);
  }, [pendingBar]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    // A Pencil tap acts on release, and only if the Pencil stayed put: a drag
    // (scrolling the score) or a cancelled touch does nothing
    let press: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const { picker } = live.current;
      if (picker && pickerRef.current?.contains(e.target as Node)) return; // a picker button
      if (e.pointerType !== "pen") {
        if (picker) setPicker(null);
        return;
      }
      press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      // The Pencil is ours on the sheet: keep alphaTab from treating it as a click
      e.stopPropagation();
    };
    const onCancel = () => {
      press = null;
    };
    const onUp = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      press = null;
      if (moved > 10) return;
      const { boxes, bars, pendingBar } = live.current;
      const host = hostRef.current?.getBoundingClientRect();
      const current = useAppStore.getState().document;
      if (!host || !current) return;
      const x = e.clientX - host.left;
      const y = e.clientY - host.top;

      const box = findHoveredNote(boxes, x, y);
      const note = box ? findDocNote(current.notes, box.midi, box.start, current.ppq) : null;
      if (box && note) {
        setPicker({ box, noteId: note.id, layout: boxes });
        setPendingBar(null);
        return;
      }
      setPicker(null);
      const bar = findBarAt(bars, x, y);
      if (!bar) return;
      if (!pendingBar) {
        setPendingBar({ bar, layout: bars });
      } else {
        const loop = loopForBars(pendingBar, bar, current.tempoMap ?? [], current.ppq ?? 480);
        if (loop.end > loop.start) useAppStore.getState().setLoopPoints(loop.start, loop.end);
        setPendingBar(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPicker(null);
      setPendingBar(null);
    };
    surface.addEventListener("pointerdown", onDown, true);
    surface.addEventListener("pointerup", onUp, true);
    surface.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("keydown", onKey);
    return () => {
      surface.removeEventListener("pointerdown", onDown, true);
      surface.removeEventListener("pointerup", onUp, true);
      surface.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [surfaceRef, hostRef]);

  const loopBars =
    doc && loopStart !== null && loopEnd !== null
      ? barsInLoop(bars, { start: loopStart, end: loopEnd }, doc.tempoMap ?? [], doc.ppq ?? 480)
      : [];
  const pickedNote = picker ? doc?.notes.find((n) => n.id === picker.noteId) : null;

  const rect = (b: { x: number; y: number; w: number; h: number }) => ({
    position: "absolute" as const,
    left: offsetX + b.x,
    top: offsetY + b.y,
    width: b.w,
    height: b.h,
    pointerEvents: "none" as const,
  });

  return (
    <>
      {loopBars.map((b) => (
        <div
          key={`loop-${b.index}-${b.x}-${b.y}`}
          data-testid="sheet-loop-bar"
          style={{
            ...rect(b),
            zIndex: 1,
            background: "rgba(147, 51, 234, 0.08)",
            borderTop: "2px solid rgba(147, 51, 234, 0.45)",
            borderBottom: "2px solid rgba(147, 51, 234, 0.45)",
          }}
        />
      ))}

      {pendingBar && (
        <>
          <div
            data-testid="sheet-pending-bar"
            style={{
              ...rect(pendingBar),
              zIndex: 2,
              background: "rgba(147, 51, 234, 0.12)",
              outline: "2px dashed var(--color-accent)",
              borderRadius: 4,
            }}
          />
          <div
            role="status"
            style={{
              position: "absolute",
              left: offsetX + pendingBar.x + pendingBar.w / 2,
              top: offsetY + pendingBar.y - 6,
              transform: "translate(-50%, -100%)",
              zIndex: 6,
              pointerEvents: "none",
              padding: "3px 10px",
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              background: "var(--color-accent)",
              color: "#fff",
              boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
            }}
          >
            Loop from here: tap the last bar
          </div>
        </>
      )}

      {picker && pickedNote && (
        <div
          ref={pickerRef}
          role="dialog"
          aria-label="Finger for this note"
          style={{
            position: "absolute",
            left: offsetX + picker.box.x + picker.box.w / 2,
            top: offsetY + picker.box.y - 10,
            transform: "translate(-50%, -100%)",
            zIndex: 7,
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: 5,
            borderRadius: 12,
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--color-text-muted)",
              padding: "0 6px 0 4px",
              whiteSpace: "nowrap",
            }}
          >
            {previewLabel(picker.box, settings.transposeSemitones, settings.useFlats)}
          </span>
          {FINGERS.map((f) => {
            const on = pickedNote.finger === f;
            return (
              <button
                key={f}
                type="button"
                aria-label={`Finger ${f}`}
                aria-pressed={on}
                onClick={() => {
                  setNoteFinger(picker.noteId, f);
                  setPicker(null);
                }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 999,
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: "pointer",
                  border: `1px solid ${on ? "var(--color-accent)" : "var(--color-border)"}`,
                  background: on ? "var(--color-accent)" : "var(--color-surface-2)",
                  color: on ? "#fff" : "var(--color-text)",
                }}
              >
                {f}
              </button>
            );
          })}
          <button
            type="button"
            aria-label="Clear finger"
            title="Clear finger"
            disabled={pickedNote.finger === null}
            onClick={() => {
              setNoteFinger(picker.noteId, null);
              setPicker(null);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              fontSize: 15,
              cursor: pickedNote.finger === null ? "default" : "pointer",
              opacity: pickedNote.finger === null ? 0.4 : 1,
              border: "1px solid var(--color-border)",
              background: "transparent",
              color: "var(--color-text-muted)",
            }}
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
