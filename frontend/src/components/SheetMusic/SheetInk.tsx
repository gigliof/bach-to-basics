import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { InkColor, InkStroke, InkTool } from "@bach-to-basics/shared";
import { useAppStore, type InkToolChoice } from "../../store/useAppStore";
import type { SheetBarBox } from "../../utils/sheetEditing";
import {
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_SIZES,
  PEN_COLORS,
  PEN_SIZES,
  anchorBar,
  hitsStroke,
  indexBars,
  inkCss,
  placeStroke,
  strokePath,
  toStroke,
  type InkPoint,
  type PlacedStroke,
} from "../../utils/sheetInk";
import { newId } from "../../utils/id";

/** The eraser's reach around the Pencil tip, in pixels */
const ERASER_RADIUS = 10;
/** Highlighter strokes are see-through so the notes stay readable */
const HIGHLIGHTER_OPACITY = 0.38;

/**
 * Hand-drawn annotations on the sheet music.
 *
 * The ✎ button (bottom-right, just above the virtual piano) turns on ink
 * mode and shows the toolbar: pen (colours, three widths), highlighter, eraser (removes whole
 * strokes), undo / redo and clear. In ink mode the Apple Pencil and the mouse
 * draw; a finger still scrolls the score. Out of ink mode the Pencil keeps
 * its usual taps (finger picker, loop bars).
 *
 * Strokes are anchored to bars (see utils/sheetInk) and saved with the song.
 */
export function SheetInk({
  bars,
  surfaceRef,
  hostRef,
  areaRef,
  offsetX,
  offsetY,
  notation,
  dockBelow,
}: {
  bars: SheetBarBox[];
  /** Element that receives the pointer events (the sheet's wrapper) */
  surfaceRef: RefObject<HTMLElement | null>;
  /** alphaTab's host: bars are in its pixel space */
  hostRef: RefObject<HTMLElement | null>;
  /** The sheet's visible area: the button and toolbar dock to it */
  areaRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
  /** CSS colour of the notation, for "ink" strokes */
  notation: string;
  /** All view: the toolbar sits under the strip rather than inside it */
  dockBelow: boolean;
}) {
  const doc = useAppStore((s) => s.document);
  const inkMode = useAppStore((s) => s.inkMode);
  const show = useAppStore((s) => s.settings.showAnnotations);
  const annotations = doc?.annotations;

  const barsByIndex = useMemo(() => indexBars(bars), [bars]);
  const placed = useMemo(
    () =>
      (annotations ?? [])
        .map((s) => placeStroke(s, barsByIndex))
        .filter((p): p is PlacedStroke => p !== null),
    [annotations, barsByIndex]
  );

  // The stroke being drawn, and strokes the eraser has touched in this gesture
  const [draft, setDraft] = useState<{
    points: InkPoint[];
    tool: InkTool;
    color: InkColor;
    sizePx: number;
    pressure: boolean;
  } | null>(null);
  const [erasing, setErasing] = useState<Set<string>>(() => new Set());

  const live = useRef({ bars, placed, inkMode });
  useEffect(() => {
    live.current = { bars, placed, inkMode };
  });

  // ── Input ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    let active: {
      id: number;
      tool: InkToolChoice;
      points: InkPoint[];
      color: InkColor;
      sizePx: number;
      pressure: boolean;
      removed: Set<string>;
    } | null = null;
    let frame: number | null = null;

    const local = (e: PointerEvent): InkPoint | null => {
      const host = hostRef.current?.getBoundingClientRect();
      if (!host) return null;
      const pressure = e.pointerType === "pen" ? Math.max(0.05, e.pressure || 0.5) : 0.5;
      return [e.clientX - host.left, e.clientY - host.top, pressure];
    };
    const flush = () => {
      frame = null;
      if (!active) return;
      if (active.tool === "eraser") setErasing(new Set(active.removed));
      else
        setDraft({
          points: [...active.points],
          tool: active.tool,
          color: active.color,
          sizePx: active.sizePx,
          pressure: active.pressure,
        });
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(flush);
    };
    const erase = (p: InkPoint) => {
      if (!active) return;
      for (const s of live.current.placed)
        if (!active.removed.has(s.stroke.id) && hitsStroke(s, p[0], p[1], ERASER_RADIUS))
          active.removed.add(s.stroke.id);
    };

    const onDown = (e: PointerEvent) => {
      if (!live.current.inkMode || active) return;
      if ((e.target as Element | null)?.closest?.("[data-sheet-control]")) return;
      if (e.pointerType === "touch") return; // fingers scroll
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const p = local(e);
      if (!p) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable: moves still arrive while over the sheet */
      }
      const st = useAppStore.getState().settings;
      const tool = st.inkTool;
      const isPen = tool === "pen";
      active = {
        id: e.pointerId,
        tool,
        points: [p],
        color: isPen ? st.penColor : st.highlighterColor,
        sizePx: isPen
          ? (PEN_SIZES[st.penSize] ?? PEN_SIZES[1])
          : (HIGHLIGHTER_SIZES[st.highlighterSize] ?? HIGHLIGHTER_SIZES[1]),
        pressure: e.pointerType === "pen",
        removed: new Set(),
      };
      if (tool === "eraser") erase(p);
      schedule();
    };
    const onMove = (e: PointerEvent) => {
      if (!active || e.pointerId !== active.id) return;
      e.preventDefault();
      // The Pencil reports up to 240 points a second; the browser bundles them
      const events = e.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e]) {
        const p = local(ev);
        if (!p) continue;
        if (active.tool === "eraser") erase(p);
        else active.points.push(p);
      }
      schedule();
    };
    const finish = (commit: boolean) => {
      const done = active;
      active = null;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      setDraft(null);
      setErasing(new Set());
      if (!done || !commit) return;
      const store = useAppStore.getState();
      const current = store.document?.annotations ?? [];
      if (done.tool === "eraser") {
        if (done.removed.size) store.setAnnotations(current.filter((s) => !done.removed.has(s.id)));
        return;
      }
      const first = done.points[0];
      const bar = anchorBar(live.current.bars, first[0], first[1]);
      if (!bar) return;
      const stroke: InkStroke = toStroke(done.points, bar, {
        id: newId(),
        tool: done.tool,
        color: done.color,
        sizePx: done.sizePx,
      });
      store.setAnnotations([...current, stroke]);
    };
    const onUp = (e: PointerEvent) => {
      if (active && e.pointerId === active.id) finish(true);
    };
    const onCancel = (e: PointerEvent) => {
      if (active && e.pointerId === active.id) finish(false);
    };
    // iOS scrolls with the Pencil too unless its touches are cancelled
    const onTouchStart = (e: TouchEvent) => {
      if (!live.current.inkMode) return;
      if ((e.target as Element | null)?.closest?.("[data-sheet-control]")) return;
      const stylus = [...e.changedTouches].some(
        (t) => (t as Touch & { touchType?: string }).touchType === "stylus"
      );
      if (stylus) e.preventDefault();
    };

    surface.addEventListener("pointerdown", onDown, true);
    surface.addEventListener("pointermove", onMove, true);
    surface.addEventListener("pointerup", onUp, true);
    surface.addEventListener("pointercancel", onCancel, true);
    surface.addEventListener("touchstart", onTouchStart, { passive: false, capture: true });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      surface.removeEventListener("pointerdown", onDown, true);
      surface.removeEventListener("pointermove", onMove, true);
      surface.removeEventListener("pointerup", onUp, true);
      surface.removeEventListener("pointercancel", onCancel, true);
      surface.removeEventListener("touchstart", onTouchStart, { capture: true });
    };
  }, [surfaceRef, hostRef]);

  // Undo / redo from the keyboard while drawing; Esc leaves ink mode
  useEffect(() => {
    if (!inkMode) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const store = useAppStore.getState();
      if (e.key === "Escape") return store.setInkMode(false);
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      if (e.shiftKey) store.redoInk();
      else store.undoInk();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inkMode]);

  // ── Strokes ────────────────────────────────────────────────────────────────
  const visible = show || inkMode;
  const shown = placed.filter((p) => !erasing.has(p.stroke.id));
  // Highlighters underneath, pens on top
  const ordered = [
    ...shown.filter((p) => p.stroke.tool === "highlighter"),
    ...shown.filter((p) => p.stroke.tool === "pen"),
  ];

  return (
    <>
      {visible && (ordered.length > 0 || draft) && (
        <svg
          data-testid="sheet-ink"
          style={{
            position: "absolute",
            left: offsetX,
            top: offsetY,
            width: 1,
            height: 1,
            overflow: "visible",
            pointerEvents: "none",
            zIndex: 3,
          }}
        >
          {ordered.map((p) => (
            <path
              key={p.stroke.id}
              data-ink-stroke={p.stroke.id}
              d={strokePath(p.points, p.sizePx, p.stroke.tool, {
                pressure: p.stroke.points[2] !== 0.5,
                last: true,
              })}
              fill={inkCss(p.stroke.color, p.stroke.tool, notation)}
              opacity={p.stroke.tool === "highlighter" ? HIGHLIGHTER_OPACITY : 1}
            />
          ))}
          {draft && (
            <path
              d={strokePath(draft.points, draft.sizePx, draft.tool, {
                pressure: draft.pressure,
                last: false,
              })}
              fill={inkCss(draft.color, draft.tool, notation)}
              opacity={draft.tool === "highlighter" ? HIGHLIGHTER_OPACITY : 1}
            />
          )}
        </svg>
      )}
      {bars.length > 0 && <InkDock areaRef={areaRef} dockBelow={dockBelow} />}
    </>
  );
}

// ── Button and toolbar ───────────────────────────────────────────────────────

/** Docks the ✎ button and the toolbar to the sheet's visible area. */
function InkDock({
  areaRef,
  dockBelow,
}: {
  areaRef: RefObject<HTMLElement | null>;
  dockBelow: boolean;
}) {
  const inkMode = useAppStore((s) => s.inkMode);
  const [area, setArea] = useState<DOMRect | null>(null);
  // The ✎ button sits just above the virtual piano in every view, however
  // short the score is (falls back to the sheet's own bottom-right corner)
  const [keyboard, setKeyboard] = useState<DOMRect | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const kbd = document.querySelector<HTMLElement>("[data-piano-keyboard]");
    const update = () => {
      setArea(el.getBoundingClientRect());
      setKeyboard(kbd ? kbd.getBoundingClientRect() : null);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (kbd) ro.observe(kbd);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [areaRef, dockBelow]);

  if (!area || area.width === 0) return null;

  if (!inkMode)
    return (
      <button
        type="button"
        data-sheet-control
        data-testid="ink-toggle"
        aria-label="Draw on the score"
        title="Draw on the score with the Pencil or the mouse"
        onClick={() => useAppStore.getState().setInkMode(true)}
        style={{
          position: "fixed",
          left: (keyboard?.height ? keyboard.right : area.right) - 14,
          top: (keyboard?.height ? keyboard.top : area.bottom) - 14,
          transform: "translate(-100%, -100%)",
          zIndex: 30,
          width: 40,
          height: 40,
          borderRadius: 999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          border: "1px solid var(--color-border)",
          background: "var(--color-surface)",
          color: "var(--color-accent)",
          boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
        }}
      >
        <PenIcon size={18} />
      </button>
    );

  return (
    <InkToolbar
      style={{
        position: "fixed",
        left: area.left + area.width / 2,
        top: dockBelow ? area.bottom + 8 : area.bottom - 12,
        transform: dockBelow ? "translate(-50%, 0)" : "translate(-50%, -100%)",
        zIndex: 40,
      }}
    />
  );
}

function InkToolbar({ style }: { style: React.CSSProperties }) {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const hasStrokes = useAppStore((s) => (s.document?.annotations?.length ?? 0) > 0);
  const canUndo = useAppStore(
    (s) => s.inkHistory.docId === s.document?.id && s.inkHistory.past.length > 0
  );
  const canRedo = useAppStore(
    (s) => s.inkHistory.docId === s.document?.id && s.inkHistory.future.length > 0
  );
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const tool = settings.inkTool;
  const isPen = tool === "pen";
  const colors = isPen ? PEN_COLORS : HIGHLIGHTER_COLORS;
  const color = isPen ? settings.penColor : settings.highlighterColor;
  const size = isPen ? settings.penSize : settings.highlighterSize;

  return (
    <div
      data-sheet-control
      data-testid="ink-toolbar"
      role="toolbar"
      aria-label="Annotation tools"
      style={{
        ...style,
        display: "flex",
        alignItems: "center",
        gap: 4,
        padding: 5,
        borderRadius: 14,
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
        maxWidth: "calc(100vw - 16px)",
        overflowX: "auto",
      }}
    >
      <ToolButton
        label="Pen"
        active={tool === "pen"}
        onClick={() => updateSettings({ inkTool: "pen" })}
      >
        <PenIcon size={17} />
      </ToolButton>
      <ToolButton
        label="Highlighter"
        active={tool === "highlighter"}
        onClick={() => updateSettings({ inkTool: "highlighter" })}
      >
        <HighlighterIcon />
      </ToolButton>
      <ToolButton
        label="Eraser (removes whole strokes)"
        active={tool === "eraser"}
        onClick={() => updateSettings({ inkTool: "eraser" })}
      >
        <EraserIcon />
      </ToolButton>

      {tool !== "eraser" && (
        <>
          <Divider />
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour: ${c === "ink" ? "black" : c}`}
              aria-pressed={c === color}
              title={c === "ink" ? "black" : c}
              onClick={() => updateSettings(isPen ? { penColor: c } : { highlighterColor: c })}
              style={{
                width: 28,
                height: 28,
                borderRadius: 999,
                cursor: "pointer",
                padding: 0,
                border: `2px solid ${c === color ? "var(--color-accent)" : "transparent"}`,
                background: "transparent",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  background: inkCss(c, isPen ? "pen" : "highlighter", "var(--color-text)"),
                  opacity: isPen ? 1 : 0.75,
                  border: "1px solid rgba(0,0,0,0.12)",
                }}
              />
            </button>
          ))}
          <Divider />
          {[0, 1, 2].map((i) => (
            <button
              key={i}
              type="button"
              aria-label={["Fine", "Medium", "Bold"][i]}
              aria-pressed={i === size}
              title={["Fine", "Medium", "Bold"][i]}
              onClick={() => updateSettings(isPen ? { penSize: i } : { highlighterSize: i })}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                cursor: "pointer",
                padding: 0,
                border: `1px solid ${i === size ? "var(--color-accent)" : "transparent"}`,
                background: i === size ? "var(--color-accent-subtle)" : "transparent",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <span
                style={{
                  width: [4, 7, 11][i],
                  height: [4, 7, 11][i],
                  borderRadius: 999,
                  background: "var(--color-text)",
                }}
              />
            </button>
          ))}
        </>
      )}

      <Divider />
      <ToolButton label="Undo" disabled={!canUndo} onClick={() => useAppStore.getState().undoInk()}>
        <UndoIcon />
      </ToolButton>
      <ToolButton label="Redo" disabled={!canRedo} onClick={() => useAppStore.getState().redoInk()}>
        <UndoIcon flip />
      </ToolButton>
      <button
        type="button"
        data-testid="ink-clear"
        disabled={!hasStrokes}
        title="Remove every annotation on this song (Undo brings them back)"
        onClick={() => {
          if (!confirmClear) return setConfirmClear(true);
          setConfirmClear(false);
          useAppStore.getState().setAnnotations([]);
        }}
        style={{
          height: 32,
          padding: "0 10px",
          borderRadius: 999,
          fontSize: 12,
          fontWeight: 600,
          fontFamily: "inherit",
          whiteSpace: "nowrap",
          cursor: hasStrokes ? "pointer" : "default",
          opacity: hasStrokes ? 1 : 0.4,
          border: `1px solid ${confirmClear ? "rgba(239,68,68,0.55)" : "var(--color-border)"}`,
          background: confirmClear ? "rgba(239,68,68,0.08)" : "transparent",
          color: confirmClear ? "#f87171" : "var(--color-text-muted)",
        }}
      >
        {confirmClear ? "Clear all?" : "Clear"}
      </button>
      <button
        type="button"
        data-testid="ink-done"
        title="Stop drawing (Esc)"
        onClick={() => useAppStore.getState().setInkMode(false)}
        style={{
          height: 32,
          padding: "0 12px",
          borderRadius: 999,
          fontSize: 12,
          fontWeight: 700,
          fontFamily: "inherit",
          cursor: "pointer",
          border: "none",
          background: "var(--color-accent)",
          color: "#fff",
        }}
      >
        Done
      </button>
    </div>
  );
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 34,
        height: 34,
        borderRadius: 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.35 : 1,
        border: `1px solid ${active ? "var(--color-accent)" : "transparent"}`,
        background: active ? "var(--color-accent-subtle)" : "transparent",
        color: active ? "var(--color-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}

const Divider = () => (
  <span
    style={{ width: 1, alignSelf: "stretch", margin: "4px 2px", background: "var(--color-border)" }}
  />
);

const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const PenIcon = ({ size = 17 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...iconProps}>
    <path d="M17 3l4 4L8 20l-5 1 1-5L17 3z" />
    <path d="M14 6l4 4" />
  </svg>
);

const HighlighterIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M9 11l-5 5v3h3l5-5" />
    <path d="M9 11l6-6 4 4-6 6-4-4z" />
    <path d="M3 22h8" />
  </svg>
);

const EraserIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M7 21h13" />
    <path d="M3.5 15.5l9-9a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L11 20H8l-4.5-4.5z" />
  </svg>
);

const UndoIcon = ({ flip = false }: { flip?: boolean }) => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    {...iconProps}
    style={flip ? { transform: "scaleX(-1)" } : undefined}
  >
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
  </svg>
);
