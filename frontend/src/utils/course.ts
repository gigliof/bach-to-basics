/**
 * The course: six units for each grade, each around a key, with a warm-up, a
 * finger pattern or chords, something to read, ear training and a study. All of
 * it is what the other tabs of Exercises have, put in an order. Nothing is
 * locked: what's here is what each step is, and what it takes to pass it.
 */
import { EAR_KINDS, EAR_ROUND, type EarKind } from "./earTraining";
import { EXERCISE_LEVELS, exerciseName, handsOf, keyLabel, type ExerciseSpec } from "./exercises";
import type { Mode } from "./musicTheory";
import { EXERCISE_BPM } from "./exerciseScore";
import { ROUND, type Clef } from "./noteReading";
import type { EarSpec } from "./routine";
import { practiceId, sightSummary, type PracticeSpec, type SightSpec } from "./sightReading";
import { STUDIES, studyId, studySummary, type Study } from "./studies";

/** A round of note reading cards */
export interface NotesSpec {
  kind: "notes";
  clefs: Clef;
  /** Index in EXERCISE_LEVELS */
  level: number;
}

export interface CourseStep {
  /** What its result is kept under; for what's played, the piece's id too */
  key: string;
  title: string;
  detail: string;
  spec: PracticeSpec | Study | EarSpec | NotesSpec;
  /** Right answers to pass, of how many; absent: a Test, in percent */
  round?: { pass: number; of: number };
  /** The slowest a Test of it may be, in percent of its tempo */
  speed: number;
  /** The same round as an earlier unit's: that one's result doesn't pass it */
  again: boolean;
}

export interface CourseUnit {
  /** "G major" */
  name: string;
  steps: CourseStep[];
}

export interface CourseGrade {
  label: string;
  units: CourseUnit[];
}

/** Where the progress is kept */
export const COURSE_KEY = "b2b-course";

/**
 * What passes a Test: what ABRSM calls a merit, 120 of 150. And at this speed
 * at least, in percent: slower than that is the speed of the grade before.
 */
export const TEST_PASS = 80;
const TEST_SPEED = 80;

/** ABRSM's guide to the speed of scales and arpeggios in each grade, in quarter notes a minute */
const EXAM_BPM = { scale: [54, 60, 66, 80, 100, 120], arpeggio: [52, 58, 63, 72, 80, 88] };
/** The app's own exercises go at the same speed in every grade */
const warmUpSpeed = (kind: "scale" | "arpeggio", grade: number) =>
  Math.max(TEST_SPEED, 5 * Math.round((EXAM_BPM[kind][grade]! * TEST_SPEED) / EXERCISE_BPM / 5));
const NOTES_PASS = 16;
const EAR_PASS = 8;

type Row = [key: string, study: string];

/**
 * The units' keys are the grade's, and some come back. Each study is in the
 * grade where the exam boards and publishers that list it have it (the Royal
 * Conservatory's 2022 syllabus, ABRSM's for 2025 and 2026, Henle's levels); the
 * others, by their notes a second, chords and hands, next to those. Few were
 * written in the later keys, so there the study is in another key, near when
 * it can be.
 */
const PLAN: Row[][] = [
  [
    ["C major", "czerny-recreations-01"],
    ["C major", "czerny-recreations-02"],
    ["G major", "beyer-op101-38"],
    ["F major", "gurlitt-op82-f-major"],
    ["A minor", "czerny-recreations-03"],
    ["C major", "czerny-op139-01"],
  ],
  [
    ["D major", "duvernoy-op176-10"],
    ["Bb major", "duvernoy-op176-02"],
    ["E minor", "duvernoy-op176-06"],
    ["D minor", "duvernoy-op176-07"],
    ["D major", "duvernoy-op176-09"],
    ["Bb major", "duvernoy-op176-19"],
  ],
  [
    ["A major", "gurlitt-op82-a-minor"],
    ["Eb major", "lemoine-op37-18"],
    ["B minor", "duvernoy-op176-11"],
    ["G minor", "burgmuller-op100-03"],
    ["A major", "lemoine-op37-17"],
    ["Eb major", "burgmuller-op100-02"],
  ],
  [
    ["E major", "burgmuller-op100-07"],
    ["Ab major", "lemoine-op37-29"],
    ["F# minor", "lemoine-op37-27"],
    ["C minor", "burgmuller-op100-04"],
    ["E major", "lemoine-op37-39"],
    ["Ab major", "lemoine-op37-50"],
  ],
  [
    ["B major", "czerny-op599-63"],
    ["Db major", "lemoine-op37-25"],
    ["C# minor", "burgmuller-op100-18"],
    ["F minor", "burgmuller-op100-15"],
    ["B major", "heller-op45-02"],
    ["Db major", "burgmuller-op100-21"],
  ],
  [
    ["F# major", "bach-invention-01"],
    ["G# minor", "bach-invention-04"],
    ["Bb minor", "heller-op45-19"],
    ["Eb minor", "czerny-op299-01"],
    ["F# major", "bach-invention-08"],
    ["G# minor", "bach-invention-13"],
  ],
];

/** One kind of ear training a unit, in this order */
const EARS: EarKind[] = ["intervals", "rhythms", "chords", "melodies"];
const HANDS = { right: "right hand", left: "left hand", both: "both hands" };

const played = (spec: PracticeSpec | Study, title: string, detail: string): CourseStep => ({
  key: spec.kind === "study" ? studyId(spec) : practiceId(spec),
  title,
  detail,
  spec,
  speed: TEST_SPEED,
  again: false,
});

function unit(grade: number, index: number): CourseUnit {
  const rows = PLAN[grade]!;
  const [key, file] = rows[index]!;
  const [tonic, mode] = key.split(" ") as [string, Mode];
  const name = `${keyLabel(tonic)} ${mode}`;
  // The very first two units are one hand each
  const hands: SightSpec["hands"] = grade > 0 || index > 1 ? "both" : index ? "left" : "right";
  const back = hands === "both" && rows.slice(0, index).some(([k]) => k === key);
  const { label, octaves } = EXERCISE_LEVELS[grade]!;
  const exercise = (kind: ExerciseSpec["kind"], rest: Partial<ExerciseSpec> = {}) => ({
    ...{ tonic, mode, kind, octaves, hands },
    ...rest,
  });
  const show = (kind: string, spec: ExerciseSpec) =>
    played(
      spec,
      exerciseName(spec),
      `${kind} · ${spec.octaves === 1 ? "1 octave" : `${spec.octaves} octaves`}, ${HANDS[hands]}`
    );

  const warmUp = exercise(back ? "arpeggio" : mode === "major" ? "major" : "harmonic");
  const warmUpStep = show("Warm-up", warmUp);
  const speed = warmUpSpeed(back ? "arpeggio" : "scale", grade);
  // Chords and patterns go up to two octaves; the sevenths start at Grade 3
  const narrower = { octaves: octaves === 3 ? 2 : octaves } as const;
  const chords = exercise(!back ? "broken" : grade < 3 ? "triad" : "seventh", narrower);
  const pattern = exercise("pattern", {
    ...narrower,
    pattern: ((grade * 3 + index / 2) % 12) + 1,
  });

  const sight: SightSpec = { kind: "sight", level: grade, piece: index + 1, hands };
  const clefs: Clef = index ? "bass" : "treble";
  const ear = EARS[index % EARS.length]!;
  const earAgain = index >= EARS.length;
  const study = STUDIES.find((s) => s.file === file);
  if (!study) throw new Error(`No such study: ${file}`);

  return {
    name: name + (back ? ", again" : hands === "both" ? "" : `, ${HANDS[hands]}`),
    steps: [
      {
        ...warmUpStep,
        speed,
        detail: warmUpStep.detail + (speed > TEST_SPEED ? `, ${speed}% speed` : ""),
      },
      index % 2 ? show("Chords", chords) : show("Finger pattern", pattern),
      hands === "both"
        ? played(sight, `Sight-reading, piece ${index + 1}`, `Reading · ${sightSummary(sight)}`)
        : {
            key: `notes:${clefs}:${grade}`,
            title: "Note reading",
            detail: `Reading · ${index ? "Bass" : "Treble"} clef, ${ROUND} notes`,
            spec: { kind: "notes", clefs, level: grade },
            round: { pass: NOTES_PASS, of: ROUND },
            speed: 0,
            again: false,
          },
      {
        key: `ear:${ear}:${grade}${earAgain ? ":again" : ""}`,
        title: `${EAR_KINDS.find((k) => k.value === ear)!.label} by ear${earAgain ? ", again" : ""}`,
        detail: `Ear training · ${label}`,
        spec: { kind: "ear", ear, level: grade },
        round: { pass: EAR_PASS, of: EAR_ROUND },
        speed: 0,
        again: earAgain,
      },
      played(
        study,
        study.title,
        `Study · ${study.collection.split(",")[0]} · ${studySummary(study)}`
      ),
    ],
  };
}

export const COURSE: CourseGrade[] = PLAN.map((rows, grade) => ({
  label: EXERCISE_LEVELS[grade]!.label,
  units: rows.map((_, index) => unit(grade, index)),
}));

const BY_KEY = new Map(
  COURSE.flatMap((g) => g.units.flatMap((u) => u.steps.map((s) => [s.key, s] as const)))
);

/** The hands a Test of it must have had: both, unless it's written for one */
export const stepHands = ({ spec }: CourseStep): ("right" | "left")[] =>
  "hands" in spec ? handsOf(spec.hands) : ["right", "left"];

/** What was played in a Test, or is about to be */
export interface TestedRun {
  hands: readonly string[];
  /** In percent of the piece's tempo */
  tempoPct: number;
  /** Not only the part between A and B */
  whole: boolean;
}

/** What a Test lacks to count for this step; null: nothing */
export function testLacks(step: CourseStep, { hands, tempoPct, whole }: TestedRun): string | null {
  if (!whole) return "The course asks for the whole piece.";
  const needed = stepHands(step);
  if (!needed.every((h) => hands.includes(h)))
    return `The course asks for ${needed.length > 1 ? "both hands" : `the ${needed[0]} hand`}.`;
  if (tempoPct < step.speed) return `The course asks for ${step.speed}% speed or more.`;
  return null;
}

/** The step a Test of this piece counts for */
export function testedStep(id: string, run: TestedRun): CourseStep | null {
  const step = BY_KEY.get(id);
  return step && !step.round && !testLacks(step, run) ? step : null;
}

/** "Test: 80%", "Pass: 8 of 10" */
export const goalLabel = ({ round }: CourseStep) =>
  round ? `Pass: ${round.pass} of ${round.of}` : `Test: ${TEST_PASS}%`;
export const goalHint = ({ round, speed }: CourseStep) =>
  round
    ? `${round.pass} of ${round.of} right at the first try, in one round`
    : `${TEST_PASS}% or more in a Test of the whole piece, at ${speed}% speed or more`;

/** "Best 95%", "Best 9 of 10" */
export const bestLabel = ({ round }: CourseStep, best: number) =>
  `Best ${round ? `${best} of ${round.of}` : `${best}%`}`;

export const passes = ({ round }: CourseStep, best: number | null) =>
  best !== null && best >= (round?.pass ?? TEST_PASS);

/** The first step still to do, from this one on; null if there's none */
export function stepToDo(done: boolean[], from = 0): number | null {
  const next = done.findIndex((d, i) => i >= from && !d);
  return next < 0 ? null : next;
}

/** The unit to go on with: the next one unfinished, or one left behind */
export const unitToDo = (finished: boolean[], after = -1): number | null =>
  stepToDo(finished, after + 1) ?? stepToDo(finished);

// ── What's been done, as it's kept ────────────────────────────────────────────

export interface CourseProgress {
  /** The best result of each step, by its key */
  scores: Record<string, number>;
  /** Steps marked as done by hand, by whoever plays a piano the app can't hear */
  ticked: string[];
}

const fieldsOf = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** From storage or a backup, which may be damaged: only what can be used */
export function checkedProgress(value: unknown): CourseProgress {
  const { scores, ticked } = fieldsOf(value);
  return {
    scores: Object.fromEntries(
      Object.entries(fieldsOf(scores)).filter(
        (e): e is [string, number] => typeof e[1] === "number" && e[1] >= 0 && e[1] <= 100
      )
    ),
    ticked: Array.isArray(ticked) ? ticked.filter((k): k is string => typeof k === "string") : [],
  };
}

/** What was done in either */
export function mergeProgress(here: CourseProgress, other: CourseProgress): CourseProgress {
  const scores = { ...here.scores };
  for (const [key, score] of Object.entries(other.scores))
    scores[key] = Math.max(scores[key] ?? 0, score);
  return { scores, ticked: [...new Set([...here.ticked, ...other.ticked])] };
}
