import { useEffect, useRef, useState, type RefObject } from "react";
import type { Finger } from "@bach-to-basics/shared";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { findHoveredNote, previewLabel, type SheetNoteBox } from "../../utils/sheetNoteLabels";
import {
  barsInLoop,
  findBarAt,
  docNoteFor,
  loopForBars,
  type SheetBarBox,
} from "../../utils/sheetEditing";
import { originalFinger } from "../../utils/fingerEdits";

const FINGERS: Finger[] = [1, 2, 3, 4, 5];
/** A first bar tap waits this long for the second one */
const PENDING_BAR_MS = 15_000;
/** Drawing (SheetInk) or fixing notes (SheetFix): the pointer is theirs */
const sheetTaken = () => useAppStore.getState().inkMode || useScoreFix.getState().fixing;

/**
 * Editing from the sheet, mainly with the Apple Pencil (finger touches keep
 * scrolling; a mouse click keeps playing the note):
 *  - tap a notehead: pick its finger (1-5, or clear it). With a mouse, a
 *    right-click does the same; while the picker is open, keys 1-5 set the
 *    finger and 0 / Delete clear it. The picker docks off the music (under
 *    the sheet area) and the chosen note gets a ring.
 *  - tap a bar, then another (or the same one again): loop those bars
 * The current loop is shaded on the sheet for every input type, with a small ✕
 * on its last bar to clear it.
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
    /** Where the picker docks: centred under the sheet area, off the music */
    dock: { x: number; y: number; below: boolean };
  } | null>(null);
  const [pendingState, setPendingBar] = useState<{
    bar: SheetBarBox;
    layout: SheetBarBox[];
  } | null>(null);
  const fixing = useScoreFix((s) => s.fixing);
  const taken = useAppStore((s) => s.inkMode) || fixing;
  const picker = !taken && pickerState?.layout === boxes ? pickerState : null;
  const pendingBar = !taken && pendingState?.layout === bars ? pendingState.bar : null;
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
    /** The playback note under a point, and the notehead drawn there. */
    const noteAt = (clientX: number, clientY: number) => {
      const host = hostRef.current?.getBoundingClientRect();
      const current = useAppStore.getState().document;
      if (!host || !current) return null;
      const box = findHoveredNote(live.current.boxes, clientX - host.left, clientY - host.top);
      const note = box ? docNoteFor(box, live.current.boxes, current.notes, current.ppq) : null;
      return box && note ? { box, note } : null;
    };
    const openPicker = (box: SheetNoteBox, noteId: string) => {
      // The sheet's scrolling area: in the Both view (a short strip) the picker
      // goes just below it; in the Sheet view, along its bottom edge
      const area = (surface.parentElement ?? surface).getBoundingClientRect();
      const below = useAppStore.getState().settings.layoutMode === "all";
      setPicker({
        box,
        noteId,
        layout: live.current.boxes,
        dock: {
          x: area.left + area.width / 2,
          y: below ? area.bottom + 8 : area.bottom - 12,
          below,
        },
      });
      setPendingBar(null);
    };
    // A Pencil tap acts on release, and only if the Pencil stayed put: a drag
    // (scrolling the score) or a cancelled touch does nothing
    let press: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const { picker } = live.current;
      if (sheetTaken()) return;
      // Our own buttons (finger picker, clear loop) take every pointer as a click
      if ((e.target as Element | null)?.closest?.("[data-sheet-control]")) return;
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
      if (sheetTaken()) {
        press = null;
        return;
      }
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      press = null;
      if (moved > 10) return;
      const { bars, pendingBar } = live.current;
      const host = hostRef.current?.getBoundingClientRect();
      const current = useAppStore.getState().document;
      if (!host || !current) return;
      const x = e.clientX - host.left;
      const y = e.clientY - host.top;

      const hit = noteAt(e.clientX, e.clientY);
      if (hit) return openPicker(hit.box, hit.note.id);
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
    // Mouse: right-click (two-finger click on a trackpad) a note to pick its finger
    const onContextMenu = (e: MouseEvent) => {
      if (sheetTaken()) return;
      const host = hostRef.current?.getBoundingClientRect();
      const onNote =
        host && findHoveredNote(live.current.boxes, e.clientX - host.left, e.clientY - host.top);
      if (!onNote) return; // away from the notes: the browser's own menu
      // On a note the menu is ours, even if it can't be matched to playback
      e.preventDefault();
      const hit = noteAt(e.clientX, e.clientY);
      if (hit) openPicker(hit.box, hit.note.id);
    };
    // Keyboard, while the picker is open: 1-5 set the finger, 0 / Delete clear it
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPicker(null);
        setPendingBar(null);
        return;
      }
      const { picker } = live.current;
      if (!picker || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      let finger: Finger | null | undefined;
      const doc = useAppStore.getState().document;
      if (/^[1-5]$/.test(e.key)) finger = Number(e.key) as Finger;
      else if ((e.key === "r" || e.key === "R") && doc) finger = originalFinger(doc, picker.noteId);
      else if (e.key === "0" || e.key === "Delete" || e.key === "Backspace") finger = null;
      else return;
      e.preventDefault();
      useAppStore.getState().setNoteFinger(picker.noteId, finger);
      setPicker(null);
    };
    surface.addEventListener("pointerdown", onDown, true);
    surface.addEventListener("pointerup", onUp, true);
    surface.addEventListener("pointercancel", onCancel, true);
    surface.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKey);
    return () => {
      surface.removeEventListener("pointerdown", onDown, true);
      surface.removeEventListener("pointerup", onUp, true);
      surface.removeEventListener("pointercancel", onCancel, true);
      surface.removeEventListener("contextmenu", onContextMenu);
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
            background: "color-mix(in srgb, var(--color-accent) 8%, transparent)",
            borderTop: "2px solid var(--color-accent-glow)",
            borderBottom: "2px solid var(--color-accent-glow)",
          }}
        />
      ))}

      {/* Clear the loop: a small ✕ at the top-right corner of its last bar */}
      {loopBars.length > 0 &&
        (() => {
          const last = loopBars[loopBars.length - 1];
          return (
            <button
              type="button"
              data-sheet-control
              aria-label="Clear loop"
              title="Clear loop"
              onClick={() => useAppStore.getState().setLoopPoints(null, null)}
              style={{
                position: "absolute",
                left: offsetX + last.x + last.w,
                top: offsetY + last.y,
                transform: "translate(-50%, -50%)",
                zIndex: 5,
                width: 22,
                height: 22,
                borderRadius: 999,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 12,
                lineHeight: 1,
                cursor: "pointer",
                background: "var(--color-accent)",
                color: "var(--color-on-accent)",
                border: "2px solid var(--color-surface)",
                boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
              }}
            >
              ✕
            </button>
          );
        })()}

      {pendingBar && (
        <>
          <div
            data-testid="sheet-pending-bar"
            style={{
              ...rect(pendingBar),
              zIndex: 2,
              background: "color-mix(in srgb, var(--color-accent) 12%, transparent)",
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
              color: "var(--color-on-accent)",
              boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
            }}
          >
            Loop from here: tap the last bar
          </div>
        </>
      )}

      {picker && pickedNote && (
        <>
          {/* Ring on the chosen note: the picker itself sits off the music */}
          <div
            data-testid="sheet-picked-note"
            style={{
              position: "absolute",
              left: offsetX + picker.box.x + picker.box.w / 2,
              top: offsetY + picker.box.y + picker.box.h / 2,
              width: Math.max(picker.box.w, picker.box.h) + 12,
              height: Math.max(picker.box.w, picker.box.h) + 12,
              transform: "translate(-50%, -50%)",
              borderRadius: 999,
              border: "2px solid var(--color-accent)",
              boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-accent) 25%, transparent)",
              pointerEvents: "none",
              zIndex: 6,
            }}
          />
          <div
            ref={pickerRef}
            data-sheet-control
            role="dialog"
            aria-label="Finger for this note"
            title="Keys: 1-5 set the finger, 0 or Delete clears it, R restores the original, Esc closes"
            style={{
              position: "fixed",
              left: picker.dock.x,
              top: picker.dock.y,
              transform: picker.dock.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
              zIndex: 40,
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: 5,
              borderRadius: 14,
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
                padding: "0 6px 0 6px",
                whiteSpace: "nowrap",
              }}
            >
              {previewLabel(picker.box, settings.transposeSemitones, settings.useFlats)} · finger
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
                    color: on ? "var(--color-on-accent)" : "var(--color-text)",
                  }}
                >
                  {f}
                </button>
              );
            })}
            <button
              type="button"
              aria-label="Clear finger"
              disabled={pickedNote.finger === null}
              onClick={() => {
                setNoteFinger(picker.noteId, null);
                setPicker(null);
              }}
              style={{
                height: 34,
                padding: "0 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                cursor: pickedNote.finger === null ? "default" : "pointer",
                opacity: pickedNote.finger === null ? 0.4 : 1,
                border: "1px solid var(--color-border)",
                background: "transparent",
                color: "var(--color-text-muted)",
              }}
            >
              Clear
            </button>
            {doc && originalFinger(doc, picker.noteId) !== pickedNote.finger && (
              <button
                type="button"
                data-testid="sheet-restore-finger"
                aria-label="Restore the original finger"
                title="Put back the finger this note had before your edits (R)"
                onClick={() => {
                  setNoteFinger(picker.noteId, originalFinger(doc, picker.noteId));
                  setPicker(null);
                }}
                style={{
                  height: 34,
                  padding: "0 10px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  border: "1px solid var(--color-border)",
                  background: "transparent",
                  color: "var(--color-accent-text)",
                  whiteSpace: "nowrap",
                }}
              >
                ↺ {originalFinger(doc, picker.noteId) ?? "none"}
              </button>
            )}
            <button
              type="button"
              aria-label="Close"
              onClick={() => setPicker(null)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 999,
                fontSize: 14,
                cursor: "pointer",
                border: "none",
                background: "transparent",
                color: "var(--color-text-muted)",
              }}
            >
              ✕
            </button>
          </div>
        </>
      )}
    </>
  );
}
