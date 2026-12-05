import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type {
  InkColor,
  InkMark,
  InkShapeKind,
  InkStampKind,
  InkStroke,
  InkTool,
} from "@bach-to-basics/shared";
import { useAppStore, type InkToolChoice } from "../../store/useAppStore";
import type { SheetBarBox } from "../../utils/sheetEditing";
import {
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_SIZES,
  PEN_COLORS,
  PEN_SIZES,
  SHAPE_KINDS,
  SHAPE_SIZES,
  STAMPS,
  STAMP_COLORS,
  STAMP_GROUPS,
  STAMP_SIZES,
  TEXT_FONT,
  TEXT_SIZES,
  anchorBar,
  arrowHead,
  hitsShape,
  hitsStamp,
  hitsStroke,
  hitsText,
  indexBars,
  inkCss,
  isShape,
  isShapeKind,
  isStamp,
  isStampKind,
  isStroke,
  isText,
  moveShape,
  moveStamp,
  moveText,
  placeShape,
  placeStamp,
  placeStroke,
  placeText,
  strokePath,
  toShape,
  toStamp,
  toStroke,
  toText,
  type InkPoint,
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

/** The score's music font size in pixels, so stamps and text match the notation */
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
const currentShape = (shape: string): InkShapeKind => (isShapeKind(shape) ? shape : "ellipse");

/** Tools that place objects (stamps, text, shapes); with them, objects can be dragged */
const OBJECT_TOOLS: InkToolChoice[] = ["stamp", "text", "shape"];

/** A stamp, text or shape on the sheet, as the pointer handling sees it */
interface PlacedObject {
  id: string;
  hit: (x: number, y: number, radius: number) => boolean;
  moved: (dx: number, dy: number, bars: SheetBarBox[]) => InkMark;
  /** For text: where it is, so a tap can open it for editing */
  text?: { x: number; y: number; fontPx: number; value: string; color: InkColor };
}

/** A shape on screen, in host pixels */
interface ShapeLayout {
  shape: InkShapeKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  sizePx: number;
  color: string;
}

/** The text being typed: a new one at (x, y), or an existing one (`id`) */
interface TextEditing {
  /** The song it belongs to: switching songs drops it */
  docId: string;
  id: string | null;
  x: number;
  y: number;
  fontPx: number;
  color: InkColor;
}

/**
 * Hand-drawn annotations on the sheet music.
 *
 * The ✎ button (bottom-right, just above the virtual piano) turns on ink
 * mode and shows the toolbar: pen (colours, three widths), highlighter,
 * stamps (music symbols), text, shapes (line, arrow, ellipse, rectangle),
 * eraser (removes whole strokes and objects), undo / redo and clear. In ink
 * mode the Apple Pencil and the mouse draw; a finger still scrolls the
 * score. With the stamp, text or shape tool, dragging a stamp, text or shape
 * moves it, and tapping a text edits it. Out of ink mode the Pencil keeps its
 * usual taps (finger picker, loop bars).
 *
 * Everything is anchored to bars (see utils/sheetInk) and saved with the song.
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
  /** The sheet's wrapper (takes the pointer when the visible area isn't known) */
  surfaceRef: RefObject<HTMLElement | null>;
  /** alphaTab's host: bars are in its pixel space */
  hostRef: RefObject<HTMLElement | null>;
  /** The sheet's visible area: it takes the pointer, and the button and toolbar dock to it */
  areaRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
  /** CSS colour of the notation, for "ink" marks */
  notation: string;
  /** All view: the toolbar sits under the strip rather than inside it */
  dockBelow: boolean;
}) {
  const doc = useAppStore((s) => s.document);
  const inkMode = useAppStore((s) => s.inkMode);
  const show = useAppStore((s) => s.settings.showAnnotations);
  const annotations = doc?.annotations;

  const barsByIndex = useMemo(() => indexBars(bars), [bars]);
  // Everything laid out on the current bars; marks whose bar isn't shown are skipped
  const layout = useMemo(() => {
    const strokes: PlacedStroke[] = [];
    const objects: PlacedObject[] = [];
    const items: { id: string; node: (dx: number, dy: number) => ReactNode }[] = [];
    for (const m of annotations ?? []) {
      if (isStroke(m)) {
        const p = placeStroke(m, barsByIndex);
        if (p) strokes.push(p);
      } else if (isStamp(m)) {
        const p = placeStamp(m, barsByIndex);
        if (!p) continue;
        objects.push({
          id: m.id,
          hit: (x, y, r) => hitsStamp(p, x, y, r),
          moved: (dx, dy, b) => moveStamp(p, dx, dy, b),
        });
        items.push({
          id: m.id,
          node: (dx, dy) => (
            <StampGlyph
              key={m.id}
              id={m.id}
              x={p.x + dx}
              y={p.y + dy}
              stamp={m.stamp}
              color={m.color}
              fontPx={p.fontPx}
              notation={notation}
            />
          ),
        });
      } else if (isShape(m)) {
        const p = placeShape(m, barsByIndex);
        if (!p) continue;
        objects.push({
          id: m.id,
          hit: (x, y, r) => hitsShape(p, x, y, r),
          moved: (dx, dy, b) => moveShape(p, dx, dy, b),
        });
        items.push({
          id: m.id,
          node: (dx, dy) => (
            <ShapeSvg
              key={m.id}
              id={m.id}
              shape={m.shape}
              x1={p.x1 + dx}
              y1={p.y1 + dy}
              x2={p.x2 + dx}
              y2={p.y2 + dy}
              sizePx={p.sizePx}
              color={inkCss(m.color, "shape", notation)}
            />
          ),
        });
      } else if (isText(m)) {
        const p = placeText(m, barsByIndex);
        if (!p) continue;
        objects.push({
          id: m.id,
          hit: (x, y, r) => hitsText(p, x, y, r),
          moved: (dx, dy, b) => moveText(p, dx, dy, b),
          text: { x: p.x, y: p.y, fontPx: p.fontPx, value: m.text, color: m.color },
        });
        items.push({
          id: m.id,
          node: (dx, dy) => (
            <text
              key={m.id}
              data-ink-text={m.id}
              x={p.x + dx}
              y={p.y + dy}
              dominantBaseline="central"
              fontFamily={TEXT_FONT}
              fontSize={p.fontPx}
              fill={inkCss(m.color, "text", notation)}
              style={{ whiteSpace: "pre" }}
            >
              {m.text}
            </text>
          ),
        });
      }
    }
    return { strokes, objects, items };
  }, [annotations, barsByIndex, notation]);

  // What the current gesture shows before it is committed
  const [draft, setDraft] = useState<{
    points: InkPoint[];
    tool: InkTool;
    color: InkColor;
    sizePx: number;
    pressure: boolean;
  } | null>(null);
  const [erasing, setErasing] = useState<Set<string>>(() => new Set());
  // A stamp about to be placed (follows the Pencil until it lifts)
  const [ghost, setGhost] = useState<{
    x: number;
    y: number;
    stamp: InkStampKind;
    color: InkColor;
    fontPx: number;
  } | null>(null);
  const [draftShape, setDraftShape] = useState<ShapeLayout | null>(null);
  const [dragging, setDragging] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [editingState, setEditing] = useState<TextEditing | null>(null);
  // Leaving ink mode or switching songs closes the text being typed
  const editing = inkMode && editingState?.docId === doc?.id ? editingState : null;
  const textInput = useRef<HTMLInputElement>(null);

  const live = useRef({ bars, layout, inkMode, editing, notation });
  useEffect(() => {
    live.current = { bars, layout, inkMode, editing, notation };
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
      /** Object tools: the stamp, text or shape under the first touch is being dragged */
      drag: PlacedObject | null;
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
      const [x0, y0] = active.points[0];
      const [x, y] = active.points[active.points.length - 1];
      if (active.tool === "eraser") setErasing(new Set(active.removed));
      else if (active.drag) setDragging({ id: active.drag.id, dx: x - x0, dy: y - y0 });
      else if (active.tool === "stamp") {
        const st = useAppStore.getState().settings;
        setGhost({
          x,
          y,
          stamp: currentStamp(st.stamp),
          color: active.color,
          fontPx: active.sizePx,
        });
      } else if (active.tool === "shape") {
        if (Math.hypot(x - x0, y - y0) < DRAG_SLOP) return setDraftShape(null);
        setDraftShape({
          shape: currentShape(useAppStore.getState().settings.shape),
          x1: x0,
          y1: y0,
          x2: x,
          y2: y,
          sizePx: active.sizePx,
          color: inkCss(active.color, "shape", live.current.notation),
        });
      } else if (active.tool === "pen" || active.tool === "highlighter")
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
      const { strokes, objects } = live.current.layout;
      for (const s of strokes)
        if (!active.removed.has(s.stroke.id) && hitsStroke(s, p[0], p[1], ERASER_RADIUS))
          active.removed.add(s.stroke.id);
      for (const o of objects)
        if (!active.removed.has(o.id) && o.hit(p[0], p[1], ERASER_RADIUS)) active.removed.add(o.id);
    };
    /** Open the text box at (x, y). Focus right away: iPadOS only shows the
     *  keyboard (or takes Scribble) when focus comes from the tap itself. */
    const openText = (edit: TextEditing, value: string) => {
      const input = textInput.current;
      if (input) {
        input.value = value;
        input.style.left = `${offsetX + edit.x}px`;
        input.style.top = `${offsetY + edit.y}px`;
        input.style.fontSize = `${edit.fontPx}px`;
        input.focus({ preventScroll: true });
      }
      setEditing(edit);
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
      // A text box being typed in closes (and keeps its text) on a tap elsewhere
      textInput.current?.blur();
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable: moves still arrive while over the sheet */
      }
      const st = useAppStore.getState().settings;
      const tool = st.inkTool;
      // Object tools: pressing on a stamp, text or shape drags it (the last one is on top)
      const drag = OBJECT_TOOLS.includes(tool)
        ? ([...live.current.layout.objects].reverse().find((o) => o.hit(p[0], p[1], 2)) ?? null)
        : null;
      const font = musicFontPx(hostRef.current);
      active = {
        id: e.pointerId,
        tool,
        points: [p],
        color:
          tool === "stamp"
            ? st.stampColor
            : tool === "text"
              ? st.textColor
              : tool === "shape"
                ? st.shapeColor
                : tool === "pen"
                  ? st.penColor
                  : st.highlighterColor,
        sizePx:
          tool === "stamp"
            ? font * (STAMP_SIZES[st.stampSize] ?? 1)
            : tool === "text"
              ? font * (TEXT_SIZES[st.textSize] ?? TEXT_SIZES[1])
              : tool === "shape"
                ? (SHAPE_SIZES[st.shapeSize] ?? SHAPE_SIZES[1])
                : tool === "pen"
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
        else if (active.tool === "pen" || active.tool === "highlighter") active.points.push(p);
        else active.points = [active.points[0], p];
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
      setDraftShape(null);
      setDragging(null);
      if (!done || !commit) return;
      const store = useAppStore.getState();
      const current = store.document?.annotations ?? [];
      const docId = store.document?.id ?? "";
      const bars = live.current.bars;
      if (done.tool === "eraser") {
        if (done.removed.size) store.setAnnotations(current.filter((s) => !done.removed.has(s.id)));
        return;
      }
      const first = done.points[0];
      const [x, y] = done.points[done.points.length - 1];
      const moved = Math.hypot(x - first[0], y - first[1]) >= DRAG_SLOP;
      if (done.drag) {
        if (moved) {
          const next = done.drag.moved(x - first[0], y - first[1], bars);
          store.setAnnotations(current.map((m) => (m.id === next.id ? next : m)));
        } else if (done.tool === "text" && done.drag.text) {
          // A tap on a text opens it for editing
          const t = done.drag.text;
          openText(
            { docId, id: done.drag.id, x: t.x, y: t.y, fontPx: t.fontPx, color: t.color },
            t.value
          );
        }
        return;
      }
      if (done.tool === "stamp") {
        const bar = anchorBar(bars, x, y);
        if (!bar) return;
        store.setAnnotations([
          ...current,
          toStamp(x, y, bar, {
            id: newId(),
            stamp: currentStamp(store.settings.stamp),
            color: done.color,
            fontPx: done.sizePx,
          }),
        ]);
        return;
      }
      if (done.tool === "text") {
        if (moved) return;
        openText({ docId, id: null, x, y, fontPx: done.sizePx, color: done.color }, "");
        return;
      }
      const bar = anchorBar(bars, first[0], first[1]);
      if (!bar) return;
      if (done.tool === "shape") {
        if (!moved) return; // a tap draws nothing
        store.setAnnotations([
          ...current,
          toShape(first[0], first[1], x, y, bar, {
            id: newId(),
            shape: currentShape(store.settings.shape),
            color: done.color,
            sizePx: done.sizePx,
          }),
        ]);
        return;
      }
      if (done.tool !== "pen" && done.tool !== "highlighter") return;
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
  }, [areaRef, surfaceRef, hostRef, offsetX, offsetY]);

  /** Save the text being typed (an empty text removes it) and close the box */
  const commitText = () => {
    const edit = live.current.editing;
    const input = textInput.current;
    if (!edit || !input) return;
    setEditing(null);
    const value = input.value.trim();
    input.value = "";
    const store = useAppStore.getState();
    const current = store.document?.annotations ?? [];
    if (edit.id) {
      const old = current.find((m) => m.id === edit.id);
      if (!old || !isText(old) || old.text === value) return;
      store.setAnnotations(
        value
          ? current.map((m) => (m.id === edit.id ? { ...old, text: value } : m))
          : current.filter((m) => m.id !== edit.id)
      );
      return;
    }
    if (!value) return;
    const bar = anchorBar(live.current.bars, edit.x, edit.y);
    if (!bar) return;
    store.setAnnotations([
      ...current,
      toText(edit.x, edit.y, bar, {
        id: newId(),
        text: value,
        color: edit.color,
        fontPx: edit.fontPx,
      }),
    ]);
  };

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

  // ── Drawing ────────────────────────────────────────────────────────────────
  const visible = show || inkMode;
  const shown = layout.strokes.filter((p) => !erasing.has(p.stroke.id));
  // Highlighters underneath, pens on top, then stamps, text and shapes
  const ordered = [
    ...shown.filter((p) => p.stroke.tool === "highlighter"),
    ...shown.filter((p) => p.stroke.tool === "pen"),
  ];
  const items = layout.items.filter((i) => !erasing.has(i.id) && i.id !== editing?.id);
  const editColor = editing ? inkCss(editing.color, "text", notation) : undefined;

  return (
    <>
      {visible && (ordered.length > 0 || items.length > 0 || draft || ghost || draftShape) && (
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
          {items.map((i) => {
            const d = dragging?.id === i.id ? dragging : null;
            return d ? (
              <g key={i.id} opacity={0.6}>
                {i.node(d.dx, d.dy)}
              </g>
            ) : (
              i.node(0, 0)
            );
          })}
          {draftShape && <ShapeSvg {...draftShape} />}
          {ghost && (
            <g opacity={0.55}>
              <StampGlyph {...ghost} notation={notation} />
            </g>
          )}
        </svg>
      )}
      {/* The text box: always there in ink mode, so a tap can focus it at once */}
      {inkMode && (
        <input
          ref={textInput}
          data-sheet-control
          data-testid="ink-text-input"
          aria-label="Annotation text"
          enterKeyHint="done"
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") {
              e.currentTarget.value = live.current.editing?.id
                ? (live.current.layout.objects.find((o) => o.id === live.current.editing?.id)?.text
                    ?.value ?? "")
                : "";
              e.currentTarget.blur();
            }
          }}
          onBlur={commitText}
          style={{
            position: "absolute",
            zIndex: 5,
            transform: "translateY(-50%)",
            fontFamily: TEXT_FONT,
            lineHeight: 1.25,
            padding: "0 3px",
            minWidth: 90,
            width: editing ? "auto" : 1,
            opacity: editing ? 1 : 0,
            pointerEvents: editing ? "auto" : "none",
            color: editColor,
            background: "transparent",
            border: "1px dashed var(--color-accent)",
            borderRadius: 4,
            outline: "none",
          }}
        />
      )}
      {bars.length > 0 && <InkDock areaRef={areaRef} dockBelow={dockBelow} />}
    </>
  );
}

/** A line, arrow, ellipse or rectangle */
function ShapeSvg({ id, shape, x1, y1, x2, y2, sizePx, color }: ShapeLayout & { id?: string }) {
  const common = {
    "data-ink-shape": id,
    stroke: color,
    strokeWidth: sizePx,
    fill: "none",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (shape) {
    case "line":
      return <line {...common} x1={x1} y1={y1} x2={x2} y2={y2} />;
    case "arrow": {
      const [ax, ay, bx, by] = arrowHead(x1, y1, x2, y2, sizePx);
      return (
        <path {...common} d={`M${x1},${y1}L${x2},${y2}M${ax},${ay}L${x2},${y2}L${bx},${by}`} />
      );
    }
    case "ellipse":
      return (
        <ellipse
          {...common}
          cx={(x1 + x2) / 2}
          cy={(y1 + y2) / 2}
          rx={Math.abs(x2 - x1) / 2}
          ry={Math.abs(y2 - y1) / 2}
        />
      );
    case "rect":
      return (
        <rect
          {...common}
          x={Math.min(x1, x2)}
          y={Math.min(y1, y2)}
          width={Math.abs(x2 - x1)}
          height={Math.abs(y2 - y1)}
          rx={2}
        />
      );
  }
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
          color: "var(--color-accent-text)",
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
  const isStampTool = tool === "stamp";
  const isHighlighter = tool === "highlighter";
  const stamp = currentStamp(settings.stamp);
  const shape = currentShape(settings.shape);
  // Each tool keeps its own colour and size
  const options = {
    pen: { colors: PEN_COLORS, color: settings.penColor, size: settings.penSize },
    highlighter: {
      colors: HIGHLIGHTER_COLORS,
      color: settings.highlighterColor,
      size: settings.highlighterSize,
    },
    stamp: { colors: STAMP_COLORS, color: settings.stampColor, size: settings.stampSize },
    text: { colors: PEN_COLORS, color: settings.textColor, size: settings.textSize },
    shape: { colors: PEN_COLORS, color: settings.shapeColor, size: settings.shapeSize },
    eraser: { colors: [], color: "ink" as InkColor, size: 1 },
  }[tool];
  const { colors, color, size } = options;
  const sizeLabels =
    tool === "stamp" || tool === "text" ? ["Small", "Medium", "Large"] : ["Fine", "Medium", "Bold"];
  const setColor = (c: InkColor) =>
    updateSettings(
      {
        pen: { penColor: c },
        highlighter: { highlighterColor: c },
        stamp: { stampColor: c },
        text: { textColor: c },
        shape: { shapeColor: c },
        eraser: {},
      }[tool]
    );
  const setSize = (i: number) =>
    updateSettings(
      {
        pen: { penSize: i },
        highlighter: { highlighterSize: i },
        stamp: { stampSize: i },
        text: { textSize: i },
        shape: { shapeSize: i },
        eraser: {},
      }[tool]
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
          label="Text (tap to type, tap a text to edit)"
          active={tool === "text"}
          onClick={() => pickTool("text")}
        >
          <TextIcon />
        </ToolButton>
        <ToolButton
          label="Shapes (line, arrow, ellipse, rectangle)"
          active={tool === "shape"}
          onClick={() => pickTool("shape")}
        >
          <ShapesIcon />
        </ToolButton>
        <ToolButton
          label="Eraser (removes whole strokes and objects)"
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
                <span aria-hidden style={{ fontSize: 10, opacity: 0.6 }}>
                  ▾
                </span>
              </button>
            )}
            {tool === "shape" &&
              SHAPE_KINDS.map((k) => (
                <ToolButton
                  key={k}
                  label={`Shape: ${SHAPE_LABELS[k]}`}
                  active={k === shape}
                  onClick={() => updateSettings({ shape: k })}
                >
                  <ShapeKindIcon kind={k} />
                </ToolButton>
              ))}
            {tool === "shape" && <Divider />}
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
                      isHighlighter ? "highlighter" : "pen",
                      "var(--color-text)"
                    ),
                    opacity: isHighlighter ? 0.75 : 1,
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
            color: confirmClear ? "var(--color-danger-text)" : "var(--color-text-muted)",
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
            color: "var(--color-on-accent)",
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
  id,
  x,
  y,
  stamp,
  color,
  fontPx,
  notation,
  opacity = 1,
}: {
  id?: string;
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
      data-ink-stamp={id}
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

const SHAPE_LABELS: Record<InkShapeKind, string> = {
  line: "line",
  arrow: "arrow",
  ellipse: "ellipse",
  rect: "rectangle",
};

const TextIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M5 6V4h14v2" />
    <path d="M12 4v16" />
    <path d="M9 20h6" />
  </svg>
);

const ShapesIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <circle cx="8" cy="9" r="5" />
    <rect x="11" y="12" width="9" height="8" rx="1" />
  </svg>
);

const ShapeKindIcon = ({ kind }: { kind: InkShapeKind }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    {kind === "line" && <path d="M5 19L19 5" />}
    {kind === "arrow" && <path d="M5 19L19 5M11 5h8v8" />}
    {kind === "ellipse" && <ellipse cx="12" cy="12" rx="9" ry="6" />}
    {kind === "rect" && <rect x="4" y="6" width="16" height="12" rx="1" />}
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
