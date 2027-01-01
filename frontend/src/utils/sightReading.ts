/**
 * Short pieces to play at sight, written by the app: a melody over simple
 * chords, in phrases of four bars that end like phrases do (on the dominant
 * halfway, on the tonic at the end).
 *
 * Each grade has as many pieces as you like, numbered. A piece always comes
 * out the same for its grade, number and hands, so its score and settings can
 * be kept while the piece itself needs no storing. No fingers are given:
 * finding them is part of reading.
 */
import type { MusicDocument } from "@bach-to-basics/shared";
import { EXERCISE_ID_PREFIX } from "./exerciseId";
import { buildScore, type ExerciseNote, type ScoreEvent, type ScorePart } from "./exerciseScore";
import {
  EXERCISE_LEVELS,
  buildExercise,
  exerciseId,
  handsOf,
  type ExerciseSpec,
} from "./exercises";
import {
  SCALE_STEPS,
  keyFifths,
  keyLabel,
  letterAbove,
  spell,
  tonicPc,
  type Mode,
} from "./musicTheory";

export interface SightSpec {
  kind: "sight";
  /** Index in EXERCISE_LEVELS */
  level: number;
  /** From 1 */
  piece: number;
  hands: "right" | "left" | "both";
}

type Metre = "4/4" | "3/4" | "6/8";

/** Lengths of a bar's notes in eighths; negative for a rest */
type Rhythm = number[];

interface Grade {
  bars: number;
  metres: Metre[];
  /** Lowest and highest step of the melody, 0 being the tonic */
  range: [number, number];
  /** The widest step between two notes (1: the next one) */
  leap: number;
  /** How often it leaps where it could step */
  leaps: number;
  rhythms: Record<Metre, Rhythm[]>;
}

// Each grade adds rhythms to the ones before
const RHYTHMS: Record<Metre, Rhythm[]>[] = [
  {
    "4/4": [
      [4, 4],
      [2, 2, 4],
      [4, 2, 2],
      [2, 2, 2, 2],
    ],
    "3/4": [
      [4, 2],
      [2, 2, 2],
      [2, 4],
    ],
    "6/8": [],
  },
  {
    "4/4": [
      [1, 1, 2, 4],
      [2, 2, 1, 1, 2],
      [2, 1, 1, 4],
    ],
    "3/4": [
      [2, 1, 1, 2],
      [1, 1, 2, 2],
    ],
    "6/8": [],
  },
  {
    "4/4": [
      [3, 1, 4],
      [3, 1, 2, 2],
      [6, 2],
      [2, 2, 2, -2],
    ],
    "3/4": [
      [3, 1, 2],
      [2, 2, -2],
    ],
    "6/8": [],
  },
  {
    "4/4": [
      [1, 1, 1, 1, 2, 2],
      [2, -2, 2, 2],
      [2, 2, 3, 1],
    ],
    "3/4": [
      [1, 1, 1, 1, 2],
      [2, 3, 1],
    ],
    "6/8": [
      [3, 3],
      [2, 1, 3],
      [1, 1, 1, 3],
      [2, 1, 2, 1],
      [3, 2, 1],
    ],
  },
  {
    "4/4": [
      [1, 1, 1, 1, 1, 1, 2],
      [3, 1, 1, 1, 2],
      [2, 1, 1, 1, 1, 2],
    ],
    "3/4": [
      [1, 1, 1, 1, 1, 1],
      [3, 1, 1, 1],
    ],
    "6/8": [
      [1, 1, 1, 2, 1],
      [2, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
    ],
  },
  {
    "4/4": [
      [1, 1, 1, 1, 1, 1, 1, 1],
      [1, 2, 1, 2, 2],
      [-1, 1, 1, 1, 2, 2],
    ],
    "3/4": [
      [1, 2, 1, 2],
      [-1, 1, 1, 1, 1, 1],
    ],
    "6/8": [
      [-1, 1, 1, 2, 1],
      [1, 2, 3],
    ],
  },
];

const GRADES: Omit<Grade, "rhythms">[] = [
  { bars: 4, metres: ["4/4", "3/4"], range: [0, 4], leap: 2, leaps: 0.15 },
  { bars: 8, metres: ["4/4", "3/4"], range: [0, 4], leap: 2, leaps: 0.25 },
  { bars: 8, metres: ["4/4", "3/4"], range: [0, 5], leap: 3, leaps: 0.3 },
  { bars: 8, metres: ["4/4", "3/4", "6/8"], range: [-1, 7], leap: 4, leaps: 0.3 },
  { bars: 8, metres: ["4/4", "3/4", "6/8"], range: [-1, 8], leap: 5, leaps: 0.35 },
  { bars: 12, metres: ["4/4", "3/4", "6/8"], range: [-1, 9], leap: 7, leaps: 0.4 },
];

function gradeOf(level: number): Grade {
  const of = (m: Metre) => RHYTHMS.slice(0, level + 1).flatMap((r) => r[m]);
  // From the middle grades on, the plainest bars of the first ones give way
  const lively = (m: Metre) => {
    const all = of(m);
    return level >= 3 ? all.filter((r) => r.length > 2 || m === "6/8") : all;
  };
  return {
    ...GRADES[level]!,
    rhythms: { "4/4": lively("4/4"), "3/4": lively("3/4"), "6/8": lively("6/8") },
  };
}

// ── Chords ────────────────────────────────────────────────────────────────────

type Chord = "I" | "ii" | "IV" | "V" | "vi";
/** The steps of each chord, in the position nearest to the tonic chord's */
const VOICING: Record<Chord, [number, number, number]> = {
  I: [0, 2, 4],
  ii: [1, 3, 5],
  IV: [0, 3, 5],
  V: [-1, 1, 4],
  vi: [0, 2, 5],
};
const inChord = (step: number, chord: Chord) =>
  VOICING[chord].some((s) => (((step - s) % 7) + 7) % 7 === 0);

/** The chord of each bar. Phrases inside a piece stop on V, the last one on I. */
const OPEN: Chord[][] = [
  ["I", "I", "IV", "V"],
  ["I", "IV", "I", "V"],
  ["I", "V", "I", "V"],
];
const CLOSED: Chord[][] = [
  ["I", "IV", "V", "I"],
  ["I", "I", "V", "I"],
  ["IV", "I", "V", "I"],
];
const RICH_OPEN: Chord[][] = [...OPEN, ["I", "vi", "IV", "V"], ["I", "vi", "ii", "V"]];
const RICH_CLOSED: Chord[][] = [...CLOSED, ["I", "ii", "V", "I"], ["vi", "IV", "V", "I"]];

// ── Chance, the same every time ───────────────────────────────────────────────

/** Numbers from 0 to 1 that only depend on the seed (mulberry32) */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── The piece ─────────────────────────────────────────────────────────────────

interface Plan {
  tonic: string;
  mode: Mode;
  metre: Metre;
  bars: number;
}

/** What a piece is in, for its card; the rest of it follows from the same chance */
function plan({ level, piece }: SightSpec, next: () => number): Plan {
  const pick = <T>(options: T[]) => options[Math.floor(next() * options.length)];
  const { metres, bars } = gradeOf(level);
  // Keys of this grade and the one before, a new one more often
  const levels =
    level > 0 && next() < 0.35 ? [EXERCISE_LEVELS[level - 1]] : [EXERCISE_LEVELS[level]];
  const inMode = (mode: Mode) => (tonic: string) => ({ tonic, mode });
  const keys = levels.flatMap((l) => [
    ...l!.major.map(inMode("major")),
    // Minor from Grade 1: its raised seventh is one more thing to read
    ...(level > 0 ? l!.minor.map(inMode("minor")) : []),
  ]);
  // One metre after the other, so a row of pieces has them all
  return { ...pick(keys)!, metre: metres[(piece - 1) % metres.length]!, bars };
}

const seedOf = ({ level, piece, hands }: SightSpec) =>
  (level + 1) * 1_000_003 + piece * 7919 + { right: 0, left: 1, both: 2 }[hands] * 104_729;

export const sightPlan = (spec: SightSpec): Plan => plan(spec, random(seedOf(spec)));

/** What each hand plays, bar after bar */
export function sightParts(spec: SightSpec) {
  const piece = sightPlan(spec);
  // A tune that hardly moves is no reading: written again, the same way every time
  const enough = spec.level === 0 ? 3 : 4;
  for (let attempt = 1; ; attempt++) {
    const parts = compose(spec, piece, random(seedOf(spec) + attempt * 15_485_863));
    const tune = new Set(parts[0]!.events.flatMap((e) => e.notes.map((n) => n.midi)));
    if (tune.size >= enough || attempt === 50) return { ...piece, parts };
  }
}

function compose(
  spec: SightSpec,
  { tonic, mode, metre, bars }: Plan,
  next: () => number
): ScorePart[] {
  const grade = gradeOf(spec.level);
  const pick = <T>(options: readonly T[]) => options[Math.floor(next() * options.length)];
  const eighths = metre === "4/4" ? 8 : 6;

  const scale = SCALE_STEPS[mode === "major" ? "major" : "natural"];
  const pc = tonicPc(tonic);
  /** The tonic each hand is placed on */
  const home = { right: pc >= 8 ? 48 + pc : 60 + pc, left: pc >= 5 ? 36 + pc : 48 + pc };
  const semitones = (step: number, raised: boolean) => {
    const degree = ((step % 7) + 7) % 7;
    const up = mode === "minor" && degree === 6 && raised ? 1 : 0;
    return 12 * Math.floor(step / 7) + scale[degree]! + up;
  };
  const note = (hand: "right" | "left", step: number, chord: Chord): ExerciseNote => ({
    // In minor, the dominant has the raised seventh
    ...spell(home[hand] + semitones(step, chord === "V"), letterAbove(tonic, step)!),
    finger: null,
  });

  // The chords, a phrase at a time
  const rich = spec.level >= 2;
  const chords: Chord[] = [];
  while (chords.length < bars) {
    const last = chords.length + 4 >= bars;
    chords.push(...pick(last ? (rich ? RICH_CLOSED : CLOSED) : rich ? RICH_OPEN : OPEN)!);
  }

  // ── The melody ──
  const [low, high] = grade.range;
  const rhythms: Rhythm[] = [];
  for (let b = 0; b < bars; b++) {
    if (b === bars - 1) rhythms.push([eighths]);
    // Later phrases start with the rhythm of the first, so it holds together
    else if (b >= 4 && b % 4 < 2) rhythms.push(rhythms[b % 4]!);
    // Inner phrases end on a long note
    else if (b % 4 === 3)
      rhythms.push(metre === "4/4" ? [4, 4] : metre === "3/4" ? [4, 2] : [3, 3]);
    else {
      const other = grade.rhythms[metre].filter((r) => r !== rhythms[b - 1]);
      rhythms.push(pick(other)!);
    }
  }
  let step = pick([0, 2, 4]);
  let before = step;
  /** The note before, as it sounds: raised or not is up to its own bar */
  let sounding = 0;
  let first = true;
  const melody = rhythms.map((rhythm, b) => {
    const chord = chords[b]!;
    let at = 0;
    return rhythm.map((length, i) => {
      const strong = at === 0 || (metre !== "3/4" && at === eighths / 2);
      at += Math.abs(length);
      if (length < 0) return { length: -length, step: null };
      const ending = b === bars - 1;
      const leading = b === bars - 2 && i === rhythm.length - 1;
      if (first) {
        first = false;
        sounding = semitones(step!, chord === "V");
        return { length, step };
      }
      const raised = chord === "V";
      const options: { to: number; weight: number }[] = [];
      for (let to = low; to <= high; to++) {
        const move = Math.abs(to - step!);
        if (move > (ending ? 2 : grade.leap)) continue;
        if (ending && ((to % 7) + 7) % 7 !== 0) continue;
        // The last note but one leads to the tonic by step
        if (leading && Math.abs(to) !== 1 && Math.abs(to - 7) !== 1) continue;
        if (strong && !ending && !leading && !inChord(to, chord)) continue;
        // From the sixth to the raised seventh of a minor key: not singable
        const interval = Math.abs(semitones(to, raised) - sounding);
        if (move === 1 && interval === 3) continue;
        if (interval > 12) continue;
        let weight = move === 1 ? 1 : move === 0 ? 0.12 : grade.leaps / move;
        // A leap reaches a note of the chord, and turns back after
        if (move > 1 && !inChord(to, chord)) weight *= 0.1;
        // Two leaps in a row are hard to read, and to sing
        if (move > 2 && Math.abs(step! - before!) > 2) weight *= 0.1;
        if (Math.abs(step! - before!) > 2 && (to - step!) * (step! - before!) > 0) weight *= 0.15;
        // Keeps going the way it was going, more often than not
        else if ((to - step!) * (step! - before!) > 0) weight *= 1.6;

        options.push({ to, weight });
      }
      let to: number;
      if (options.length) {
        let left = next() * options.reduce((sum, o) => sum + o.weight, 0);
        to = options[options.length - 1]!.to;
        for (const o of options) {
          left -= o.weight;
          if (left <= 0) {
            to = o.to;
            break;
          }
        }
      } else {
        // Nothing fits within reach: the nearest that belongs
        const fits = Array.from({ length: high - low + 1 }, (_, k) => low + k).filter((k) =>
          ending
            ? k === 0 || k === 7
            : leading
              ? Math.abs(k) === 1 || Math.abs(k - 7) === 1
              : inChord(k, chord)
        );
        to = fits.sort((a, c) => Math.abs(a - step!) - Math.abs(c - step!))[0] ?? step!;
      }
      before = step;
      step = to;
      sounding = semitones(to, raised);
      return { length, step: to };
    });
  });
  const melodyEvents = (hand: "right" | "left"): ScoreEvent[] =>
    melody.flatMap((bar, b) =>
      bar.map((n) => ({
        length: n.length,
        notes: n.step === null ? [] : [note(hand, n.step!, chords[b]!)],
      }))
    );
  if (spec.hands !== "both") return [{ hand: spec.hands, events: melodyEvents(spec.hands) }];

  // ── The left hand under it ──
  const accompany = (b: number): ScoreEvent[] => {
    const chord = chords[b]!;
    const [lo, mid, hi] = VOICING[chord];
    // Its root, where the hand already is
    const root = { I: 0, ii: 1, IV: 3, V: 4, vi: 5 }[chord];
    const play = (length: number, ...steps: number[]): ScoreEvent => ({
      length,
      notes: steps.map((k) => note("left", k, chord)),
    });
    if (b === bars - 1) return [spec.level >= 3 ? play(eighths, 0, 2, 4) : play(eighths, 0)];
    switch (spec.level) {
      case 0:
        return [play(eighths, root)];
      case 1:
        return metre === "4/4" ? [play(4, root), play(4, lo === root ? hi : lo)] : [play(6, root)];
      case 2:
        return metre === "4/4"
          ? [play(2, lo), play(2, hi), play(2, mid), play(2, hi)]
          : [play(2, lo), play(2, mid), play(2, hi)];
      case 3:
        if (metre === "4/4") return [play(4, lo, hi), play(4, lo, hi)];
        return metre === "3/4"
          ? [play(2, lo), play(4, mid, hi)]
          : [play(3, lo, hi), play(3, mid, hi)];
      case 4:
        if (metre === "4/4") return [play(2, lo), play(2, mid, hi), play(2, lo), play(2, mid, hi)];
        return metre === "3/4"
          ? [play(2, lo), play(2, mid, hi), play(2, mid, hi)]
          : [play(3, lo, mid, hi), play(3, lo, mid, hi)];
      default:
        if (metre === "6/8") return [lo, mid, hi, lo, mid, hi].map((k) => play(1, k));
        return Array.from({ length: eighths / 4 + (eighths % 4 ? 0.5 : 0) }, () => 0)
          .flatMap(() => [lo, hi, mid, hi])
          .slice(0, eighths)
          .map((k) => play(1, k));
    }
  };
  return [
    { hand: "right", events: melodyEvents("right") },
    { hand: "left", events: chords.flatMap((_, b) => accompany(b)) },
  ];
}

// ── Names ─────────────────────────────────────────────────────────────────────

const HANDS = { right: "right hand", left: "left hand", both: "hands together" };

/** "G major · 3/4 · 8 bars" */
export function sightSummary(spec: SightSpec): string {
  const { tonic, mode, metre, bars } = sightPlan(spec);
  return `${keyLabel(tonic)} ${mode} · ${metre} · ${bars} bars`;
}

export const sightTitle = ({ level, piece, hands }: SightSpec) =>
  `Sight-reading ${piece}, ${EXERCISE_LEVELS[level]!.label}, ${HANDS[hands]}`;

export const sightId = ({ level, piece, hands }: SightSpec) =>
  `${EXERCISE_ID_PREFIX}sight:${level}:${piece}:${hands}`;

/** The piece an id stands for; null: it's of something else */
export function sightFromId(id: string): SightSpec | null {
  const m = id.match(/^exercise:sight:(\d+):(\d+):(right|left|both)$/);
  if (!m || !EXERCISE_LEVELS[Number(m[1])]) return null;
  return {
    kind: "sight",
    level: Number(m[1]),
    piece: Number(m[2]),
    hands: m[3] as SightSpec["hands"],
  };
}

/** The first piece of a grade that isn't among `taken` (ids) */
export function unreadSight(
  { level, hands }: Pick<SightSpec, "level" | "hands">,
  taken: ReadonlySet<string>
): SightSpec {
  const spec: SightSpec = { kind: "sight", level, piece: 1, hands };
  while (taken.has(sightId(spec))) spec.piece++;
  return spec;
}

export function buildSight(spec: SightSpec): MusicDocument {
  const { tonic, mode, metre, parts } = sightParts(spec);
  const [numerator, denominator] = metre.split("/").map(Number);
  return buildScore({
    id: sightId(spec),
    title: sightTitle(spec),
    key: { tonic, mode, fifths: keyFifths(tonic, mode) },
    numerator: numerator!,
    denominator: denominator as 4 | 8,
    parts,
  });
}

// ── Either kind ───────────────────────────────────────────────────────────────

/** Anything the Exercises screen opens as a piece */
export type PracticeSpec = ExerciseSpec | SightSpec;

export const practiceId = (s: PracticeSpec) => (s.kind === "sight" ? sightId(s) : exerciseId(s));
export const buildPractice = (s: PracticeSpec) =>
  s.kind === "sight" ? buildSight(s) : buildExercise(s);
export const practiceHands = (s: PracticeSpec) => handsOf(s.hands);
