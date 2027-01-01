/**
 * Fixing the score on the sheet. Notes: tap one (finger, Pencil or mouse), or
 * choose several, and change or delete them, or add one that's missing. Score: its time, key and bar
 * lines, all of it or from the bar tapped on, and its note values. The Fix button
 * that starts it is in the transport bar; the bar of tools docks where the drawing
 * one does.
 */
import { useMemo, type CSSProperties, type ReactNode, type RefObject } from "react";
import { usePickNotes } from "../../hooks/usePickNotes";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { keyName } from "../../utils/keyNames";
import { otherStaff, tieEnd, tripletOf } from "../../utils/scoreAdd";
import {
  NOTE_VALUES,
  anyCanLast,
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
import { DraggedBox, SeveralButton } from "./FixParts";
import { CANT_FIX, chosenNotes, dottedLength, lengthOf, useFixKeys } from "./fixTools";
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

  const box = usePickNotes(
    surfaceRef,
    hostRef,
    !!drawn,
    (x, y, more) => {
      const s = useScoreFix.getState();
      if (!drawn) return;
      if (s.page === "score") return s.setFrom(barAt(staves, x, y) || null);
      if (s.adding) {
        const spot = spotAt(staves, x, y);
        if (spot) s.fix({ kind: "place", spot, ticks: s.length });
        return;
      }
      const head = findHoveredNote(boxes, x, y);
      if (head) {
        const id = drawn.ids[boxes.indexOf(head)]!;
        if (id === null) useAppStore.setState({ notice: CANT_FIX });
        if (!more) return s.choose(id);
        if (id === null) return;
        // A rest chosen before isn't one of several notes
        if (s.chosen.some((c) => !score?.byId.get(c)?.pitch)) s.choose(null);
        return s.toggle(id);
      }
      const rest = more ? null : restAt(drawn.rests, x, y);
      s.choose(rest && drawn.restIds[drawn.rests.indexOf(rest)]!);
    },
    (around) => {
      const within = (b: SheetNoteBox) => {
        const x = b.x + b.w / 2 - around.x;
        const y = b.y + b.h / 2 - around.y;
        return x >= 0 && y >= 0 && x <= around.w && y <= around.h;
      };
      const { add } = useScoreFix.getState();
      add(boxes.flatMap((b, i) => (within(b) ? (drawn?.ids[i] ?? []) : [])));
    }
  );
  useFixKeys(fixing);

  if (!fixing || !score) return null;
  const notes = chosenNotes(score, chosen);
  const picked = new Set(chosen);
  const rings = drawn
    ? [
        ...boxes.flatMap((b, i) =>
          picked.has(drawn.ids[i] ?? -1)
            ? { x: b.x + b.w / 2, y: b.y + b.h / 2, size: Math.max(b.w, b.h) + 12 }
            : []
        ),
        ...drawn.rests.flatMap((r, i) =>
          picked.has(drawn.restIds[i] ?? -1) ? { x: r.x, y: r.y, size: 34 } : []
        ),
      ]
    : [];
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
      {rings.map((ring, i) => (
        <div
          key={i}
          data-testid="fix-chosen"
          style={{
            position: "absolute",
            left: offsetX + ring.x,
            top: offsetY + ring.y,
            width: ring.size,
            height: ring.size,
            transform: "translate(-50%, -50%)",
            borderRadius: 10,
            border: "2px solid var(--color-accent)",
            boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-accent) 25%, transparent)",
            pointerEvents: "none",
            zIndex: 6,
          }}
        />
      ))}
      {box && <DraggedBox box={box} x={offsetX} y={offsetY} />}
      <SheetDock areaRef={areaRef} below={dockBelow}>
        {(style) => <FixToolbar score={score} notes={notes} style={style} />}
      </SheetDock>
    </>
  );
}

const ROW: CSSProperties = { display: "flex", alignItems: "center", gap: 4 };

function FixToolbar({
  score,
  notes,
  style,
}: {
  score: Score;
  notes: ScoreNote[];
  style: CSSProperties;
}) {
  const { undo, redo, setFixing, setPage, setFrom } = useScoreFix.getState();
  const page = useScoreFix((s) => s.page);
  const adding = useScoreFix((s) => s.adding);
  const from = useScoreFix((s) => s.from);
  const canUndo = useScoreFix((s) => s.past.length > 0);
  const canRedo = useScoreFix((s) => s.future.length > 0);

  const note = notes[0];
  let what = "Tap a note or a rest";
  if (notes.length > 1) what = `${notes.length} notes`;
  else if (note?.pitch) what = pitchLabel(note.pitch);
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
        minWidth: "min(680px, calc(100vw - 16px))",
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
      {page === "notes" ? <NoteTools score={score} notes={notes} /> : <ScoreTools score={score} />}
    </div>
  );
}

function NoteTools({ score, notes: chosen }: { score: Score; notes: ScoreNote[] }) {
  const { fix, setAdding, setLength } = useScoreFix.getState();
  const adding = useScoreFix((s) => s.adding);
  const length = useScoreFix((s) => s.length);

  const notes = chosen.filter((n) => n.pitch);
  const note = notes.length === 1 ? notes[0] : null;
  const isRest = chosen.length === 1 && !note;
  // While adding, the lengths are of the notes to come
  const ticks = adding ? length : lengthOf(chosen);
  const value = writtenValue(ticks);
  const dotted = dottedLength(ticks);
  const canLast = (to: number) =>
    adding ||
    (note
      ? to <= longest(score, note) /* also the length it has: it takes the dot off */
      : value?.ticks === to || anyCanLast(score, notes, to));
  const toLength = (to: number) => (adding ? setLength(to) : fix({ kind: "length", ticks: to }));
  const can = (by: 1 | -1) =>
    notes.some((n) => fixedPitch(score, n, { kind: "step", by }) !== null);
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
      <SeveralButton />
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
        const on = notes.length > 0 && notes.every((n) => n.pitch?.alter === alter);
        return (
          <ToolButton
            key={name}
            label={name[0]!.toUpperCase() + name.slice(1)}
            active={on}
            disabled={!on && !notes.some((n) => fixedPitch(score, n, { kind: "alter", alter }))}
            onClick={() => !on && fix({ kind: "alter", alter })}
          >
            <Glyph name={name} />
          </ToolButton>
        );
      })}
      <Divider />
      {NOTE_VALUES.map((v, i) => {
        const on = value?.name === v.name;
        return (
          <ToolButton
            key={v.name}
            label={`${v.name[0]!.toUpperCase()}${v.name.slice(1)} note (${i + 1})`}
            active={on}
            disabled={!canLast(v.ticks)}
            onClick={() => (!on || value.dot) && toLength(v.ticks)}
          >
            <Glyph name={v.name} />
          </ToolButton>
        );
      })}
      <ToolButton
        label="Dotted (.)"
        active={!!value?.dot}
        disabled={!dotted || !canLast(dotted)}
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
        label="Move to the other hand (H)"
        disabled={!notes.some((n) => otherStaff(score, n))}
        onClick={() => fix({ kind: "hand" })}
      >
        <Icon d="M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4" />
      </ToolButton>
      <ToolButton
        label={`Delete ${notes.length > 1 ? "these notes" : "this note"} (Delete)`}
        disabled={!notes.length}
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
            if (t !== now) fix({ kind: "time", from, beats: beats!, type: type! });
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
