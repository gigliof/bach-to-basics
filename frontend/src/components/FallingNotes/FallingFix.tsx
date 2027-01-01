/**
 * Fixing on the falling notes: tap one, or choose several, and give them to the
 * other hand. The notes chosen are the sheet's (store/scoreFix.ts), so with both
 * in view the sheet's own bar has the rest of the tools.
 */
import { useEffect, useMemo, type RefObject } from "react";
import { usePickNotes } from "../../hooks/usePickNotes";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { otherStaff } from "../../utils/scoreAdd";
import { pitchLabel } from "../../utils/scoreFix";
import { howPlayed } from "../../utils/scoreReplay";
import { heardNotes, readScore } from "../../utils/scoreXml";
import { Segmented } from "../Dialog/Dialog";
import { DoneButton, ToolButton, UndoIcon } from "../SheetMusic/SheetToolbar";
import { DraggedBox, SeveralButton } from "../SheetMusic/FixParts";
import { CANT_FIX, chosenNotes, useFixKeys } from "../SheetMusic/fixTools";
import { TOOLBAR } from "../SheetMusic/sheetToolbarStyle";
import type { FallingNotesRenderer } from "./FallingNotesRenderer";

type Hand = "left" | "right";

export function FallingFix({
  containerRef,
  rendererRef,
  alone,
}: {
  containerRef: RefObject<HTMLElement | null>;
  rendererRef: RefObject<FallingNotesRenderer | null>;
  /** Without the sheet above, which has its own bar */
  alone: boolean;
}) {
  const doc = useAppStore((s) => s.document);
  const theme = useAppStore((s) => s.settings.theme);
  const colorTheme = useAppStore((s) => s.settings.colorTheme);
  const page = useScoreFix((s) => s.page);
  const adding = useScoreFix((s) => s.adding);
  const chosen = useScoreFix((s) => s.chosen);
  const canUndo = useScoreFix((s) => s.past.length > 0);
  const canRedo = useScoreFix((s) => s.future.length > 0);

  // Which note of the score each falling note is
  const played = useMemo(() => {
    if (!doc?.musicXml) return null;
    const score = readScore(doc.musicXml);
    const heard = heardNotes(score);
    const { notes } = howPlayed(score, heard, doc);
    const events = [...notes].flatMap(([id, times]) =>
      [...times.values()].map((event) => ({ id, event }))
    );
    return {
      score,
      events,
      idOf: new Map(events.map(({ id, event }) => [event.id, id])),
      /** The first note of the tie each is in */
      first: new Map(heard.flatMap((h) => h.ids.map((id) => [id, h.id] as const))),
    };
  }, [doc]);

  // What only the sheet can do ends where there's no sheet
  useEffect(() => {
    if (!alone) return;
    const s = useScoreFix.getState();
    if (s.page !== "notes") s.setPage("notes");
    if (s.adding) s.setAdding(false);
  }, [alone, page, adding]);

  const ringed = useMemo(() => {
    const ids = new Set(chosen.map((id) => played?.first.get(id)));
    return (played?.events ?? []).filter((e) => ids.has(e.id)).map((e) => e.event);
  }, [played, chosen]);

  useEffect(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue("--color-accent");
    rendererRef.current?.setChosen(new Set(ringed.map((e) => e.id)), color.trim() || "#8360cc");
  }, [rendererRef, ringed, theme, colorTheme]);
  useEffect(() => {
    const renderer = rendererRef.current;
    return () => renderer?.setChosen(new Set(), "#8360cc");
  }, [rendererRef]);

  const box = usePickNotes(
    containerRef,
    containerRef,
    !!played && page === "notes" && !adding,
    (x, y, more) => {
      const s = useScoreFix.getState();
      const at = rendererRef.current?.noteAt(x, y);
      if (!at) return s.choose(null);
      const id = played?.idOf.get(at) ?? null;
      if (id === null) useAppStore.setState({ notice: CANT_FIX });
      if (!more) return s.choose(id);
      if (id === null) return;
      if (s.chosen.some((c) => !played?.score.byId.get(c)?.pitch)) s.choose(null);
      // It may have been chosen on the sheet by another note of its tie
      const same = s.chosen.find((c) => played?.first.get(c) === id);
      s.toggle(same ?? id);
    },
    (around) =>
      useScoreFix
        .getState()
        .add(rendererRef.current?.notesIn(around).flatMap((e) => played?.idOf.get(e) ?? []) ?? [])
  );
  useFixKeys(alone, true);

  if (!played) return null;
  const notes = chosenNotes(played.score, chosen).filter((n) => n.pitch);
  const canMove = notes.some((n) => otherStaff(played.score, n));
  const hands = new Set(ringed.map((e) => e.hand));
  const hand = hands.size === 1 ? [...hands][0] : "unknown";
  const { undo, redo, setFixing, fix } = useScoreFix.getState();
  const giveTo = (to: Hand) => {
    const there = new Set(ringed.filter((e) => e.hand === to).map((e) => played.idOf.get(e.id)));
    const others = chosen.filter((id) => !there.has(played.first.get(id)));
    if (others.length) fix({ kind: "hand" }, others);
  };
  const option = (value: Hand, label: string) => ({
    value: value as Hand | "unknown",
    label,
    disabled: !canMove,
    title: "H gives a note to the other hand",
  });

  return (
    <>
      {box && <DraggedBox box={box} x={0} y={0} />}
      {alone && (
        <div
          data-sheet-control
          data-testid="falling-fix-toolbar"
          role="toolbar"
          aria-label="Change hands"
          style={{
            ...TOOLBAR,
            position: "absolute",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 7,
            width: "max-content",
            whiteSpace: "nowrap",
          }}
        >
          <SeveralButton />
          <Segmented
            label="Hand that plays it"
            value={hand!}
            onChange={(to) => to !== "unknown" && giveTo(to)}
            options={[option("left", "Left hand"), option("right", "Right hand")]}
          />
          <span
            aria-live="polite"
            data-testid="fix-what"
            style={{
              minWidth: "min(96px, calc(100vw - 350px))", // on a phone, room for Done
              padding: "0 4px",
              textAlign: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--color-text-muted)",
              whiteSpace: "nowrap",
            }}
          >
            {notes.length > 1
              ? `${notes.length} notes`
              : notes[0]?.pitch
                ? pitchLabel(notes[0].pitch)
                : "Tap a note"}
          </span>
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
      )}
    </>
  );
}
