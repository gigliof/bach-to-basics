import { useEffect, useState, type RefObject } from "react";
import bus from "../../engine/EventBus";
import { useAppStore } from "../../store/useAppStore";
import { COLOR_PRESET_VALUES } from "../../store/settings";
import { findHoveredNote, previewLabel, type SheetNoteBox } from "../../utils/sheetNoteLabels";
import { docNoteFor } from "../../utils/sheetEditing";

/**
 * Hovering a note on the sheet with the Apple Pencil (or a mouse) shows its
 * name above it and highlights its key on the keyboard. Finger touches are
 * ignored so they keep scrolling the score; pressing the Pencil down clears it.
 */
export function SheetHoverPreview({
  boxes,
  surfaceRef,
  hostRef,
  offsetX,
  offsetY,
}: {
  boxes: SheetNoteBox[];
  /** Element that receives the pointer events (the sheet's wrapper) */
  surfaceRef: RefObject<HTMLElement | null>;
  /** alphaTab's host: the boxes are in its pixel space */
  hostRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
}) {
  const [hovered, setHovered] = useState<SheetNoteBox | null>(null);
  const settings = useAppStore((s) => s.settings);
  const doc = useAppStore((s) => s.document);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    let current: SheetNoteBox | null = null;
    const show = (b: SheetNoteBox | null) => {
      if (b === current) return;
      current = b;
      setHovered(b);
      bus.emit("preview:note", { midi: b ? b.midi : null, hand: b ? b.hand : null });
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.buttons !== 0) return show(null);
      const host = hostRef.current?.getBoundingClientRect();
      if (!host) return;
      show(findHoveredNote(boxes, e.clientX - host.left, e.clientY - host.top));
    };
    const clear = () => show(null);
    surface.addEventListener("pointermove", onMove);
    surface.addEventListener("pointerleave", clear);
    surface.addEventListener("pointerdown", clear);
    return () => {
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerleave", clear);
      surface.removeEventListener("pointerdown", clear);
      if (current) bus.emit("preview:note", { midi: null, hand: null });
    };
  }, [boxes, surfaceRef, hostRef]);

  if (!hovered) return null;
  const finger = doc ? docNoteFor(hovered, boxes, doc.notes, doc.ppq)?.finger : null;
  const colors =
    settings.colorTheme === "custom"
      ? settings.customColors
      : COLOR_PRESET_VALUES[settings.colorTheme];
  const color = settings.showHandColors
    ? colors[
        hovered.hand === "left" ? "leftHand" : hovered.hand === "right" ? "rightHand" : "unknown"
      ]
    : "#64748b";
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "absolute",
        left: offsetX + hovered.x + hovered.w / 2,
        top: offsetY + hovered.y - 8,
        transform: "translate(-50%, -100%)",
        pointerEvents: "none",
        zIndex: 6,
        padding: "3px 9px",
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 700,
        whiteSpace: "nowrap",
        background: "var(--color-surface)",
        color: "var(--color-text)",
        border: `2px solid ${color}`,
        boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {previewLabel(hovered, settings.transposeSemitones, settings.useFlats)}
      {finger ? ` · finger ${finger}` : ""}
    </div>
  );
}
