/**
 * Fixing notes on the sheet: tap one (finger, Pencil or mouse) and change its
 * pitch, its accidental or its length, or delete it. The Fix button that starts
 * it is in the transport bar; the bar of tools docks where the drawing one does.
 */
import { useEffect, useMemo, type CSSProperties, type RefObject } from "react";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import {
  NOTE_VALUES,
  fixedPitch,
  longest,
  notesOnSheet,
  pitchLabel,
  writtenValue,
} from "../../utils/scoreFix";
import { readScore, type Score, type ScoreNote } from "../../utils/scoreXml";
import { findHoveredNote, type SheetNoteBox } from "../../utils/sheetNoteLabels";
import {
  ConfirmButton,
  Divider,
  DoneButton,
  SheetDock,
  ToolButton,
  UndoIcon,
} from "./SheetToolbar";
import { TOOLBAR, iconProps } from "./sheetToolbarStyle";

/** The family alphaTab registers Bravura under */
const MUSIC_FONT = "alphaTab";
/** Bravura's glyphs, with their box in staff spaces: left, bottom, right, top */
const GLYPHS = {
  whole: ["\uE1D2", 0, -0.5, 1.69, 0.5],
  half: ["\uE1D3", 0, -0.56, 1.32, 3.5],
  quarter: ["\uE1D5", 0, -0.56, 1.32, 3.5],
  eighth: ["\uE1D7", 0, -0.56, 2.13, 3.5],
  "16th": ["\uE1D9", 0, -0.56, 2.13, 3.5],
  flat: ["\uE260", 0, -0.7, 0.9, 1.76],
  natural: ["\uE261", 0, -1.34, 0.67, 1.36],
  sharp: ["\uE262", 0, -1.39, 1, 1.4],
} as const satisfies Record<string, readonly [string, number, number, number, number]>;

function Glyph({ name }: { name: keyof typeof GLYPHS }) {
  const [char, x0, y0, x1, y1] = GLYPHS[name];
  const size = 22;
  const space = size / 4; // a font's em is four staff spaces
  return (
    <svg width="24" height="24" aria-hidden="true" style={{ overflow: "visible" }}>
      <text
        x={12 - ((x0 + x1) / 2) * space}
        y={12 + ((y0 + y1) / 2) * space}
        fontFamily={MUSIC_FONT}
        fontSize={size}
        fill="currentColor"
      >
        {char}
      </text>
    </svg>
  );
}

export function SheetFix({
  boxes,
  boxesXml,
  surfaceRef,
  hostRef,
  areaRef,
  offsetX,
  offsetY,
  dockBelow,
}: {
  boxes: SheetNoteBox[];
  /** The score they were drawn from */
  boxesXml: string | null;
  /** Element that receives the pointer events (the sheet's wrapper) */
  surfaceRef: RefObject<HTMLElement | null>;
  /** alphaTab's host: the boxes are in its pixel space */
  hostRef: RefObject<HTMLElement | null>;
  /** The sheet's visible area: the bar docks to it */
  areaRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
  dockBelow: boolean;
}) {
  const fixing = useScoreFix((s) => s.fixing);
  const chosen = useScoreFix((s) => s.chosen);
  const xml = useAppStore((s) => s.document?.musicXml ?? null);
  const score = useMemo(() => (fixing && xml ? readScore(xml) : null), [fixing, xml]);
  // While the sheet is drawn again after a fix, its boxes are still the old ones
  const ids = useMemo(
    () =>
      score && boxesXml === xml
        ? notesOnSheet(
            score,
            boxes.map((b) => b.place)
          )
        : null,
    [score, boxes, boxesXml, xml]
  );

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !ids) return;
    // A tap acts on release, and only if it stayed put: a drag scrolls the score
    let press: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const control = (e.target as Element | null)?.closest?.("[data-sheet-control]");
      press = control || e.button !== 0 ? null : { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const from = press;
      press = null;
      const host = hostRef.current?.getBoundingClientRect();
      if (!from || from.id !== e.pointerId || !host) return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) return;
      const box = findHoveredNote(boxes, e.clientX - host.left, e.clientY - host.top);
      const id = box && ids[boxes.indexOf(box)];
      useScoreFix.getState().choose(id ?? null);
      if (box && id === null)
        useAppStore.setState({
          notice: "This note can't be fixed here (a grace note, for example).",
        });
    };
    const onCancel = () => {
      press = null;
    };
    surface.addEventListener("pointerdown", onDown);
    surface.addEventListener("pointerup", onUp);
    surface.addEventListener("pointercancel", onCancel);
    return () => {
      surface.removeEventListener("pointerdown", onDown);
      surface.removeEventListener("pointerup", onUp);
      surface.removeEventListener("pointercancel", onCancel);
    };
  }, [boxes, ids, surfaceRef, hostRef]);

  useEffect(() => {
    if (!fixing) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const s = useScoreFix.getState();
      if (e.key === "Escape") return s.setFixing(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return e.shiftKey ? s.redo() : s.undo();
      }
      if (s.chosen === null || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowUp") s.fix({ kind: "step", by: 1 });
      else if (e.key === "ArrowDown") s.fix({ kind: "step", by: -1 });
      else if (e.key === "Delete" || e.key === "Backspace") s.fix({ kind: "delete" });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fixing]);

  if (!fixing || !score) return null;
  const note = chosen === null ? null : (score.byId.get(chosen) ?? null);
  const box = ids && chosen !== null ? boxes[ids.indexOf(chosen)] : undefined;
  const ring = box && Math.max(box.w, box.h) + 12;

  return (
    <>
      {box && (
        <div
          data-testid="fix-chosen"
          style={{
            position: "absolute",
            left: offsetX + box.x + box.w / 2,
            top: offsetY + box.y + box.h / 2,
            width: ring,
            height: ring,
            transform: "translate(-50%, -50%)",
            borderRadius: 999,
            border: "2px solid var(--color-accent)",
            boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-accent) 25%, transparent)",
            pointerEvents: "none",
            zIndex: 6,
          }}
        />
      )}
      <SheetDock areaRef={areaRef} below={dockBelow}>
        {(style) => <FixToolbar score={score} note={note} style={style} />}
      </SheetDock>
    </>
  );
}

function FixToolbar({
  score,
  note,
  style,
}: {
  score: Score;
  note: ScoreNote | null;
  style: CSSProperties;
}) {
  const { fix, undo, redo, restore, setFixing } = useScoreFix.getState();
  const canUndo = useScoreFix((s) => s.past.length > 0);
  const canRedo = useScoreFix((s) => s.future.length > 0);
  const isFixed = useAppStore((s) => !!s.document?.scoreSnapshot);

  const room = note ? longest(score, note) : 0;
  const value = note && writtenValue(note.duration);
  const dotted = value && (value.dot ? value.ticks : value.ticks * 1.5);
  const can = (by: 1 | -1) => !!note && fixedPitch(score, note, { kind: "step", by }) !== null;

  return (
    <div
      data-sheet-control
      data-testid="fix-toolbar"
      role="toolbar"
      aria-label="Fix notes"
      style={{ ...style, ...TOOLBAR }}
    >
      <span
        aria-live="polite"
        style={{
          minWidth: 66,
          padding: "0 4px",
          textAlign: "center",
          fontSize: 12,
          fontWeight: 700,
          color: "var(--color-text-muted)",
          whiteSpace: "nowrap",
        }}
      >
        {note?.pitch ? pitchLabel(note.pitch) : "Tap a note"}
      </span>
      <ToolButton
        label="Higher (up arrow)"
        disabled={!can(1)}
        onClick={() => fix({ kind: "step", by: 1 })}
      >
        <ArrowIcon />
      </ToolButton>
      <ToolButton
        label="Lower (down arrow)"
        disabled={!can(-1)}
        onClick={() => fix({ kind: "step", by: -1 })}
      >
        <ArrowIcon down />
      </ToolButton>
      {([-1, 0, 1] as const).map((alter) => {
        const name = ({ [-1]: "flat", 0: "natural", 1: "sharp" } as const)[alter];
        const on = note?.pitch?.alter === alter;
        return (
          <ToolButton
            key={name}
            label={name[0].toUpperCase() + name.slice(1)}
            active={on}
            disabled={!note || (!on && !fixedPitch(score, note, { kind: "alter", alter }))}
            onClick={() => !on && fix({ kind: "alter", alter })}
          >
            <Glyph name={name} />
          </ToolButton>
        );
      })}
      <Divider />
      {NOTE_VALUES.map(({ name, ticks }) => {
        const on = value?.name === name;
        return (
          <ToolButton
            key={name}
            label={`${name[0].toUpperCase()}${name.slice(1)} note`}
            active={on}
            disabled={!room || ticks > room}
            onClick={() => (!on || value.dot) && fix({ kind: "length", ticks })}
          >
            <Glyph name={name} />
          </ToolButton>
        );
      })}
      <ToolButton
        label="Dotted"
        active={!!value?.dot}
        disabled={!room || !dotted || dotted > room}
        onClick={() => dotted && fix({ kind: "length", ticks: dotted })}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3.4" fill="currentColor" />
        </svg>
      </ToolButton>
      <Divider />
      <ToolButton
        label="Delete this note (Delete)"
        disabled={!note}
        onClick={() => fix({ kind: "delete" })}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
        </svg>
      </ToolButton>
      <ToolButton label="Undo" disabled={!canUndo} onClick={undo}>
        <UndoIcon />
      </ToolButton>
      <ToolButton label="Redo" disabled={!canRedo} onClick={redo}>
        <UndoIcon flip />
      </ToolButton>
      <ConfirmButton
        testId="fix-restore"
        label="Restore"
        confirm="Restore all?"
        title="Put the score back as it was imported (Undo brings the fixes back)"
        disabled={!isFixed}
        onConfirm={restore}
      />
      <DoneButton
        testId="fix-done"
        title="Stop fixing notes (Esc)"
        onClick={() => setFixing(false)}
      />
    </div>
  );
}

const ArrowIcon = ({ down = false }: { down?: boolean }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d={down ? "M12 5v14M6 13l6 6 6-6" : "M12 19V5M6 11l6-6 6 6"} />
  </svg>
);
