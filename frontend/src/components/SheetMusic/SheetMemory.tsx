/**
 * Playing from memory (store/practiseBars.ts): the bars learnt are covered, each
 * with its number. Holding a cover shows the bar under it. A bar forgotten in
 * the last pass is open again, with an outline.
 */
import { useMemo, type CSSProperties } from "react";
import { usePractiseBars } from "../../store/practiseBars";
import { barCovers } from "../../utils/barCovers";
import type { SheetBarBox } from "../../utils/sheetEditing";
import type { SheetNoteBox } from "../../utils/sheetNoteLabels";
import type { StaffBox } from "../../utils/sheetStaves";

const NONE: number[] = [];

export function SheetMemory({
  boxes,
  bars,
  staves,
  offsetX,
  offsetY,
}: {
  boxes: SheetNoteBox[];
  bars: SheetBarBox[];
  staves: StaffBox[];
  offsetX: number;
  offsetY: number;
}) {
  const session = usePractiseBars((s) => s.session);
  const peek = usePractiseBars((s) => s.peek);
  const memory = session && !session.done ? session.memory : null;
  const hidden = (memory && session?.steps[session.step]!.hidden) || NONE;
  const covers = useMemo(
    () => (hidden.length ? barCovers(hidden, bars, boxes, staves) : []),
    [hidden, bars, boxes, staves]
  );
  if (!memory) return null;

  return covers.map(({ bar, x, y, w, h }) => {
    const style: CSSProperties = {
      position: "absolute",
      left: offsetX + x,
      top: offsetY + y,
      width: w,
      height: h,
      boxSizing: "border-box",
      borderRadius: 10,
      zIndex: 8,
    };
    if (memory.back.includes(bar))
      return (
        <div
          key={bar}
          data-testid="memory-back"
          style={{
            ...style,
            border: "1.5px solid var(--color-caution-text)",
            pointerEvents: "none",
          }}
        />
      );
    const open = memory.peeking === bar;
    const letGo = () => open && peek(null);
    return (
      <button
        key={bar}
        type="button"
        data-sheet-control
        data-testid="memory-cover"
        aria-label={`Bar ${bar + 1}, covered`}
        title="Hold to see this bar"
        onPointerDown={(e) => e.button === 0 && peek(bar)}
        onPointerUp={letGo}
        onPointerLeave={letGo}
        onPointerCancel={letGo}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.repeat) peek(bar);
        }}
        onKeyUp={(e) => e.key === "Enter" && letGo()}
        onBlur={letGo}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          ...style,
          border: `1.5px ${open ? "dashed var(--color-accent)" : "solid var(--color-line)"}`,
          background: open
            ? "transparent"
            : "color-mix(in srgb, var(--color-accent) 14%, var(--color-surface))",
          color: "var(--color-text-muted)",
          fontFamily: "inherit",
          fontSize: 24,
          cursor: "pointer",
          // A long press is for looking, not for selecting text
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none",
        }}
      >
        {open ? "" : bar + 1}
      </button>
    );
  });
}
