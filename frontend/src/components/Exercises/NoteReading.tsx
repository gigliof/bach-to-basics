/**
 * Note reading: a note on the staff, to find on the piano (yours, or the keys
 * drawn below it). A round has ROUND cards; a wrong key says what it was and
 * lets you try again, a second one shows the right key. The round then says
 * how many you got at the first try, how quickly, and which ones you missed.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isBlackKey } from "@bach-to-basics/shared";
import bus from "../../engine/EventBus";
import { syncEngine } from "../../engine/SyncEngine";
import { setPracticeSubject } from "../../hooks/usePracticeTracker";
import { useAppStore } from "../../store/useAppStore";
import { NOTE_READING_ID } from "../../utils/exerciseId";
import { LETTERS, pitchLabel, type Pitch } from "../../utils/musicTheory";
import {
  ROUND,
  bestRound,
  missedCards,
  nextCard,
  readingCards,
  roundLabel,
  roundResult,
  saveRound,
  type Answer,
  type ClefChoice,
  type ReadingCard,
} from "../../utils/noteReading";
import { DialogButton } from "../Dialog/Dialog";
import { Pill } from "../Library/LibraryView";

/** The right note stays this long, with its name, before the next one */
const NEXT_AFTER_MS = 600;

const SHARPS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
/** The name of a key, "C♯4" */
const keyName = (midi: number, flat = false) =>
  `${(flat ? FLATS : SHARPS)[midi % 12]}${Math.floor(midi / 12) - 1}`;
const cardName = ({ pitch }: ReadingCard) => `${pitchLabel(pitch)}${pitch.octave}`;

type Phase = "ready" | "asking" | "right" | "done";

interface Round {
  phase: Phase;
  card: ReadingCard | null;
  answers: Answer[];
  /** Wrong keys played on this card */
  wrong: number[];
  isBest: boolean;
}

const READY: Round = { phase: "ready", card: null, answers: [], wrong: [], isBest: false };

export function NoteReading({ level, clefs }: { level: number; clefs: ClefChoice }) {
  const [cards] = useState(() => readingCards(level, clefs));
  const [round, setRound] = useState<Round>(READY);
  // Keys arrive outside React, sometimes several in one go: this is the round now
  const now = useRef<Round>(READY);
  const shownAt = useRef(0);
  const timer = useRef(0);
  const update = useCallback((next: Round) => {
    now.current = next;
    setRound(next);
  }, []);

  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    shownAt.current = performance.now();
    update({ ...READY, phase: "asking", card: nextCard(cards, []) });
  }, [cards, update]);

  const play = useCallback(
    (midi: number) => {
      const r = now.current;
      if (r.phase === "ready") return start();
      if (r.phase !== "asking" || !r.card) return;
      const right = midi === r.card.pitch.midi;
      const answers = r.wrong.length
        ? r.answers // the first key is the one that counts
        : [...r.answers, { card: r.card, right, ms: performance.now() - shownAt.current }];
      if (!right) return update({ ...r, answers, wrong: [...r.wrong, midi] });

      update({ ...r, answers, phase: "right" });
      timer.current = window.setTimeout(() => {
        if (answers.length >= ROUND) {
          const isBest = saveRound(level, clefs, roundResult(answers));
          return update({ ...READY, phase: "done", answers, isBest });
        }
        shownAt.current = performance.now();
        update({ ...READY, phase: "asking", card: nextCard(cards, answers), answers });
      }, NEXT_AFTER_MS);
    },
    [cards, clefs, level, start, update]
  );

  useEffect(() => {
    // The song must not go on underneath, nor Wait mode take these keys as its own
    const { status, pause } = useAppStore.getState();
    if (status !== "stopped" && status !== "paused") pause();
    setPracticeSubject(NOTE_READING_ID);
    const onNote = ({ midi, audition }: { midi: number; audition?: boolean }) => {
      if (!audition) play(midi);
    };
    bus.on("input:note:on", onNote as never);
    return () => {
      bus.off("input:note:on", onNote as never);
      window.clearTimeout(timer.current);
      setPracticeSubject(null);
    };
  }, [play]);

  const { phase, card, answers, wrong, isBest } = round;
  const best = bestRound(level, clefs);
  const flat = !!card && card.pitch.alter < 0;
  const lastWrong = wrong[wrong.length - 1];
  const hint = phase === "asking" && wrong.length >= 2 && card ? card.pitch.midi : null;
  const message = (() => {
    if (phase === "ready") return "Play the note you see. Press Start, or any key on the piano.";
    if (phase === "right" && card) return cardName(card);
    if (phase !== "asking" || !card || lastWrong === undefined) return "";
    if (hint !== null) return `That was ${keyName(lastWrong, flat)}. This is ${cardName(card)}.`;
    return lastWrong % 12 === card.pitch.midi % 12
      ? "Right note, another octave. Try again."
      : `That was ${keyName(lastWrong, flat)}. Try again.`;
  })();
  const firstTries = answers.filter((a) => a.right).length;

  return (
    <section
      aria-label="Note reading"
      data-testid="note-reading"
      style={{
        padding: "14px 16px 16px",
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 32 }}>
        <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
          {phase === "asking" || phase === "right"
            ? `Note ${answers.length + (phase === "asking" && !wrong.length ? 1 : 0)} of ${ROUND} · ${firstTries} right`
            : `${ROUND} notes`}
        </span>
        {best && (
          <Pill tone="muted" title="Notes right at the first try, and the usual time to find one">
            Best {roundLabel(best)}
          </Pill>
        )}
        <span style={{ marginLeft: "auto" }}>
          {phase === "ready" && (
            <DialogButton primary onClick={start}>
              Start
            </DialogButton>
          )}
          {(phase === "asking" || phase === "right") && (
            <DialogButton
              onClick={() => {
                window.clearTimeout(timer.current);
                update(READY);
              }}
            >
              Stop
            </DialogButton>
          )}
        </span>
      </div>

      {phase === "done" ? (
        <Results answers={answers} isBest={isBest} onAgain={start} />
      ) : (
        <>
          <Staff
            clefs={clefs}
            card={card}
            color={
              phase === "right"
                ? "var(--color-success-text)"
                : wrong.length
                  ? "var(--color-danger-text)"
                  : "var(--color-text)"
            }
          />
          <p
            role="status"
            style={{
              minHeight: 20,
              margin: "4px 0 14px",
              textAlign: "center",
              fontSize: 13,
              fontWeight: phase === "right" ? 600 : 400,
              color: phase === "right" ? "var(--color-success-text)" : "var(--color-text-muted)",
            }}
          >
            {message}
          </p>
        </>
      )}
      <Keys cards={cards} hint={hint} />
    </section>
  );
}

function Results({
  answers,
  isBest,
  onAgain,
}: {
  answers: Answer[];
  isBest: boolean;
  onAgain: () => void;
}) {
  const { right, total, ms } = roundResult(answers);
  const missed = missedCards(answers);
  return (
    <div role="status" style={{ padding: "28px 0 32px", textAlign: "center" }}>
      <p style={{ fontSize: 28, fontWeight: 600, color: "var(--color-text)" }}>
        {right} of {total}
      </p>
      <p style={{ marginTop: 4, fontSize: 13, color: "var(--color-text-muted)" }}>
        right at the first try{ms !== null && `, in about ${(ms / 1000).toFixed(1)} s each`}
        {isBest && ". Your best round so far!"}
      </p>
      {missed.length > 0 && (
        <p style={{ marginTop: 12, fontSize: 13, color: "var(--color-text)" }}>
          To look at again: {missed.map((c) => `${cardName(c)} (${c.clef})`).join(", ")}
        </p>
      )}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
        <DialogButton primary onClick={onAgain} autoFocus>
          Another round
        </DialogButton>
      </div>
    </div>
  );
}

// ── The staff ─────────────────────────────────────────────────────────────────

/** Between two lines */
const SPACE = 12;
/** Room for three ledger lines */
const PAD = 4 * SPACE;
/** Between the two staves */
const GAP = 7 * SPACE;
const WIDTH = 260;
const NOTE_X = 150;

/** Staff position counted in steps from C0 */
const stepOf = (p: Pitch) => p.octave * 7 + LETTERS.indexOf(p.step);
/** The bottom line of each staff: E4 and G2 */
const BOTTOM = { treble: 30, bass: 18 };

// Bravura's glyphs (SMuFL); its em is the height of the staff
const GLYPH = { treble: "\uE050", bass: "\uE062", note: "\uE0A2", sharp: "\uE262", flat: "\uE260" };
const glyphStyle = { fontFamily: "alphaTab", fontSize: 4 * SPACE };

function Staff({
  clefs,
  card,
  color,
}: {
  clefs: ClefChoice;
  card: ReadingCard | null;
  color: string;
}) {
  const staves = clefs === "both" ? (["treble", "bass"] as const) : [clefs];
  const topOf = (i: number) => PAD + i * (4 * SPACE + GAP);
  const height = topOf(staves.length - 1) + 4 * SPACE + PAD;
  const note = card && {
    bottom: topOf(staves.indexOf(card.clef as never)) + 4 * SPACE,
    step: stepOf(card.pitch) - BOTTOM[card.clef],
    alter: card.pitch.alter,
  };
  // Lines the staff doesn't have: every other step below 0 and above 8
  const ledgers: number[] = [];
  if (note) {
    for (let s = -2; s >= note.step; s -= 2) ledgers.push(s);
    for (let s = 10; s <= note.step; s += 2) ledgers.push(s);
  }
  const line = { stroke: "var(--color-text-muted)", strokeWidth: 1.2 };
  return (
    <svg
      role="img"
      aria-label={card ? `A note on the ${card.clef} staff` : "An empty staff"}
      viewBox={`0 0 ${WIDTH} ${height}`}
      style={{ display: "block", width: "100%", maxWidth: 340, margin: "0 auto" }}
    >
      {staves.map((clef, i) => (
        <g key={clef}>
          {[0, 1, 2, 3, 4].map((l) => (
            <line
              key={l}
              x1={1}
              x2={WIDTH - 1}
              y1={topOf(i) + l * SPACE}
              y2={topOf(i) + l * SPACE}
              {...line}
            />
          ))}
          {/* Each clef sits on the line it names: G4 and F3 */}
          <text
            x={12}
            y={topOf(i) + (clef === "treble" ? 3 : 1) * SPACE}
            fill="var(--color-text)"
            style={glyphStyle}
          >
            {GLYPH[clef]}
          </text>
        </g>
      ))}
      {staves.length > 1 && (
        <line x1={1} x2={1} y1={topOf(0)} y2={topOf(1) + 4 * SPACE} {...line} />
      )}
      {note && (
        <g data-testid="reading-note">
          {ledgers.map((s) => (
            <line
              key={s}
              x1={NOTE_X - 6}
              x2={NOTE_X + 26}
              y1={note.bottom - (s * SPACE) / 2}
              y2={note.bottom - (s * SPACE) / 2}
              {...line}
            />
          ))}
          <g fill={color} style={glyphStyle}>
            {note.alter !== 0 && (
              <text x={NOTE_X - 20} y={note.bottom - (note.step * SPACE) / 2}>
                {note.alter > 0 ? GLYPH.sharp : GLYPH.flat}
              </text>
            )}
            <text x={NOTE_X} y={note.bottom - (note.step * SPACE) / 2}>
              {GLYPH.note}
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}

// ── The keys ──────────────────────────────────────────────────────────────────

/** The octaves the notes are in. Only the Cs have a name: the rest is the exercise */
function Keys({ cards, hint }: { cards: ReadingCard[]; hint: number | null }) {
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  /** Keys held down here, by pointer: let go when it leaves, or the screen closes */
  const held = useRef(new Map<number, number>());

  useEffect(() => {
    const down = ({ midi, audition }: { midi: number; audition?: boolean }) => {
      if (!audition) setPressed((p) => new Set(p).add(midi));
    };
    const up = ({ midi }: { midi: number }) =>
      setPressed((p) => new Set([...p].filter((m) => m !== midi)));
    bus.on("input:note:on", down as never);
    bus.on("input:note:off", up as never);
    const keys = held.current;
    return () => {
      bus.off("input:note:on", down as never);
      bus.off("input:note:off", up as never);
      for (const midi of keys.values()) syncEngine.stopMidi(midi);
      keys.clear();
    };
  }, []);

  const letGo = (pointer: number) => {
    const midi = held.current.get(pointer);
    if (midi === undefined) return;
    held.current.delete(pointer);
    syncEngine.stopMidi(midi);
  };

  const pitches = cards.map((c) => c.pitch.midi);
  const low = Math.floor(Math.min(...pitches) / 12) * 12;
  const high = Math.floor(Math.max(...pitches) / 12) * 12 + 11;
  const keys = Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const whites = keys.filter((m) => !isBlackKey(m));
  const width = 100 / whites.length;

  return (
    <div
      role="group"
      aria-label="Piano keys"
      style={{
        position: "relative",
        height: 130,
        maxWidth: whites.length * 48,
        margin: "0 auto",
        userSelect: "none",
        WebkitUserSelect: "none",
        touchAction: "none",
      }}
    >
      {keys.map((midi) => {
        const black = isBlackKey(midi);
        // White keys side by side; a black one over the line after the white below it
        const before = whites.filter((w) => w < midi).length;
        const lit = pressed.has(midi)
          ? "var(--color-success)"
          : hint === midi
            ? "var(--color-accent)"
            : null;
        return (
          <button
            key={midi}
            aria-label={keyName(midi)}
            data-midi={midi}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              held.current.set(e.pointerId, midi);
              void syncEngine.playMidi(midi, 90);
            }}
            onPointerUp={(e) => letGo(e.pointerId)}
            onPointerCancel={(e) => letGo(e.pointerId)}
            onPointerLeave={(e) => letGo(e.pointerId)}
            onClick={(e) => {
              // From the computer's keyboard (Enter, Space): there is no pointer
              if (e.detail !== 0) return;
              void syncEngine.playMidi(midi, 90);
              window.setTimeout(() => syncEngine.stopMidi(midi), 300);
            }}
            style={{
              position: "absolute",
              top: 0,
              left: `${(black ? before - 0.3 : before) * width}%`,
              width: `${(black ? 0.6 : 1) * width}%`,
              height: black ? "62%" : "100%",
              zIndex: black ? 1 : 0,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              padding: "0 0 6px",
              // The colours of the app's keyboard, the same in light and dark
              background: lit ?? (black ? "#1c1c24" : "#f5f5f0"),
              border: `1px solid ${black ? "#141419" : "#9a9a90"}`,
              borderRadius: "0 0 5px 5px",
              color: "#6b7280",
              fontSize: 10,
              fontFamily: "inherit",
              cursor: "pointer",
              touchAction: "none",
            }}
          >
            {midi % 12 === 0 ? keyName(midi) : ""}
          </button>
        );
      })}
    </div>
  );
}
