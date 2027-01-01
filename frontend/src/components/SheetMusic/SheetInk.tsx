import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type {
  InkColor,
  InkMark,
  InkShapeKind,
  InkStampKind,
  InkStroke,
  InkTool,
} from "@bach-to-basics/shared";
import { useAppStore } from "../../store/useAppStore";
import { type InkToolChoice } from "../../store/settings";
import type { SheetBarBox } from "../../utils/sheetEditing";
import {
  HIGHLIGHTER_SIZES,
  PEN_SIZES,
  SHAPE_SIZES,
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
  isStamp,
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
import { SheetDock } from "./SheetToolbar";
import { InkToolbar } from "./InkToolbar";
import { HIGHLIGHTER_OPACITY, MUSIC_FONT, currentShape, currentStamp } from "./inkTools";
import { StampGlyph } from "./StampGlyph";

/** The eraser's reach around the Pencil tip, in pixels */
const ERASER_RADIUS = 10;
/** A press that moves less than this is a tap, not a drag (pixels) */
const DRAG_SLOP = 4;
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
  /** Both view: the toolbar sits under the strip rather than inside it */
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
      const [x0, y0] = active.points[0]!;
      const [x, y] = active.points[active.points.length - 1]!;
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
        else active.points = [active.points[0]!, p];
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
      const first = done.points[0]!;
      const [x, y] = done.points[done.points.length - 1]!;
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
            fontSizeAdjust: "none",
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
      {bars.length > 0 && inkMode && (
        <SheetDock areaRef={areaRef} below={dockBelow}>
          {(style) => <InkToolbar opensUp={!dockBelow} style={style} />}
        </SheetDock>
      )}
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
