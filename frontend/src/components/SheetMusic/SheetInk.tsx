import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { InkColor, InkStampKind, InkStroke, InkTool } from "@bach-to-basics/shared";
import { useAppStore, type InkToolChoice } from "../../store/useAppStore";
import type { SheetBarBox } from "../../utils/sheetEditing";
import {
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_SIZES,
  PEN_COLORS,
  PEN_SIZES,
  STAMPS,
  STAMP_COLORS,
  STAMP_GROUPS,
  STAMP_SIZES,
  anchorBar,
  hitsStamp,
  hitsStroke,
  indexBars,
  inkCss,
  isStamp,
  isStampKind,
  moveStamp,
  placeStamp,
  placeStroke,
  strokePath,
  toStamp,
  toStroke,
  type InkPoint,
  type PlacedStamp,
  type PlacedStroke,
} from "../../utils/sheetInk";
import { newId } from "../../utils/id";

/** The eraser's reach around the Pencil tip, in pixels */
const ERASER_RADIUS = 10;
/** Highlighter strokes are see-through so the notes stay readable */
const HIGHLIGHTER_OPACITY = 0.38;
/** A press that moves less than this is a tap, not a drag (pixels) */
const DRAG_SLOP = 4;
/** The family alphaTab registers Bravura under; stamps use the same glyphs */
const MUSIC_FONT = "alphaTab";

/** The score's music font size in pixels, so stamps match the notation */
function musicFontPx(host: HTMLElement | null): number {
  const glyph = host
    ? [...host.querySelectorAll("text")].find((t) =>
        getComputedStyle(t).fontFamily.includes(MUSIC_FONT)
      )
    : undefined;
  const px = glyph ? parseFloat(getComputedStyle(glyph).fontSize) : NaN;
  return Number.isFinite(px) && px > 0 ? px : 32;
}

/** The stamp the toolbar has selected (falls back if settings hold an old name) */
const currentStamp = (stamp: string): InkStampKind => (isStampKind(stamp) ? stamp : "mf");

/**
 * Hand-drawn annotations on the sheet music.
 *
 * The ✎ button (bottom-right, just above the virtual piano) turns on ink
 * mode and shows the toolbar: pen (colours, three widths), highlighter,
 * stamps (music symbols: tap to place, drag to move), eraser (removes whole
 * strokes and stamps), undo / redo and clear. In ink mode the Apple Pencil and the mouse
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
  const placed = useMemo(() => {
    const out: PlacedStroke[] = [];
    for (const m of annotations ?? []) {
      if (isStamp(m)) continue;
      const p = placeStroke(m, barsByIndex);
      if (p) out.push(p);
    }
    return out;
  }, [annotations, barsByIndex]);
  const stamps = useMemo(() => {
    const out: PlacedStamp[] = [];
    for (const m of annotations ?? []) {
      if (!isStamp(m)) continue;
      const p = placeStamp(m, barsByIndex);
      if (p) out.push(p);
    }
    return out;
  }, [annotations, barsByIndex]);

  // The stroke being drawn, and strokes the eraser has touched in this gesture
  const [draft, setDraft] = useState<{
    points: InkPoint[];
    tool: InkTool;
    color: InkColor;
    sizePx: number;
    pressure: boolean;
  } | null>(null);
  const [erasing, setErasing] = useState<Set<string>>(() => new Set());
  // A stamp about to be placed (follows the Pencil until it lifts), or one being dragged
  const [ghost, setGhost] = useState<{
    x: number;
    y: number;
    stamp: InkStampKind;
    color: InkColor;
    fontPx: number;
  } | null>(null);
  const [dragging, setDragging] = useState<{ id: string; dx: number; dy: number } | null>(null);

  const live = useRef({ bars, placed, stamps, inkMode });
  useEffect(() => {
    live.current = { bars, placed, stamps, inkMode };
  });

  // ── Input ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    // The whole visible sheet takes ink, also the margin below the last system
    const surface = areaRef.current ?? surfaceRef.current;
    if (!surface) return;
    let active: {
      id: number;
      tool: InkToolChoice;
      points: InkPoint[];
      color: InkColor;
      sizePx: number;
      pressure: boolean;
      removed: Set<string>;
      /** Stamp tool: the stamp under the first touch is being dragged */
      drag: PlacedStamp | null;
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
      else if (active.tool === "stamp") {
        const [x0, y0] = active.points[0];
        const [x, y] = active.points[active.points.length - 1];
        if (active.drag) setDragging({ id: active.drag.stamp.id, dx: x - x0, dy: y - y0 });
        else {
          const st = useAppStore.getState().settings;
          setGhost({
            x,
            y,
            stamp: currentStamp(st.stamp),
            color: st.stampColor,
            fontPx: active.sizePx,
          });
        }
      } else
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
      for (const s of live.current.stamps)
        if (!active.removed.has(s.stamp.id) && hitsStamp(s, p[0], p[1], ERASER_RADIUS))
          active.removed.add(s.stamp.id);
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
      // Stamp tool: pressing on a stamp drags it (the last one drawn is on top)
      const drag =
        tool === "stamp"
          ? ([...live.current.stamps].reverse().find((s) => hitsStamp(s, p[0], p[1], 2)) ?? null)
          : null;
      active = {
        id: e.pointerId,
        tool,
        points: [p],
        color: tool === "stamp" ? st.stampColor : isPen ? st.penColor : st.highlighterColor,
        sizePx:
          tool === "stamp"
            ? musicFontPx(hostRef.current) * (STAMP_SIZES[st.stampSize] ?? 1)
            : isPen
              ? (PEN_SIZES[st.penSize] ?? PEN_SIZES[1])
              : (HIGHLIGHTER_SIZES[st.highlighterSize] ?? HIGHLIGHTER_SIZES[1]),
        pressure: e.pointerType === "pen",
        removed: new Set(),
        drag,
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
        else if (active.tool === "stamp") active.points = [active.points[0], p];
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
      setGhost(null);
      setDragging(null);
      if (!done || !commit) return;
      const store = useAppStore.getState();
      const current = store.document?.annotations ?? [];
      if (done.tool === "eraser") {
        if (done.removed.size) store.setAnnotations(current.filter((s) => !done.removed.has(s.id)));
        return;
      }
      const first = done.points[0];
      if (done.tool === "stamp") {
        const [x, y] = done.points[done.points.length - 1];
        if (done.drag) {
          const dx = x - first[0];
          const dy = y - first[1];
          if (Math.hypot(dx, dy) < DRAG_SLOP) return; // a tap on a stamp leaves it alone
          const moved = moveStamp(done.drag, dx, dy, live.current.bars);
          store.setAnnotations(current.map((m) => (m.id === moved.id ? moved : m)));
          return;
        }
        const bar = anchorBar(live.current.bars, x, y);
        if (!bar) return;
        const stamp = toStamp(x, y, bar, {
          id: newId(),
          stamp: currentStamp(store.settings.stamp),
          color: done.color,
          fontPx: done.sizePx,
        });
        store.setAnnotations([...current, stamp]);
        return;
      }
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
  }, [areaRef, surfaceRef, hostRef]);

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
  const shownStamps = stamps.filter((p) => !erasing.has(p.stamp.id));
  // Highlighters underneath, pens on top
  const ordered = [
    ...shown.filter((p) => p.stroke.tool === "highlighter"),
    ...shown.filter((p) => p.stroke.tool === "pen"),
  ];

  return (
    <>
      {visible && (ordered.length > 0 || shownStamps.length > 0 || draft || ghost) && (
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
          {/* Stamps on top of the ink */}
          {shownStamps.map((p) => {
            const d = dragging?.id === p.stamp.id ? dragging : null;
            return (
              <text
                key={p.stamp.id}
                data-ink-stamp={p.stamp.id}
                x={p.originX + (d?.dx ?? 0)}
                y={p.originY + (d?.dy ?? 0)}
                fontFamily={MUSIC_FONT}
                fontSize={p.fontPx}
                fill={inkCss(p.stamp.color, "stamp", notation)}
                opacity={d ? 0.6 : 1}
              >
                {STAMPS[p.stamp.stamp].char}
              </text>
            );
          })}
          {ghost && <StampGlyph {...ghost} notation={notation} opacity={0.55} />}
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
      opensUp={!dockBelow}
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

function InkToolbar({ style, opensUp }: { style: React.CSSProperties; opensUp: boolean }) {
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
  const bar = useRef<HTMLDivElement>(null);
  const [palette, setPalette] = useState<DOMRect | null>(null);
  const togglePalette = () =>
    setPalette((open) => (open ? null : (bar.current?.getBoundingClientRect() ?? null)));
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const tool = settings.inkTool;
  const isPen = tool === "pen";
  const isStampTool = tool === "stamp";
  const stamp = currentStamp(settings.stamp);
  const colors = isStampTool ? STAMP_COLORS : isPen ? PEN_COLORS : HIGHLIGHTER_COLORS;
  const color = isStampTool
    ? settings.stampColor
    : isPen
      ? settings.penColor
      : settings.highlighterColor;
  const size = isStampTool
    ? settings.stampSize
    : isPen
      ? settings.penSize
      : settings.highlighterSize;
  const sizeLabels = isStampTool ? ["Small", "Medium", "Large"] : ["Fine", "Medium", "Bold"];
  const setColor = (c: InkColor) =>
    updateSettings(
      isStampTool ? { stampColor: c } : isPen ? { penColor: c } : { highlighterColor: c }
    );
  const setSize = (i: number) =>
    updateSettings(
      isStampTool ? { stampSize: i } : isPen ? { penSize: i } : { highlighterSize: i }
    );
  const pickTool = (next: InkToolChoice) => {
    setPalette(null);
    updateSettings({ inkTool: next });
  };

  return (
    <>
      {palette && isStampTool && (
        <StampPalette
          anchor={palette}
          opensUp={opensUp}
          selected={stamp}
          onPick={(k) => {
            updateSettings({ stamp: k });
            setPalette(null);
          }}
        />
      )}
      <div
        ref={bar}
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
        <ToolButton label="Pen" active={tool === "pen"} onClick={() => pickTool("pen")}>
          <PenIcon size={17} />
        </ToolButton>
        <ToolButton
          label="Highlighter"
          active={tool === "highlighter"}
          onClick={() => pickTool("highlighter")}
        >
          <HighlighterIcon />
        </ToolButton>
        <ToolButton
          label="Stamps (music symbols)"
          active={isStampTool}
          onClick={() => {
            if (isStampTool) return togglePalette();
            updateSettings({ inkTool: "stamp" });
            setPalette(bar.current?.getBoundingClientRect() ?? null);
          }}
        >
          <StampIcon />
        </ToolButton>
        <ToolButton
          label="Eraser (removes whole strokes and stamps)"
          active={tool === "eraser"}
          onClick={() => pickTool("eraser")}
        >
          <EraserIcon />
        </ToolButton>

        {tool !== "eraser" && (
          <>
            <Divider />
            {isStampTool && (
              <button
                type="button"
                data-testid="stamp-choose"
                aria-label={`Stamp: ${STAMPS[stamp].label} (choose another)`}
                aria-expanded={!!palette}
                title="Choose the symbol to place"
                onClick={togglePalette}
                style={{
                  minWidth: 44,
                  height: 34,
                  padding: "0 6px",
                  borderRadius: 10,
                  cursor: "pointer",
                  border: `1px solid ${palette ? "var(--color-accent)" : "var(--color-border)"}`,
                  background: palette ? "var(--color-accent-subtle)" : "transparent",
                  color: "var(--color-text)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                }}
              >
                <StampPreview kind={stamp} px={26} />
                <span aria-hidden style={{ fontSize: 9, opacity: 0.6 }}>
                  ▾
                </span>
              </button>
            )}
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour: ${c === "ink" ? "black" : c}`}
                aria-pressed={c === color}
                title={c === "ink" ? "black" : c}
                onClick={() => setColor(c)}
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
                    background: inkCss(
                      c,
                      isPen || isStampTool ? "pen" : "highlighter",
                      "var(--color-text)"
                    ),
                    opacity: isPen || isStampTool ? 1 : 0.75,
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
                aria-label={sizeLabels[i]}
                aria-pressed={i === size}
                title={sizeLabels[i]}
                onClick={() => setSize(i)}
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
        <ToolButton
          label="Undo"
          disabled={!canUndo}
          onClick={() => useAppStore.getState().undoInk()}
        >
          <UndoIcon />
        </ToolButton>
        <ToolButton
          label="Redo"
          disabled={!canRedo}
          onClick={() => useAppStore.getState().redoInk()}
        >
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
    </>
  );
}

/** A stamp's glyph centred in a small box, for the toolbar and the palette */
function StampPreview({ kind, px }: { kind: InkStampKind; px: number }) {
  const def = STAMPS[kind];
  // Scale wide glyphs (Ped., hairpins) down to fit the box
  const [x0, y0, x1, y1] = def.box;
  const fontPx = Math.min(
    px,
    (px * 1.1) / Math.max(x1 - x0, 0.01),
    (px / Math.max(y1 - y0, 0.01)) * 0.75
  );
  return (
    <svg width={px} height={px} aria-hidden style={{ overflow: "visible" }}>
      <StampGlyph
        x={px / 2}
        y={px / 2}
        stamp={kind}
        color="ink"
        fontPx={fontPx}
        notation="currentColor"
      />
    </svg>
  );
}

/** A stamp's glyph centred on (x, y) */
function StampGlyph({
  x,
  y,
  stamp,
  color,
  fontPx,
  notation,
  opacity = 1,
}: {
  x: number;
  y: number;
  stamp: InkStampKind;
  color: InkColor;
  fontPx: number;
  notation: string;
  opacity?: number;
}) {
  const def = STAMPS[stamp];
  const [x0, y0, x1, y1] = def.box;
  return (
    <text
      x={x - ((x0 + x1) / 2) * fontPx}
      y={y + ((y0 + y1) / 2) * fontPx}
      fontFamily={MUSIC_FONT}
      fontSize={fontPx}
      fill={inkCss(color, "stamp", notation)}
      opacity={opacity}
    >
      {def.char}
    </text>
  );
}

/** The symbols to choose from, grouped, above (or below) the toolbar */
function StampPalette({
  anchor,
  opensUp,
  selected,
  onPick,
}: {
  anchor: DOMRect;
  opensUp: boolean;
  selected: InkStampKind;
  onPick: (k: InkStampKind) => void;
}) {
  return (
    <div
      data-sheet-control
      data-testid="stamp-palette"
      role="dialog"
      aria-label="Stamps"
      style={{
        position: "fixed",
        left: anchor.left + anchor.width / 2,
        top: opensUp ? anchor.top - 8 : anchor.bottom + 8,
        transform: opensUp ? "translate(-50%, -100%)" : "translate(-50%, 0)",
        zIndex: 41,
        width: "min(396px, calc(100vw - 16px))",
        padding: 8,
        borderRadius: 14,
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      {STAMP_GROUPS.map((g) => (
        <div key={g.name}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--color-text-muted)",
              margin: "0 0 3px 2px",
            }}
          >
            {g.name}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
            {g.stamps.map((k) => (
              <button
                key={k}
                type="button"
                aria-label={`Stamp: ${STAMPS[k].label}`}
                aria-pressed={k === selected}
                title={STAMPS[k].label}
                onClick={() => onPick(k)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  padding: 0,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: `1px solid ${k === selected ? "var(--color-accent)" : "transparent"}`,
                  background: k === selected ? "var(--color-accent-subtle)" : "transparent",
                  color: "var(--color-text)",
                }}
              >
                <StampPreview kind={k} px={26} />
              </button>
            ))}
          </div>
        </div>
      ))}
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

const StampIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M9 3h6v4l-1 5h4a2 2 0 012 2v2H4v-2a2 2 0 012-2h4L9 7V3z" />
    <path d="M5 20h14" />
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
