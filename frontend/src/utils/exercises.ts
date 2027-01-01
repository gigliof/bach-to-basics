/**
 * Scales, arpeggios, chords and finger patterns made by the app, with the
 * usual textbook fingering. exerciseScore.ts turns them into pieces. An exercise's id says
 * which one it is, so opening it again finds its practice settings, best
 * score and practice time.
 */
import type { Finger, MusicDocument } from "@bach-to-basics/shared";
import { EXERCISE_ID_PREFIX } from "./exerciseId";
import { buildScore, type ScoreEvent } from "./exerciseScore";
import {
  LETTERS,
  SCALE_STEPS,
  keyFifths,
  keyLabel,
  letterAbove,
  pitchLabel,
  spell,
  tonicPc,
  type MinorForm,
  type Mode,
  type Pitch,
} from "./musicTheory";

export { keyFifths, keyLabel, type MinorForm };

/** A note of an exercise whose fingers are given */
export interface FingeredNote extends Pitch {
  finger: Finger;
}

export type ScaleKind = "major" | "harmonic" | "melodic" | "natural" | "chromatic" | "arpeggio";
/** Chords one after the other, their notes together or one by one */
export type ChordKind = "triad" | "broken" | "seventh";
/** A figure repeated from each step of the scale, like Hanon's exercises */
export type PatternKind = "pattern";
export type ExerciseKind = ScaleKind | ChordKind | PatternKind;
/** "contrary": both, the left hand going down while the right goes up */
export type ExerciseHands = "right" | "left" | "both" | "contrary";
export type Octaves = 1 | 2 | 3;

export interface ExerciseSpec {
  kind: ExerciseKind;
  /** "C", "F#", "Bb"… */
  tonic: string;
  /** For an arpeggio or a chord, major or minor; for a scale it follows from the kind */
  mode: Mode;
  octaves: Octaves;
  hands: ExerciseHands;
  /** Which finger pattern, by its number in PATTERNS */
  pattern?: number;
}

const CHORD_KINDS: ReadonlySet<ExerciseKind> = new Set(["triad", "broken", "seventh"]);
export const isChordKind = (kind: ExerciseKind): kind is ChordKind => CHORD_KINDS.has(kind);

/** The hands an exercise is for */
export const handsOf = (hands: ExerciseHands): ("right" | "left")[] =>
  hands === "right" || hands === "left" ? [hands] : ["right", "left"];

// ── Levels ────────────────────────────────────────────────────────────────────

export interface ExerciseLevel {
  label: string;
  octaves: Octaves;
  major: string[];
  minor: string[];
  chromatic: string[];
}

/**
 * The keys each level adds, from few sharps and flats to many. The order is
 * the usual one, not any exam board's list. Every major and minor key is in
 * exactly one level.
 */
export const EXERCISE_LEVELS: ExerciseLevel[] = [
  { label: "Pre-Grade", octaves: 1, major: ["C", "G", "F"], minor: ["A"], chromatic: [] },
  { label: "Grade 1", octaves: 1, major: ["D", "Bb"], minor: ["E", "D"], chromatic: ["C"] },
  { label: "Grade 2", octaves: 2, major: ["A", "Eb"], minor: ["B", "G"], chromatic: ["D"] },
  { label: "Grade 3", octaves: 2, major: ["E", "Ab"], minor: ["F#", "C"], chromatic: ["G"] },
  { label: "Grade 4", octaves: 2, major: ["B", "Db"], minor: ["C#", "F"], chromatic: ["A"] },
  { label: "Grade 5", octaves: 3, major: ["F#"], minor: ["G#", "Bb", "Eb"], chromatic: ["E"] },
];

// ── Fingering ─────────────────────────────────────────────────────────────────

/** Fingers for each step of the octave going up, one digit a note, and the
 * ones that differ on the lowest and highest note of the exercise */
interface HandFingers {
  steps: string;
  low?: number;
  high?: number;
}
interface Fingering {
  right: HandFingers;
  left: HandFingers;
}

const f = (steps: string, low?: number, high?: number): HandFingers => ({ steps, low, high });

/** Keys that start on a white note and share C major's fingering */
const PLAIN: Fingering = { right: f("1231234", 1, 5), left: f("1432132", 5, 1) };
const PLAIN_F: Fingering = { right: f("1234123", 1, 4), left: PLAIN.left };
const PLAIN_B: Fingering = { right: PLAIN.right, left: f("1321432", 4, 1) };

const MAJOR_FINGERS: Record<string, Fingering> = {
  C: PLAIN,
  G: PLAIN,
  D: PLAIN,
  A: PLAIN,
  E: PLAIN,
  B: PLAIN_B,
  F: PLAIN_F,
  "F#": { right: f("2341231"), left: f("4321321") },
  Db: { right: f("2312341"), left: f("3214321") },
  Ab: { right: f("3412312"), left: f("3214321") },
  Eb: { right: f("3123412"), left: f("3214321") },
  Bb: { right: f("4123123", 2), left: f("3214321") },
};

const MINOR_FINGERS: Record<string, Fingering> = {
  A: PLAIN,
  E: PLAIN,
  D: PLAIN,
  G: PLAIN,
  C: PLAIN,
  B: PLAIN_B,
  F: PLAIN_F,
  "F#": { right: f("3412312"), left: f("4321321") },
  "C#": { right: f("3412312"), left: f("3214321") },
  "G#": { right: f("3412312"), left: f("3214321") },
  Bb: { right: f("4123123", 2), left: f("2132143") },
  Eb: { right: f("3123412"), left: f("2143213") },
};

/** The raised steps of these melodic scales need other fingers going up; the
 * way down has the notes, and the fingers, of the natural minor */
const MELODIC_UP: Record<string, Partial<Fingering>> = {
  "F#": { right: f("2312341", 2, 3) },
  "C#": { right: f("2312341", 2, 3) },
};
/** With F natural instead of F double sharp, the thumb would land on F# */
const NATURAL: Record<string, Partial<Fingering>> = {
  "G#": { left: f("3213214") },
};

/** Root, third, fifth */
const ARP_WHITE: Fingering = { right: f("123", 1, 5), left: f("142", 5, 1) };
const ARP_WHITE_SHARP: Fingering = { right: f("123", 1, 5), left: f("132", 5, 1) };
const ARP_BLACK: Fingering = { right: f("412", 2), left: f("214") };

const MAJOR_ARP_FINGERS: Record<string, Fingering> = {
  C: ARP_WHITE,
  G: ARP_WHITE,
  F: ARP_WHITE,
  D: ARP_WHITE_SHARP,
  A: ARP_WHITE_SHARP,
  E: ARP_WHITE_SHARP,
  B: ARP_WHITE_SHARP,
  "F#": ARP_WHITE_SHARP, // all on black keys: played like a white-key one
  Db: ARP_BLACK,
  Ab: ARP_BLACK,
  Eb: ARP_BLACK,
  Bb: { right: f("412", 2), left: f("321") },
};

const MINOR_ARP_FINGERS: Record<string, Fingering> = {
  A: ARP_WHITE,
  E: ARP_WHITE,
  D: ARP_WHITE,
  G: ARP_WHITE,
  C: ARP_WHITE,
  B: ARP_WHITE,
  F: ARP_WHITE,
  Eb: ARP_WHITE, // all on black keys
  "F#": ARP_BLACK,
  "C#": ARP_BLACK,
  "G#": ARP_BLACK,
  Bb: { right: f("231"), left: f("321") },
};

// ── Notes ─────────────────────────────────────────────────────────────────────

const BLACK = new Set([1, 3, 6, 8, 10]);

/** The lowest note for the right hand; the left plays an octave lower */
function rightStart(pc: number, octaves: Octaves): number {
  // Keeps the exercise near the staff: high tonics start below middle C
  const below = octaves === 3 || pc >= (octaves === 2 ? 7 : 9);
  return (below ? 48 : 60) + pc;
}

function scaleFingers(spec: ExerciseSpec, hand: "right" | "left", up: boolean): HandFingers {
  if (spec.kind === "arpeggio")
    return (spec.mode === "major" ? MAJOR_ARP_FINGERS : MINOR_ARP_FINGERS)[spec.tonic]![hand];
  if (spec.kind === "major") return MAJOR_FINGERS[spec.tonic]![hand];
  const usual = MINOR_FINGERS[spec.tonic]![hand];
  if (spec.kind === "melodic" && up) return MELODIC_UP[spec.tonic]?.[hand] ?? usual;
  if (spec.kind === "harmonic") return usual;
  return NATURAL[spec.tonic]?.[hand] ?? usual;
}

/** One way of a chromatic scale, low to high */
function chromaticRun(octaves: Octaves, hand: "right" | "left", start: number, up: boolean) {
  return Array.from({ length: 12 * octaves + 1 }, (_, i): FingeredNote => {
    const midi = start + i;
    const pc = midi % 12;
    // Sharps going up, flats coming down
    const letter = BLACK.has(pc) ? spellBlack(pc, up) : LETTERS[WHITE.indexOf(pc)];
    // 3 on the black keys, the thumb on the white ones; where two white
    // keys meet, 1-2 in the right hand and 2-1 in the left
    const second = hand === "right" ? pc === 0 || pc === 5 : pc === 4 || pc === 11;
    // The lowest note has no white key below it, so the right thumb takes it
    const lowest = i === 0 && hand === "right";
    const finger = BLACK.has(pc) ? 3 : second && !lowest ? 2 : 1;
    return { ...spell(midi, letter!), finger };
  });
}
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const spellBlack = (pc: number, sharp: boolean) => LETTERS[WHITE.indexOf(sharp ? pc - 1 : pc + 1)];

/** One way of a scale or arpeggio, low to high from `start` */
function scaleRun(spec: ExerciseSpec, hand: "right" | "left", start: number, up: boolean) {
  if (spec.kind === "chromatic") return chromaticRun(spec.octaves, hand, start, up);
  const scale =
    spec.kind === "arpeggio"
      ? SCALE_STEPS[spec.mode === "major" ? "major" : "natural"]
      : SCALE_STEPS[spec.kind === "melodic" && !up ? "natural" : (spec.kind as MinorForm)];
  const degrees = spec.kind === "arpeggio" ? [0, 2, 4] : [0, 1, 2, 3, 4, 5, 6];
  const fingers = scaleFingers(spec, hand, up);
  const count = degrees.length * spec.octaves;
  return Array.from({ length: count + 1 }, (_, i): FingeredNote => {
    const inOctave = i % degrees.length;
    const degree = degrees[inOctave]!;
    const midi = start + 12 * Math.floor(i / degrees.length) + scale[degree]!;
    const finger =
      (i === 0 ? fingers.low : i === count ? fingers.high : undefined) ??
      Number(fingers.steps[inOctave]);
    return { ...spell(midi, letterAbove(spec.tonic, degree)!), finger: finger as Finger };
  });
}

/** What one hand plays in a scale or arpeggio: up and back down, or down and
 * back up for the left hand in contrary motion */
export function exerciseNotes(spec: ExerciseSpec, hand: "right" | "left"): FingeredNote[] {
  const pc = tonicPc(spec.tonic);
  // In contrary motion the hands part from the middle of the keyboard
  const right = spec.hands === "contrary" ? 60 + pc : rightStart(pc, spec.octaves);
  const contrary = spec.hands === "contrary" && hand === "left";
  // An octave below the right hand; in contrary motion that's its highest note
  const start = right - (hand === "left" ? 12 : 0) - (contrary ? 12 * spec.octaves : 0);
  const up = scaleRun(spec, hand, start, true);
  const down = scaleRun(spec, hand, start, false).reverse();
  return contrary ? [...down, ...up.slice(1)] : [...up, ...down.slice(1)];
}

// ── Chords ────────────────────────────────────────────────────────────────────

/** Fingers of each position, low to high: root position, then the inversions */
const CHORD_FINGERS = {
  triad: { right: ["135", "125", "135"], left: ["531", "531", "521"] },
  seventh: { right: ["1235", "1245", "1235", "1235"], left: ["5321", "5321", "5321", "5421"] },
};

/** The chord in every position from the lowest up, and the first one again at the top */
export function chordPositions(spec: ExerciseSpec, hand: "right" | "left"): FingeredNote[][] {
  const seventh = spec.kind === "seventh";
  // The dominant seventh is the same in major and minor: the fifth step's chord
  const steps = seventh ? [4, 6, 8, 10] : [0, 2, 4];
  const semitones = seventh ? [7, 11, 14, 17] : spec.mode === "major" ? [0, 4, 7] : [0, 3, 7];
  const fingers = CHORD_FINGERS[seventh ? "seventh" : "triad"][hand];
  const size = steps.length;
  const pc = tonicPc(spec.tonic);
  let start = rightStart((pc + semitones[0]!) % 12, spec.octaves) - semitones[0]!;
  if (hand === "left") start -= 12;
  const tone = (i: number) => {
    const octave = Math.floor(i / size);
    const midi = start + 12 * octave + semitones[i % size]!;
    return spell(midi, letterAbove(spec.tonic, steps[i % size]!)!);
  };
  return Array.from({ length: size * spec.octaves + 1 }, (_, p) =>
    Array.from({ length: size }, (_, i) => ({
      ...tone(p + i),
      finger: Number(fingers[p % size]![i]) as Finger,
    }))
  );
}

function chordEvents(spec: ExerciseSpec, hand: "right" | "left"): ScoreEvent[] {
  const up = chordPositions(spec, hand);
  const down = up.slice(0, -1).reverse();
  if (spec.kind !== "broken")
    return fillLastBar(
      [...up, ...down].map((notes) => ({ length: 2, notes })),
      8
    );
  const one = (n: FingeredNote): ScoreEvent => ({ length: 1, notes: [n] });
  // Up from the bottom of each position, down from the top, and the chord to end
  return fillLastBar(
    [
      ...up.flatMap((c) => c.map(one)),
      ...down.slice(0, -1).flatMap((c) => [...c].reverse().map(one)),
      { length: 3, notes: up[0]! },
    ],
    6
  );
}

// ── Finger patterns ───────────────────────────────────────────────────────────

export interface FingerPattern {
  /** Scale steps above the lowest note of each bar, one digit an eighth note */
  steps: string;
  /** The right hand's fingers going up; the left's are their mirror image */
  fingers: string;
  /** Over six notes, with a stretch between two fingers, not five in a row */
  wide: boolean;
}

const p = (steps: string, fingers: string): FingerPattern => ({
  steps,
  fingers,
  wide: steps.includes("5"),
});

/**
 * From a hand resting on five notes to one opening to a sixth. None ends on
 * its second or highest note: the next bar, or the turn, would repeat it.
 */
export const PATTERNS: FingerPattern[] = [
  p("01234323", "12345434"),
  p("02132432", "13243543"),
  p("01020343", "12131454"),
  p("04241432", "15352543"),
  p("01212343", "12323454"),
  p("02323432", "13434543"),
  p("02345432", "12345432"),
  p("02543432", "12543432"),
  p("02543234", "12543234"),
  p("01025432", "12125432"),
  p("05453423", "15453423"),
  p("05352543", "15352543"),
];

/**
 * What one hand plays in a pattern: from each step of the scale up, then
 * turned upside down from each step down, to end on the keynote. Every key has
 * the same fingers, thumb on a black key or not: that's the exercise.
 */
export function patternNotes(spec: ExerciseSpec, hand: "right" | "left"): FingeredNote[] {
  const { steps, fingers, wide } = PATTERNS[(spec.pattern ?? 1) - 1]!;
  const scale = SCALE_STEPS[spec.mode === "major" ? "major" : "natural"];
  const usual = rightStart(tonicPc(spec.tonic), spec.octaves);
  // The figures go on above the last octave: from a high keynote, too far
  const right = usual + 12 * spec.octaves > 88 ? usual - 12 : usual;
  const start = right - (hand === "left" ? 12 : 0);
  const note = (step: number, finger: number): FingeredNote => ({
    ...spell(start + 12 * Math.floor(step / 7) + scale[step % 7]!, letterAbove(spec.tonic, step)!),
    finger: (hand === "right" ? finger : 6 - finger) as Finger,
  });
  const top = wide ? 5 : 4;
  const from = Array.from({ length: 7 * spec.octaves }, (_, i) => i);
  const figure = [...steps].map((s, i) => [Number(s), Number(fingers[i])]);
  return [
    ...from.flatMap((low) => figure.map(([s, finger]) => note(low + s!, finger!))),
    ...from
      .reverse()
      .flatMap((low) => figure.map(([s, finger]) => note(low + top - s!, 6 - finger!))),
    note(0, 1),
  ];
}

/** The last event holds to the end of its bar */
function fillLastBar(events: ScoreEvent[], eighths: number): ScoreEvent[] {
  const last = events[events.length - 1];
  const before = events.slice(0, -1).reduce((sum, e) => sum + e.length, 0);
  return [...events.slice(0, -1), { ...last!, length: eighths - (before % eighths) }];
}

/** The fingers of one octave going up, or of each position of a chord, as text */
export function fingerSummary(spec: ExerciseSpec, hand: "right" | "left"): string {
  if (spec.kind === "pattern")
    return patternNotes(spec, hand)
      .slice(0, 8)
      .map((n) => n.finger)
      .join(" ");
  if (isChordKind(spec.kind))
    return chordPositions({ ...spec, octaves: 1 }, hand)
      .slice(0, -1)
      .map((c) => c.map((n) => n.finger).join(""))
      .join("  ");
  const perOctave = spec.kind === "arpeggio" ? 3 : spec.kind === "chromatic" ? 12 : 7;
  return exerciseNotes({ ...spec, octaves: 1, hands: hand }, hand)
    .slice(0, perOctave + 1)
    .map((n) => n.finger)
    .join(" ");
}

// ── Names ─────────────────────────────────────────────────────────────────────

const KIND_NAMES: Record<Exclude<ScaleKind, "arpeggio" | "chromatic">, string> = {
  major: "major scale",
  harmonic: "harmonic minor scale",
  melodic: "melodic minor scale",
  natural: "natural minor scale",
};

/** The dominant seventh of a key: "G7" in C */
const dominantName = (tonic: string) =>
  `${pitchLabel(spell(tonicPc(tonic) + 67, letterAbove(tonic, 4)!))}7`;

/** "F♯ harmonic minor scale", "C major arpeggio", "Chromatic scale from D" */
export function exerciseName(spec: ExerciseSpec): string {
  const key = keyLabel(spec.tonic);
  if (spec.kind === "chromatic") return `Chromatic scale from ${key}`;
  if (spec.kind === "arpeggio") return `${key} ${spec.mode} arpeggio`;
  if (spec.kind === "triad") return `${key} ${spec.mode} chord`;
  if (spec.kind === "broken") return `${key} ${spec.mode} broken chord`;
  if (spec.kind === "pattern") return `Pattern ${spec.pattern} in ${key} ${spec.mode}`;
  if (spec.kind === "seventh") return `${dominantName(spec.tonic)} in ${key} ${spec.mode}`;
  return `${key} ${KIND_NAMES[spec.kind]}`;
}

/** The name with what sets this version apart: also the document's title */
export function exerciseTitle(spec: ExerciseSpec): string {
  const octaves = spec.octaves === 1 ? "1 octave" : `${spec.octaves} octaves`;
  const hands = {
    right: "right hand",
    left: "left hand",
    both: "hands together",
    contrary: "contrary motion",
  }[spec.hands];
  return `${exerciseName(spec)}, ${octaves}, ${hands}`;
}

export function exerciseId(spec: ExerciseSpec): string {
  const which = spec.kind === "pattern" ? `${spec.kind}${spec.pattern}` : spec.kind;
  return `${EXERCISE_ID_PREFIX}${which}:${spec.tonic}:${spec.mode}:${spec.octaves}:${spec.hands}`;
}

/** A level's exercises, in the order they're shown */
export function levelExercises(
  level: ExerciseLevel,
  { octaves, hands, minorForm }: { octaves: Octaves; hands: ExerciseHands; minorForm: MinorForm }
): { scales: ExerciseSpec[]; arpeggios: ExerciseSpec[] } {
  const base = { octaves, hands };
  if (hands === "contrary") {
    // Three octaves would run off the piano
    if (octaves === 3) base.octaves = 2;
    // One hand would play the raised steps against the other's natural ones
    if (minorForm === "melodic") minorForm = "harmonic";
  }
  return {
    scales: [
      ...level.major.map((tonic) => ({ ...base, tonic, kind: "major", mode: "major" }) as const),
      ...level.minor.map((tonic) => ({ ...base, tonic, kind: minorForm, mode: "minor" }) as const),
      ...level.chromatic.map(
        (tonic) => ({ ...base, tonic, kind: "chromatic", mode: "major" }) as const
      ),
    ],
    arpeggios: [
      ...level.major.map((tonic) => ({ ...base, tonic, kind: "arpeggio", mode: "major" }) as const),
      ...level.minor.map((tonic) => ({ ...base, tonic, kind: "arpeggio", mode: "minor" }) as const),
    ],
  };
}

/** A level's chords; the sevenths start at Grade 3 */
export function levelChords(
  level: ExerciseLevel,
  { octaves, hands }: { octaves: Octaves; hands: ExerciseHands }
): Record<ChordKind, ExerciseSpec[]> {
  const keys = [
    ...level.major.map((tonic) => ({ tonic, mode: "major" }) as const),
    ...level.minor.map((tonic) => ({ tonic, mode: "minor" }) as const),
  ];
  const base = {
    octaves: octaves === 3 ? 2 : octaves,
    // Chords go the same way in both hands
    hands: hands === "contrary" ? "both" : hands,
  } as const;
  const of = (kind: ChordKind) => keys.map((key) => ({ ...base, ...key, kind }));
  return {
    triad: of("triad"),
    broken: of("broken"),
    seventh: EXERCISE_LEVELS.indexOf(level) >= 3 ? of("seventh") : [],
  };
}

/** The finger patterns in a key: those over five notes, and the wider ones */
export function keyPatterns(
  key: Pick<ExerciseSpec, "tonic" | "mode">,
  { octaves, hands }: { octaves: Octaves; hands: ExerciseHands }
): { five: ExerciseSpec[]; wide: ExerciseSpec[] } {
  const base = {
    ...key,
    kind: "pattern",
    octaves: octaves === 3 ? 2 : octaves,
    // The figures go the same way in both hands
    hands: hands === "contrary" ? "both" : hands,
  } as const;
  const of = (wide: boolean) =>
    PATTERNS.flatMap((q, i) => (q.wide === wide ? [{ ...base, pattern: i + 1 }] : []));
  return { five: of(false), wide: of(true) };
}

/** The exercise as a piece, ready to open */
export function buildExercise(spec: ExerciseSpec): MusicDocument {
  // 6/8 where three notes make a beat
  const compound = spec.kind === "arpeggio" || spec.kind === "broken";
  const eighths = compound ? 6 : 8;
  const events = (hand: "right" | "left") =>
    isChordKind(spec.kind)
      ? chordEvents(spec, hand)
      : fillLastBar(
          (spec.kind === "pattern" ? patternNotes : exerciseNotes)(spec, hand).map((n) => ({
            length: 1,
            notes: [n],
          })),
          eighths
        );
  return buildScore({
    id: exerciseId(spec),
    title: exerciseTitle(spec),
    key:
      spec.kind === "chromatic"
        ? null
        : { tonic: spec.tonic, mode: spec.mode, fifths: keyFifths(spec.tonic, spec.mode) },
    numerator: compound ? 6 : 4,
    denominator: compound ? 8 : 4,
    parts: handsOf(spec.hands).map((hand) => ({ hand, events: events(hand) })),
    movingClefs: true,
  });
}
