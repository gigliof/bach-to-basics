/**
 * Fixing the score on the sheet. Notes: tap one (finger, Pencil or mouse) and
 * change it or delete it, or add one that's missing. Score: its time, key and bar
 * lines, all of it or from the bar tapped on, and its note values. The Fix button
 * that starts it is in the transport bar; the bar of tools docks where the drawing
 * one does.
 */
import { useEffect, useMemo, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { keyName } from "../../utils/keyNames";
import { otherStaff, tieEnd, tripletOf } from "../../utils/scoreAdd";
import {
  NOTE_VALUES,
  fixedPitch,
  longest,
  notesOnSheet,
  pitchLabel,
  writtenValue,
} from "../../utils/scoreFix";
import { canMoveBars, canScale } from "../../utils/scoreBars";
import { signsAt } from "../../utils/scoreSigns";
import { readScore, type Score, type ScoreNote } from "../../utils/scoreXml";
import { findHoveredNote, type SheetNoteBox } from "../../utils/sheetNoteLabels";
import {
  barAround,
  barAt,
  restAt,
  restBoxes,
  spotAt,
  type StaffBox,
} from "../../utils/sheetStaves";
import { Segmented } from "../Dialog/Dialog";
import { ChoiceMenu } from "../Exercises/ChoiceMenu";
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
  triplet: ["\uE883", 0, 0, 1.2, 1.5],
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
  staves,
  boxesXml,
  surfaceRef,
  hostRef,
  areaRef,
  offsetX,
  offsetY,
  dockBelow,
}: {
  boxes: SheetNoteBox[];
  staves: StaffBox[];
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
  const from = useScoreFix((s) => s.from);
  const xml = useAppStore((s) => s.document?.musicXml ?? null);
  const score = useMemo(() => (fixing && xml ? readScore(xml) : null), [fixing, xml]);
  // Which note of the score each head is, and each rest. While the sheet is drawn
  // again after a fix, its boxes are still the old ones
  const drawn = useMemo(() => {
    if (!score || boxesXml !== xml) return null;
    const rests = restBoxes(staves);
    const ids = notesOnSheet(score, [
      ...boxes.map((b) => b.place),
      ...rests.map((r) => ({ ...r, midi: null })),
    ]);
    return { ids: ids.slice(0, boxes.length), rests, restIds: ids.slice(boxes.length) };
  }, [score, boxes, staves, boxesXml, xml]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !drawn) return;
    const tap = (x: number, y: number) => {
      const s = useScoreFix.getState();
      if (s.page === "score") return s.setFrom(barAt(staves, x, y) || null);
      if (s.adding) {
        const spot = spotAt(staves, x, y);
        if (spot) s.fix({ kind: "place", spot, ticks: s.length });
        return;
      }
      const box = findHoveredNote(boxes, x, y);
      if (box) {
        const id = drawn.ids[boxes.indexOf(box)];
        s.choose(id);
        if (id === null)
          useAppStore.setState({
            notice: "This note can't be fixed here (a grace note, for example).",
          });
        return;
      }
      const rest = restAt(drawn.rests, x, y);
      s.choose(rest && drawn.restIds[drawn.rests.indexOf(rest)]);
    };
    // A tap acts on release, and only if it stayed put: a drag scrolls the score
    let press: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const control = (e.target as Element | null)?.closest?.("[data-sheet-control]");
      press = control || e.button !== 0 ? null : { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const start = press;
      press = null;
      const host = hostRef.current?.getBoundingClientRect();
      if (!start || start.id !== e.pointerId || !host) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
      tap(e.clientX - host.left, e.clientY - host.top);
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
  }, [boxes, staves, drawn, surfaceRef, hostRef]);

  useEffect(() => {
    if (!fixing) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const s = useScoreFix.getState();
      if (e.key === "Escape") return s.adding ? s.setAdding(false) : s.setFixing(false);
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
  const box = drawn && chosen !== null ? boxes[drawn.ids.indexOf(chosen)] : undefined;
  const rest = drawn && chosen !== null ? drawn.rests[drawn.restIds.indexOf(chosen)] : undefined;
  const ring = box
    ? { x: box.x + box.w / 2, y: box.y + box.h / 2, size: Math.max(box.w, box.h) + 12 }
    : rest && { x: rest.x, y: rest.y, size: 34 };
  const bar = drawn && from !== null ? barAround(staves, from) : null;

  return (
    <>
      {bar && (
        <div
          data-testid="fix-bar"
          style={{
            position: "absolute",
            left: offsetX + bar.x,
            top: offsetY + bar.y - 8,
            width: bar.w,
            height: bar.h + 16,
            boxSizing: "border-box",
            borderRadius: 6,
            border: "2px solid var(--color-accent)",
            pointerEvents: "none",
            zIndex: 6,
          }}
        />
      )}
      {ring && (
        <div
          data-testid="fix-chosen"
          style={{
            position: "absolute",
            left: offsetX + ring.x,
            top: offsetY + ring.y,
            width: ring.size,
            height: ring.size,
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

const ROW: CSSProperties = { display: "flex", alignItems: "center", gap: 4 };

function FixToolbar({
  score,
  note,
  style,
}: {
  score: Score;
  note: ScoreNote | null;
  style: CSSProperties;
}) {
  const { undo, redo, setFixing, setPage, setFrom } = useScoreFix.getState();
  const page = useScoreFix((s) => s.page);
  const adding = useScoreFix((s) => s.adding);
  const from = useScoreFix((s) => s.from);
  const canUndo = useScoreFix((s) => s.past.length > 0);
  const canRedo = useScoreFix((s) => s.future.length > 0);

  let what = "Tap a note or a rest";
  if (note?.pitch) what = pitchLabel(note.pitch);
  else if (note) what = "Rest";
  else if (adding) what = "Tap where it goes";

  return (
    <div
      data-sheet-control
      data-testid="fix-toolbar"
      role="toolbar"
      aria-label="Fix the score"
      style={{
        ...style,
        ...TOOLBAR,
        flexDirection: "column",
        alignItems: "stretch",
        // As wide on both pages, so Done stays where it is
        width: "max-content",
        minWidth: "min(642px, calc(100vw - 16px))",
        boxSizing: "border-box",
        overflowX: "visible", // the menus open over it; the notes' tools scroll instead
      }}
    >
      <div style={ROW}>
        <Segmented
          label="What to fix"
          value={page}
          onChange={setPage}
          options={[
            { value: "notes", label: "Notes" },
            { value: "score", label: "Score" },
          ]}
        />
        {page === "score" ? (
          <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
            <ChoiceMenu
              up
              label="Where it changes"
              value={from ?? 0}
              options={(score.parts[0] ?? []).map((_, i) => ({
                value: i,
                label: i ? `From bar ${i + 1}` : "Whole song",
              }))}
              onChange={(bar) => setFrom(bar || null)}
            />
          </div>
        ) : (
          <span
            aria-live="polite"
            data-testid="fix-what"
            style={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              padding: "0 4px",
              textAlign: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--color-text-muted)",
              whiteSpace: "nowrap",
            }}
          >
            {what}
          </span>
        )}
        <ToolButton label="Undo" disabled={!canUndo} onClick={undo}>
          <UndoIcon />
        </ToolButton>
        <ToolButton label="Redo" disabled={!canRedo} onClick={redo}>
          <UndoIcon flip />
        </ToolButton>
        <DoneButton
          testId="fix-done"
          title="Stop fixing the score (Esc)"
          onClick={() => setFixing(false)}
        />
      </div>
      {page === "notes" ? <NoteTools score={score} note={note} /> : <ScoreTools score={score} />}
    </div>
  );
}

function NoteTools({ score, note: chosen }: { score: Score; note: ScoreNote | null }) {
  const { fix, setAdding, setLength } = useScoreFix.getState();
  const adding = useScoreFix((s) => s.adding);
  const length = useScoreFix((s) => s.length);

  const note = chosen?.pitch ? chosen : null;
  const isRest = !!chosen && !note;
  // While adding, the lengths are of the notes to come
  const room = adding ? Infinity : note ? longest(score, note) : 0;
  const ticks = adding
    ? length
    : (chosen?.duration ?? 0) * (chosen?.tuplet ? 1.5 : 1); /* as it's written */
  const value = writtenValue(ticks);
  const dotted = value && (value.dot ? value.ticks : value.ticks * 1.5);
  const toLength = (to: number) => (adding ? setLength(to) : fix({ kind: "length", ticks: to }));
  const can = (by: 1 | -1) => !!note && fixedPitch(score, note, { kind: "step", by }) !== null;
  const triplet = note && tripletOf(score, note);

  return (
    <div style={{ ...ROW, overflowX: "auto" }}>
      <ToolButton
        label={isRest ? "Put a note in place of this rest" : "Add notes: tap where they go"}
        active={adding}
        onClick={() => (isRest ? fix({ kind: "fill" }) : setAdding(!adding))}
      >
        <Icon d="M12 5v14M5 12h14" />
      </ToolButton>
      <Divider />
      <ToolButton
        label="Higher (up arrow)"
        disabled={!can(1)}
        onClick={() => fix({ kind: "step", by: 1 })}
      >
        <Icon d="M12 19V5M6 11l6-6 6 6" />
      </ToolButton>
      <ToolButton
        label="Lower (down arrow)"
        disabled={!can(-1)}
        onClick={() => fix({ kind: "step", by: -1 })}
      >
        <Icon d="M12 5v14M6 13l6 6 6-6" />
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
      {NOTE_VALUES.map((v) => {
        const on = value?.name === v.name;
        return (
          <ToolButton
            key={v.name}
            label={`${v.name[0].toUpperCase()}${v.name.slice(1)} note`}
            active={on}
            disabled={!room || v.ticks > room}
            onClick={() => (!on || value.dot) && toLength(v.ticks)}
          >
            <Glyph name={v.name} />
          </ToolButton>
        );
      })}
      <ToolButton
        label="Dotted"
        active={!!value?.dot}
        disabled={!room || !dotted || dotted > room}
        onClick={() => dotted && toLength(dotted)}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3.4" fill="currentColor" />
        </svg>
      </ToolButton>
      <ToolButton
        label="Triplet: this note and the next two"
        active={!!triplet?.on}
        disabled={!triplet}
        onClick={() => fix({ kind: "triplet" })}
      >
        <Glyph name="triplet" />
      </ToolButton>
      <ToolButton
        label="Tie to the next note"
        active={!!note?.tieStart}
        disabled={!note || (!note.tieStart && !tieEnd(score, note))}
        onClick={() => fix({ kind: "tie" })}
      >
        <Icon d="M3 9q9 9 18 0" />
      </ToolButton>
      <Divider />
      <ToolButton
        label="Move to the other hand"
        disabled={!note || !otherStaff(score, note)}
        onClick={() => fix({ kind: "hand" })}
      >
        <Icon d="M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4" />
      </ToolButton>
      <ToolButton
        label="Delete this note (Delete)"
        disabled={!note}
        onClick={() => fix({ kind: "delete" })}
      >
        <Icon d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
      </ToolButton>
    </div>
  );
}

const TIMES = ["2/4", "3/4", "4/4", "5/4", "2/2", "3/8", "6/8", "9/8", "12/8"];

function ScoreTools({ score }: { score: Score }) {
  const { fix, restore } = useScoreFix.getState();
  const from = useScoreFix((s) => s.from);
  const isFixed = useAppStore((s) => !!s.document?.scoreSnapshot);
  const scale = useAppStore((s) => s.document?.keySignature?.scale ?? "major");
  const { time, fifths } = signsAt(score, from);
  const now = `${time.beats}/${time.type}`;
  const movable = useMemo(() => canMoveBars(score), [score]);
  const scalable = useMemo(() => ({ 0.5: canScale(score, 0.5), 2: canScale(score, 2) }), [score]);
  const pretty = (key: string) => key.replace("b", "♭").replace("#", "♯");

  return (
    <div style={{ ...ROW, flexWrap: "wrap", justifyContent: "center", minHeight: 34 }}>
      <Setting name="Time">
        <ChoiceMenu
          up
          label="Time signature"
          value={now}
          options={[...new Set([...TIMES, now])].map((t) => ({ value: t, label: t }))}
          onChange={(t) => {
            const [beats, type] = t.split("/").map(Number);
            if (t !== now) fix({ kind: "time", from, beats, type });
          }}
        />
      </Setting>
      <Setting name="Key">
        <ChoiceMenu
          up
          label="Key signature"
          value={fifths}
          options={Array.from({ length: 15 }, (_, i) => ({
            value: i - 7,
            label: `${pretty(keyName(i - 7, scale))} ${scale}`,
          }))}
          onChange={(k) => k !== fifths && fix({ kind: "key", from, fifths: k })}
        />
      </Setting>
      <Setting name="Bar lines">
        {([-1, 1] as const).map((by) => (
          <ToolButton
            key={by}
            label={
              movable
                ? `Move the bar lines a beat ${by < 0 ? "earlier" : "later"}`
                : "Bar lines can't move in a score with repeats"
            }
            disabled={!movable}
            onClick={() => fix({ kind: "bars", from, by })}
          >
            <Icon d={by < 0 ? "M19 12H5M11 6l-6 6 6 6" : "M5 12h14M13 6l6 6-6 6"} />
          </ToolButton>
        ))}
      </Setting>
      <Setting name="Note values">
        {([0.5, 2] as const).map((by) => (
          <ToolButton
            key={by}
            label={
              !movable
                ? "Note values can't change in a score with repeats"
                : from !== null
                  ? "Note values change in the whole song only"
                  : `Write every note ${by < 1 ? "half" : "twice"} as long, to sound the same`
            }
            disabled={from !== null || !scalable[by]}
            onClick={() => fix({ kind: "values", by })}
          >
            <span style={{ fontSize: 14, fontWeight: 600 }}>{by < 1 ? "÷2" : "×2"}</span>
          </ToolButton>
        ))}
      </Setting>
      <ConfirmButton
        testId="fix-restore"
        label="Restore"
        confirm="Restore all?"
        title="Put the score back as it was imported (Undo brings the fixes back)"
        disabled={!isFixed}
        onConfirm={restore}
      />
    </div>
  );
}

const Setting = ({ name, children }: { name: string; children: ReactNode }) => (
  <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
    <span aria-hidden="true" style={{ color: "var(--color-text-muted)", paddingLeft: 6 }}>
      {name}
    </span>
    {children}
  </span>
);

const Icon = ({ d }: { d: string }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d={d} />
  </svg>
);
