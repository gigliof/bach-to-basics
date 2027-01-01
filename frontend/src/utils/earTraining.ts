/**
 * Ear training: something is played, and you play it back on the piano. The
 * questions of each grade (intervals, chords, melodies, rhythms), how an
 * answer in rhythm is judged, and the best rounds. A round is EAR_ROUND
 * questions; EarTraining.tsx asks them.
 */
import {
  keyLabel,
  letterAbove,
  LETTERS,
  SCALE_STEPS,
  spell,
  tonicPc,
  type Pitch,
} from "./musicTheory";

export type EarKind = "intervals" | "chords" | "melodies" | "rhythms";

export const EAR_KINDS: { value: EarKind; label: string }[] = [
  { value: "intervals", label: "Intervals" },
  { value: "chords", label: "Chords" },
  { value: "melodies", label: "Melodies" },
  { value: "rhythms", label: "Rhythms" },
];

export const EAR_ROUND = 10;
/** Quarter notes a minute, for melodies and rhythms */
export const EAR_BPM = 80;

/** A note of a rhythm, or a rest; in beats from the start */
export interface Beat {
  at: number;
  length: number;
  rest: boolean;
}

export interface Rhythm {
  beatsPerBar: number;
  bars: number;
  beats: Beat[];
}

export interface EarQuestion {
  /** Tells one question from another */
  id: string;
  /** What it was, said once it's found: "Perfect 5th up" */
  name: string;
  /** The notes, as played; the first is given. A rhythm has none */
  pitches: Pitch[];
  /** Played all at once */
  together: boolean;
  /** To be answered all at once, in any order */
  chord: boolean;
  rhythm: Rhythm | null;
}

type Random = () => number;
const pick = <T>(list: readonly T[], random: Random): T =>
  list[Math.floor(random() * list.length)]!;

/** Every question is on these keys; the first ones on the lower half */
const LOW = 60;
const HIGH = 83;

/** The keys to draw, whole octaves */
export const earKeys = (kind: EarKind, level: number): [number, number] =>
  level === 0 && kind !== "chords" ? [LOW, LOW + 11] : [LOW, HIGH];

// ── Intervals ─────────────────────────────────────────────────────────────────

/** Name and letters apart, by semitones */
const INTERVALS: [string, number][] = [
  ["Unison", 0],
  ["Minor 2nd", 1],
  ["Major 2nd", 1],
  ["Minor 3rd", 2],
  ["Major 3rd", 2],
  ["Perfect 4th", 3],
  ["Tritone", 3],
  ["Perfect 5th", 4],
  ["Minor 6th", 5],
  ["Major 6th", 5],
  ["Minor 7th", 6],
  ["Major 7th", 6],
  ["Octave", 7],
];

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const NATURALS = [60, 62, 64, 65, 67, 69, 71, 72];
const ANY_KEY = Array.from({ length: 13 }, (_, i) => LOW + i);

const INTERVAL_GRADES: {
  semitones: number[];
  from: number[];
  down?: boolean;
  together?: boolean;
}[] = [
  { semitones: [2, 4, 5, 7], from: [60] },
  { semitones: [2, 3, 4, 5, 7, 12], from: [60, 65, 67] },
  { semitones: [1, 2, 3, 4, 5, 7, 9, 12], from: NATURALS },
  { semitones: [1, 2, 3, 4, 5, 7, 8, 9, 12], from: NATURALS, down: true },
  { semitones: ALL, from: ANY_KEY, down: true },
  { semitones: ALL, from: ANY_KEY, down: true, together: true },
];

/** Two notes, spelt with the fewest sharps and flats */
function spellInterval(first: number, semitones: number, up: boolean): [Pitch, Pitch] {
  const steps = INTERVALS[semitones]![1] * (up ? 1 : -1);
  const second = first + (up ? semitones : -semitones);
  return [...LETTERS]
    .map((letter, i): [Pitch, Pitch] => [
      spell(first, letter),
      spell(second, letterAbove("C", i + steps)!),
    ])
    .filter(([a, b]) => b.octave * 7 + LETTERS.indexOf(b.step) === positionOf(a) + steps)
    .reduce((best, pair) => (accidentals(pair) < accidentals(best) ? pair : best));
}
const positionOf = (p: Pitch) => p.octave * 7 + LETTERS.indexOf(p.step);
/** Double sharps and flats count for more than two single ones */
const accidentals = (pitches: Pitch[]) => pitches.reduce((sum, p) => sum + p.alter * p.alter, 0);

function interval(level: number, random: Random): EarQuestion {
  const grade = INTERVAL_GRADES[level]!;
  const semitones = pick(grade.semitones, random);
  const together = !!grade.together && random() < 0.5;
  const up = together || !grade.down || random() < 0.5;
  const from = up ? grade.from : grade.from.map((m) => m + 12);
  const first = pick(
    from.filter((m) => m <= HIGH && (up ? m + semitones <= HIGH : m - semitones >= LOW)),
    random
  );
  const [name] = INTERVALS[semitones]!;
  return {
    id: `${first}:${up ? "" : "-"}${semitones}`,
    name: together || !grade.down ? name : `${name} ${up ? "up" : "down"}`,
    pitches: spellInterval(first, semitones, up),
    together,
    chord: false,
    rhythm: null,
  };
}

// ── Chords ────────────────────────────────────────────────────────────────────

type ChordType = "major" | "minor" | "diminished" | "augmented" | "seventh";

/** Semitones above the root; the letters go up in thirds */
const CHORDS: Record<ChordType, { semitones: number[]; label: string }> = {
  major: { semitones: [0, 4, 7], label: "major" },
  minor: { semitones: [0, 3, 7], label: "minor" },
  diminished: { semitones: [0, 3, 6], label: "diminished" },
  augmented: { semitones: [0, 4, 8], label: "augmented" },
  seventh: { semitones: [0, 4, 7, 10], label: "dominant 7th" },
};

const CHORD_GRADES: { types: ChordType[]; roots: string[]; inversions: number }[] = [
  { types: ["major"], roots: ["C", "F", "G"], inversions: 1 },
  { types: ["major", "minor"], roots: ["C", "D", "F", "G"], inversions: 1 },
  { types: ["major", "minor"], roots: ["C", "D", "E", "F", "G", "A"], inversions: 1 },
  { types: ["major", "minor"], roots: ["C", "D", "E", "F", "G", "A"], inversions: 3 },
  {
    types: ["major", "minor", "diminished", "augmented"],
    roots: ["C", "D", "E", "F", "G", "A"],
    inversions: 3,
  },
  {
    types: ["major", "minor", "diminished", "augmented", "seventh", "seventh"],
    roots: ["C", "D", "Eb", "E", "F", "G", "A", "Bb"],
    inversions: 3,
  },
];
const INVERSIONS = ["", ", 1st inversion", ", 2nd inversion"];

const rootMidi = (name: string) => LOW + tonicPc(name);

/** An octave down */
const lower = (p: Pitch): Pitch => ({ ...p, midi: p.midi - 12, octave: p.octave - 1 });

function chord(level: number, random: Random): EarQuestion {
  const grade = CHORD_GRADES[level]!;
  const type = pick(grade.types, random);
  const root = pick(grade.roots, random);
  // Sevenths stay in root position: turned over, two of their notes touch
  const inversion = type === "seventh" ? 0 : Math.floor(random() * grade.inversions);
  const { semitones, label } = CHORDS[type];
  const pitches = semitones
    .map((s, i) => spell(rootMidi(root) + s + (i < inversion ? 12 : 0), letterAbove(root, i * 2)!))
    .sort((a, b) => a.midi - b.midi)
    .map((p, _, all) => (all[all.length - 1]!.midi > HIGH ? lower(p) : p));
  // E♭ diminished has a double flat: something else
  if (pitches.some((p) => Math.abs(p.alter) > 1)) return chord(level, random);
  return {
    id: `${root}:${type}:${inversion}`,
    name: `${keyLabel(root)} ${label}${INVERSIONS[inversion]}`,
    pitches,
    together: true,
    chord: true,
    rhythm: null,
  };
}

// ── Melodies ──────────────────────────────────────────────────────────────────

const MELODY_GRADES: {
  notes: number;
  major: string[];
  minor: string[];
  /** The widest move, in steps of the scale */
  leap: number;
  /** The highest step above the tonic */
  top: number;
}[] = [
  { notes: 3, major: ["C"], minor: [], leap: 1, top: 4 },
  { notes: 4, major: ["C", "F", "G"], minor: [], leap: 2, top: 4 },
  { notes: 5, major: ["C", "D", "F", "G"], minor: [], leap: 2, top: 5 },
  { notes: 5, major: ["C", "D", "F", "G"], minor: ["A", "D"], leap: 3, top: 7 },
  { notes: 6, major: ["C", "D", "F", "G", "Bb"], minor: ["A", "D", "E"], leap: 4, top: 7 },
  { notes: 7, major: ["D", "Eb", "G", "A", "Bb"], minor: ["C", "D", "E", "G"], leap: 4, top: 7 },
];

function melody(level: number, random: Random): EarQuestion {
  const { notes, major, minor, leap, top } = MELODY_GRADES[level]!;
  const isMinor = random() * (major.length + minor.length) >= major.length;
  const tonic = pick(isMinor ? minor : major, random);
  const scale = SCALE_STEPS[isMinor ? "harmonic" : "major"];
  // Neither the same note twice, nor the harmonic minor's wide step
  const canMove = (from: number, to: number) =>
    to >= 0 &&
    to <= top &&
    to !== from &&
    Math.abs(to - from) <= leap &&
    // and its raised 7th goes up to the tonic
    !(isMinor && ((from === 5 && to === 6) || (from === 6 && to !== 7)));
  let steps: number[];
  do {
    steps = [pick([0, 2, 4], random)];
    while (steps.length < notes) {
      const at = steps[steps.length - 1]!;
      const near = [at - 1, at + 1].filter((s) => canMove(at, s));
      const far = Array.from({ length: top + 1 }, (_, s) => s).filter((s) => canMove(at, s));
      // Mostly by step, as tunes go
      steps.push(pick(near.length && random() < 0.6 ? near : far, random));
    }
  } while (![0, 2, 4, 7].includes(steps[steps.length - 1]!)); // it ends at rest
  const pitches = steps.map((s) =>
    spell(rootMidi(tonic) + scale[s % 7]! + (s >= 7 ? 12 : 0), letterAbove(tonic, s)!)
  );
  return {
    id: pitches.map((p) => p.midi).join(" "),
    name: `${keyLabel(tonic)} ${isMinor ? "minor" : "major"}`,
    pitches,
    together: false,
    chord: false,
    rhythm: null,
  };
}

// ── Rhythms ───────────────────────────────────────────────────────────────────

/** Groups of notes that fill whole beats, in beats; negative: a rest */
const CELLS = {
  quarter: [1],
  half: [2],
  eighths: [0.5, 0.5],
  dotted: [1.5, 0.5],
  rest: [-1],
  gallop: [0.5, 0.25, 0.25],
  sixteenths: [0.25, 0.25, 0.25, 0.25],
  offbeat: [0.5, 1, 0.5],
};
type Cell = keyof typeof CELLS;

const RHYTHM_GRADES: { beatsPerBar: number; bars: number; cells: Cell[] }[] = [
  { beatsPerBar: 4, bars: 1, cells: ["quarter", "half", "eighths"] },
  { beatsPerBar: 4, bars: 1, cells: ["quarter", "eighths", "eighths", "rest"] },
  { beatsPerBar: 3, bars: 2, cells: ["quarter", "half", "eighths", "rest"] },
  { beatsPerBar: 4, bars: 2, cells: ["quarter", "eighths", "dotted", "rest"] },
  { beatsPerBar: 3, bars: 2, cells: ["quarter", "eighths", "dotted", "gallop", "sixteenths"] },
  {
    beatsPerBar: 4,
    bars: 2,
    cells: ["quarter", "eighths", "dotted", "gallop", "offbeat", "rest"],
  },
];

const lengthOf = (cell: Cell) => CELLS[cell].reduce((sum, l) => sum + Math.abs(l), 0);

function rhythm(level: number, random: Random): EarQuestion {
  const { beatsPerBar, bars, cells } = RHYTHM_GRADES[level]!;
  let used: Cell[];
  do {
    used = [];
    for (let bar = 0; bar < bars; bar++) {
      let left = beatsPerBar;
      while (left > 0) {
        const cell = pick(
          // The first note is where the answer is timed from
          cells.filter((c) => lengthOf(c) <= left && (used.length > 0 || c !== "rest")),
          random
        );
        used.push(cell);
        left -= lengthOf(cell);
      }
    }
    // Something to remember: more than one kind of note, and no silence to end on
  } while (
    new Set(used).size < 2 ||
    used[used.length - 1] === "rest" ||
    used.filter((c) => c === "rest").length > 1
  );
  let at = 0;
  const beats = used
    .flatMap((c) => CELLS[c])
    .map((l): Beat => {
      const beat = { at, length: Math.abs(l), rest: l < 0 };
      at += beat.length;
      return beat;
    });
  return {
    id: used.join(" "),
    name: "",
    pitches: [],
    together: false,
    chord: false,
    rhythm: { beatsPerBar, bars, beats },
  };
}

const MAKE = { intervals: interval, chords: chord, melodies: melody, rhythms: rhythm };

/** A question for the grade, not asked yet in this round if there's one left */
export function nextQuestion(
  kind: EarKind,
  level: number,
  asked: string[],
  random: Random = Math.random
): EarQuestion {
  let question = MAKE[kind](level, random);
  for (let i = 0; i < 40 && asked.includes(question.id); i++) question = MAKE[kind](level, random);
  // All asked: anything but the last one again
  for (let i = 0; i < 40 && asked[asked.length - 1] === question.id; i++)
    question = MAKE[kind](level, random);
  return question;
}

// ── Judging a rhythm ──────────────────────────────────────────────────────────

/** This far from its place a note is still in time; less when notes are close */
const IN_TIME_MS = 120;
/** You may take it this much slower or quicker than it was played */
const TEMPO_LEEWAY = 0.15;

export interface Tap {
  /** In beats from the start of the rhythm */
  at: number;
  off: "early" | "late" | null;
}

export interface TapResult {
  taps: Tap[];
  /** Notes in the rhythm */
  notes: number;
  /** As many taps as notes, all in time */
  right: boolean;
}

export const onsets = (r: Rhythm) => r.beats.filter((b) => !b.rest).map((b) => b.at);

/**
 * Compares taps (ms, any origin) with the rhythm. You start when you like, and
 * sound and keyboards have their delays, so the taps are first laid over the
 * rhythm where most of them fit, at a tempo close to the one it was played at.
 */
export function judgeTaps(r: Rhythm, times: number[], bpm = EAR_BPM): TapResult {
  const targets = onsets(r);
  const beatMs = 60_000 / bpm;
  const same = times.length === targets.length;
  const gaps = targets.slice(1).map((t, i) => t - targets[i]!);
  const inTime = Math.min(IN_TIME_MS, Math.min(...gaps) * beatMs * 0.45);

  let start = times[0] ?? 0;
  let beat = beatMs;
  if (same) {
    let fewest = Infinity;
    for (let i = 0; i < times.length; i++) {
      for (let j = i + 1; j < times.length; j++) {
        const b = (times[j]! - times[i]!) / (targets[j]! - targets[i]!);
        const tempo = Math.min(
          Math.max(b, beatMs * (1 - TEMPO_LEEWAY)),
          beatMs * (1 + TEMPO_LEEWAY)
        );
        const s = (times[i]! + times[j]! - tempo * (targets[i]! + targets[j]!)) / 2;
        // Each note out of time costs the same, however far: one slip mustn't move the rest
        const cost = times.reduce(
          (sum, t, k) => sum + Math.min(1, Math.abs(t - s - tempo * targets[k]!) / inTime),
          0
        );
        if (cost < fewest) [fewest, start, beat] = [cost, s, tempo];
      }
    }
  }
  const taps = times.map((t, i): Tap => {
    const at = (t - start) / beat;
    const target = same
      ? targets[i]
      : targets.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
    const ms = (at - target!) * beat;
    return { at, off: Math.abs(ms) <= inTime ? null : ms < 0 ? "early" : "late" };
  });
  return { taps, notes: targets.length, right: same && taps.every((t) => !t.off) };
}

const ORDINALS = ["1st", "2nd", "3rd"];

/** "4 of 5 in time: the 4th was late." */
export function tapMessage({ taps, notes, right }: TapResult): string {
  if (right) return "All in time";
  if (taps.length !== notes)
    return `You played ${taps.length} ${taps.length === 1 ? "note" : "notes"}; it has ${notes}.`;
  const off = taps.flatMap((t, i) => (t.off ? [{ i, off: t.off }] : []));
  const score = `${notes - off.length} of ${notes} in time`;
  if (off.length > 1) return `${score}.`;
  return `${score}: the ${ORDINALS[off[0]!.i] ?? `${off[0]!.i + 1}th`} was ${off[0]!.off}.`;
}

// ── Best rounds, on this device ───────────────────────────────────────────────

const STORAGE_KEY = "b2b-ear-training";
const bestKey = (kind: EarKind, level: number) => `${kind}:${level}`;

function loadBests(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as unknown;
    return all && typeof all === "object" ? (all as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Questions right at the first try in the best round */
export const bestEarRound = (kind: EarKind, level: number): number | null =>
  loadBests()[bestKey(kind, level)] ?? null;

/** Keeps the round if it's the best one; says whether it was */
export function saveEarRound(kind: EarKind, level: number, right: number): boolean {
  const all = loadBests();
  if (right <= (all[bestKey(kind, level)] ?? 0)) return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, [bestKey(kind, level)]: right }));
  } catch {
    /* storage unavailable: just not remembered */
  }
  return true;
}
