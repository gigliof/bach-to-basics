/**
 * Note reading cards: a note on the staff, to find on the piano. A round is
 * ROUND cards; a note you miss comes back a few cards later.
 */
import { isBlackKey } from "@bach-to-basics/shared";
import { LETTERS, spell, type Pitch } from "./musicTheory";

export type Clef = "treble" | "bass";
export type ClefChoice = Clef | "both";

export interface ReadingCard {
  clef: Clef;
  pitch: Pitch;
}

export const ROUND = 20;
/** A missed note comes back after this many others */
const COMES_BACK_AFTER = 3;

/** The notes of each grade (MIDI, lowest and highest), with sharps and flats from Grade 3 */
const RANGES: { treble: [number, number]; bass: [number, number]; accidentals: boolean }[] = [
  { treble: [60, 67], bass: [48, 55], accidentals: false }, // five fingers on C
  { treble: [60, 79], bass: [41, 60], accidentals: false }, // the staff and middle C
  { treble: [57, 81], bass: [40, 64], accidentals: false },
  { treble: [57, 81], bass: [40, 64], accidentals: true },
  { treble: [55, 84], bass: [36, 65], accidentals: true }, // two ledger lines
  { treble: [53, 88], bass: [33, 67], accidentals: true }, // three
];

const NATURALS = [0, 2, 4, 5, 7, 9, 11];

/** Every card of a grade */
export function readingCards(level: number, clefs: ClefChoice): ReadingCard[] {
  const { accidentals, ...ranges } = RANGES[level]!;
  return (clefs === "both" ? (["treble", "bass"] as const) : [clefs]).flatMap((clef) => {
    const [low, high] = ranges[clef];
    const cards: ReadingCard[] = [];
    for (let midi = low; midi <= high; midi++) {
      if (!isBlackKey(midi)) {
        cards.push({ clef, pitch: spell(midi, LETTERS[NATURALS.indexOf(midi % 12)]!) });
      } else if (accidentals) {
        // A black key is read both ways: as a sharp and as a flat
        for (const neighbour of [midi - 1, midi + 1])
          if (neighbour >= low && neighbour <= high)
            cards.push({ clef, pitch: spell(midi, LETTERS[NATURALS.indexOf(neighbour % 12)]!) });
      }
    }
    return cards;
  });
}

/** One card of a round, answered */
export interface Answer {
  card: ReadingCard;
  /** Right at the first key */
  right: boolean;
  /** From the card appearing to the first key */
  ms: number;
}

const same = (a: ReadingCard, b: ReadingCard) =>
  a.clef === b.clef && a.pitch.midi === b.pitch.midi && a.pitch.step === b.pitch.step;

/** The next card of a round: a missed one whose turn has come, or a new one */
export function nextCard(
  cards: ReadingCard[],
  answers: Answer[],
  random: () => number = Math.random
): ReadingCard {
  const due = answers[answers.length - 1 - COMES_BACK_AFTER];
  if (due && !due.right && !answers.slice(-COMES_BACK_AFTER).some((a) => same(a.card, due.card)))
    return due.card;
  // Never the same key twice running; ones not seen in this round come first
  const last = answers[answers.length - 1]?.card.pitch.midi;
  const others = cards.filter((c) => c.pitch.midi !== last);
  const unseen = others.filter((c) => !answers.some((a) => same(a.card, c)));
  const from = unseen.length ? unseen : others;
  return from[Math.floor(random() * from.length)]!;
}

export interface RoundResult {
  right: number;
  total: number;
  /** The usual time to find a note: half of the right ones were quicker */
  ms: number | null;
}

export function roundResult(answers: Answer[]): RoundResult {
  const times = answers
    .filter((a) => a.right)
    .map((a) => a.ms)
    .sort((a, b) => a - b);
  return {
    right: times.length,
    total: answers.length,
    ms: times.length ? times[Math.floor((times.length - 1) / 2)]! : null,
  };
}

/** The notes missed in a round, each once */
export const missedCards = (answers: Answer[]): ReadingCard[] =>
  answers
    .filter((a) => !a.right)
    .map((a) => a.card)
    .filter((c, i, all) => all.findIndex((o) => same(o, c)) === i);

// ── Best rounds, on this device ───────────────────────────────────────────────

export const READING_KEY = "b2b-note-reading";
const bestKey = (level: number, clefs: ClefChoice) => `${level}:${clefs}`;

function loadBests(): Record<string, RoundResult> {
  try {
    const all = JSON.parse(localStorage.getItem(READING_KEY) ?? "{}") as unknown;
    return all && typeof all === "object" ? (all as Record<string, RoundResult>) : {};
  } catch {
    return {};
  }
}

export const bestRound = (level: number, clefs: ClefChoice): RoundResult | null =>
  loadBests()[bestKey(level, clefs)] ?? null;

/** More right notes win; with as many, the quicker round */
export const isBetterRound = (a: RoundResult, b: RoundResult | null) =>
  !b || a.right > b.right || (a.right === b.right && (a.ms ?? Infinity) < (b.ms ?? Infinity));

/** Keeps the round if it's the best one; says whether it was */
export function saveRound(level: number, clefs: ClefChoice, result: RoundResult): boolean {
  const all = loadBests();
  if (!result.right || !isBetterRound(result, all[bestKey(level, clefs)] ?? null)) return false;
  try {
    localStorage.setItem(READING_KEY, JSON.stringify({ ...all, [bestKey(level, clefs)]: result }));
  } catch {
    /* storage unavailable: just not remembered */
  }
  return true;
}

/** "18/20 · 1.4 s" */
export const roundLabel = ({ right, total, ms }: RoundResult) =>
  `${right}/${total}${ms === null ? "" : ` · ${(ms / 1000).toFixed(1)} s`}`;
