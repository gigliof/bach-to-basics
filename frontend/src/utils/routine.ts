/**
 * The daily routine: a short session put together from what you've practised.
 * A warm-up from your grade, a study, a piece to read at sight, ear training, the
 * song you're working on, and one you haven't played for a while. Without songs
 * in the library, exercises take their places.
 *
 * Pure: the store (store/routine.ts) keeps it and the views show it.
 */
import { importedSongs, relativeDay, type SongEntry } from "../store/library";
import { dayKey, daysBefore, songTotals, type PracticeLog } from "../store/practiceLog";
import {
  EXERCISE_LEVELS,
  exerciseId,
  exerciseName,
  keyPatterns,
  levelChords,
  levelExercises,
  type ExerciseSpec,
} from "./exercises";
import { EAR_KINDS, type EarKind } from "./earTraining";
import { earTrainingId } from "./exerciseId";
import { sightId, sightSummary, type PracticeSpec, type SightSpec } from "./sightReading";
import { STUDIES, studyId, studySummary, type Study } from "./studies";

export type RoutineLength = 10 | 20 | 30;
export type RoutineHands = SightSpec["hands"];
export type RoutineSlot = "warmup" | "study" | "sight" | "ear" | "song" | "review";

export interface EarSpec {
  kind: "ear";
  ear: EarKind;
  /** Index in EXERCISE_LEVELS */
  level: number;
}

export interface RoutineStep {
  slot: RoutineSlot;
  /** Of the exercise or the song: also what the practice log calls it */
  id: string;
  title: string;
  detail: string;
  /** What to build, or to listen to; absent: a song in the library */
  spec?: PracticeSpec | Study | EarSpec;
  minutes: number;
  /** Practised in this step so far */
  seconds: number;
  done: boolean;
}

export interface Routine {
  /** The local day it's for */
  day: string;
  /** Index in EXERCISE_LEVELS */
  level: number;
  hands: RoutineHands;
  length: RoutineLength;
  steps: RoutineStep[];
  /** The step being practised */
  active: number | null;
}

/** Minutes for each step; the shorter the session, the fewer steps */
const PLANS: Record<RoutineLength, [RoutineSlot, number][]> = {
  10: [
    ["warmup", 2],
    ["sight", 3],
    ["song", 5],
  ],
  20: [
    ["warmup", 3],
    ["study", 4],
    ["sight", 3],
    ["ear", 3],
    ["song", 7],
  ],
  30: [
    ["warmup", 4],
    ["study", 6],
    ["sight", 4],
    ["ear", 3],
    ["song", 9],
    ["review", 4],
  ],
};

/** The song you're working on: the one practised most in this many days */
const RECENT_DAYS = 14;
/** Unread pieces to choose from */
const SIGHT_CHOICES = 12;
/** Moving on after less than this leaves the step for later */
const DONE_SECONDS = 10;
/** The level of the studies for each grade; the hardest are beyond them all */
const STUDY_LEVEL = [1, 2, 2, 3, 3, 4];
/** A study comes back until it's been practised on this many days */
const STUDY_DAYS = 5;

export interface RoutineContext {
  level: number;
  hands: RoutineHands;
  library: SongEntry[];
  log: PracticeLog;
  today: Date;
}

type Choice = Pick<RoutineStep, "id" | "title" | "detail" | "spec">;

/** The last day each piece was practised */
const lastPractised = (log: PracticeLog) =>
  new Map(songTotals(log).map((s) => [s.songId, s.lastDay]));

/** One of each in turn: [a1, a2], [b1] -> a1, b1, a2 */
function alternate<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();
}

/** The grade's exercises: those never played first, then the longest ago */
function exerciseChoices({ level, hands, log }: RoutineContext, label: string): Choice[] {
  const grade = EXERCISE_LEVELS[level]!;
  const options = { octaves: grade.octaves, hands, minorForm: "harmonic" } as const;
  const { scales, arpeggios } = levelExercises(grade, options);
  const { triad, broken, seventh } = levelChords(grade, options);
  const { five, wide } = keyPatterns({ tonic: grade.major[0]!, mode: "major" }, options);
  // The hand opens to a sixth once it goes over two octaves
  const patterns = grade.octaves === 1 ? five : wide;
  const last = lastPractised(log);
  const detail = (s: ExerciseSpec) =>
    `${label} · ${s.octaves === 1 ? "1 octave" : `${s.octaves} octaves`}, ${
      { right: "right hand", left: "left hand", both: "both hands", contrary: "contrary motion" }[
        s.hands
      ]
    }`;
  return alternate([scales, arpeggios, triad, broken, seventh, patterns])
    .map((spec) => ({ spec, id: exerciseId(spec) }))
    .sort((a, b) => (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? ""))
    .map(({ spec, id }) => ({ id, spec, title: exerciseName(spec), detail: detail(spec) }));
}

/**
 * The grade's studies: the one you're learning first, then those never played,
 * then those you've finished, the longest ago first
 */
function studyChoices({ level, log, today }: RoutineContext): Choice[] {
  const studies = STUDIES.filter((s) => s.level === STUDY_LEVEL[level]).map((spec) => {
    const id = studyId(spec);
    const days = Object.keys(log)
      .filter((day) => (log[day]![id] ?? 0) >= DONE_SECONDS)
      .sort();
    return { spec, id, days: days.length, last: days.at(-1) ?? "" };
  });
  const learning = studies.filter((s) => s.days > 0 && s.days < STUDY_DAYS);
  const fresh = studies.filter((s) => s.days === 0);
  const finished = studies.filter((s) => s.days >= STUDY_DAYS);
  return [
    ...learning.sort((a, b) => b.last.localeCompare(a.last)),
    ...fresh,
    ...finished.sort((a, b) => a.last.localeCompare(b.last)),
  ].map(({ spec, id, last }) => ({
    id,
    spec,
    title: spec.title,
    // Noon: a day alone would be read as UTC, and could be the day before here
    detail: `Study · ${last ? `played ${relativeDay(`${last}T12:00`, today)}` : studySummary(spec)}`,
  }));
}

/** The next pieces you haven't read */
function sightChoices({ level, hands, log }: RoutineContext): Choice[] {
  const read = lastPractised(log);
  const choices: Choice[] = [];
  for (let piece = 1; choices.length < SIGHT_CHOICES; piece++) {
    const spec: SightSpec = { kind: "sight", level, piece, hands };
    const id = sightId(spec);
    if (!read.has(id))
      choices.push({
        id,
        spec,
        title: `Sight-reading, piece ${piece}`,
        detail: sightSummary(spec),
      });
  }
  return choices;
}

/** Each kind of ear training: those never practised first, then the longest ago */
function earChoices({ level, log }: RoutineContext): Choice[] {
  const last = lastPractised(log);
  return EAR_KINDS.map(({ value, label }): Choice => ({
    id: earTrainingId(value),
    spec: { kind: "ear", ear: value, level },
    title: `${label} by ear`,
    detail: `Ear training · ${EXERCISE_LEVELS[level]!.label}`,
  })).sort((a, b) => (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? ""));
}

/** Your songs, the most practised of the last days first, then the last opened */
function songChoices({ library, log, today }: RoutineContext): Choice[] {
  const recent = new Map<string, number>();
  for (let i = 0; i < RECENT_DAYS; i++)
    for (const [id, s] of Object.entries(log[dayKey(daysBefore(today, i))] ?? {}))
      recent.set(id, (recent.get(id) ?? 0) + s);
  return importedSongs(library)
    .sort(
      (a, b) =>
        (recent.get(b.id) ?? 0) - (recent.get(a.id) ?? 0) || b.openedAt.localeCompare(a.openedAt)
    )
    .map((e) => ({
      id: e.id,
      title: e.title,
      detail: `Your piece · ${
        e.practice.loopStart !== null && e.practice.loopEnd !== null
          ? "with the loop you saved"
          : e.playedAt
            ? `played ${relativeDay(e.playedAt, today)}`
            : "not played yet"
      }`,
    }));
}

/** Your songs, the one not played for longest first; those never played last */
function reviewChoices({ library, today }: RoutineContext): Choice[] {
  return importedSongs(library)
    .sort((a, b) => (a.playedAt ?? "9999").localeCompare(b.playedAt ?? "9999"))
    .map((e) => ({
      id: e.id,
      title: e.title,
      detail: `Keep it fresh · ${
        e.playedAt ? `played ${relativeDay(e.playedAt, today)}` : "not played yet"
      }`,
    }));
}

/** What a step can be, best first, without what the others already are */
function choicesFor(slot: RoutineSlot, ctx: RoutineContext, taken: Set<string>): Choice[] {
  const free = (list: Choice[]) => list.filter((c) => !taken.has(c.id));
  if (slot === "warmup") return free(exerciseChoices(ctx, "Warm-up"));
  if (slot === "study") return free(studyChoices(ctx));
  if (slot === "sight") return free(sightChoices(ctx));
  if (slot === "ear") return free(earChoices(ctx));
  const songs = free(slot === "song" ? songChoices(ctx) : reviewChoices(ctx));
  return songs.length ? songs : free(exerciseChoices(ctx, "Technique"));
}

const others = (steps: RoutineStep[], except?: RoutineStep) =>
  new Set(steps.filter((s) => s !== except).map((s) => s.id));

/**
 * Today's session. From an earlier plan for today it keeps the steps already
 * practised, and the others where they're still on offer.
 */
export function planRoutine(
  ctx: RoutineContext,
  length: RoutineLength,
  before: Routine | null = null
): Routine {
  const day = dayKey(ctx.today);
  const old = before?.day === day ? before.steps : [];
  const steps: RoutineStep[] = [];
  const started = old.filter((s) => s.seconds > 0);
  for (const [slot, minutes] of PLANS[length]) {
    const was = old.find((s) => s.slot === slot);
    if (was && was.seconds > 0) {
      steps.push({ ...was, minutes });
      continue;
    }
    const choices = choicesFor(slot, ctx, others([...steps, ...started]));
    const choice = choices.find((c) => c.id === was?.id) ?? choices[0];
    if (choice) steps.push({ slot, ...choice, minutes, seconds: 0, done: false });
  }
  // Practised already, though a shorter session leaves it out
  for (const s of started) if (!steps.some((n) => n.slot === s.slot)) steps.push(s);
  const activeId = before && before.active !== null ? old[before.active]?.id : undefined;
  const active = steps.findIndex((s) => s.id === activeId);
  const { level, hands } = ctx;
  return { day, level, hands, length, steps, active: active < 0 ? null : active };
}

/** Something else for a step: the next on offer, round to the first again */
export function swapStep(routine: Routine, index: number, ctx: RoutineContext): Routine {
  const step = routine.steps[index]!;
  const choices = choicesFor(step.slot, ctx, others(routine.steps, step));
  if (!choices.length) return routine;
  const choice = choices[(choices.findIndex((c) => c.id === step.id) + 1) % choices.length]!;
  const swapped: RoutineStep = {
    slot: step.slot,
    ...choice,
    minutes: step.minutes,
    seconds: 0,
    done: false,
  };
  return { ...routine, steps: routine.steps.map((s, i) => (i === index ? swapped : s)) };
}

/** A second of practice on `id` counts for the step being practised, if that's it */
export function countPractice(routine: Routine, id: string, seconds: number): Routine {
  const step = routine.active === null ? null : routine.steps[routine.active];
  if (step?.id !== id) return routine;
  return {
    ...routine,
    steps: routine.steps.map((s) => (s === step ? { ...s, seconds: s.seconds + seconds } : s)),
  };
}

/** Leave the step being practised: it's done if it was practised at all */
export function leaveStep(routine: Routine): Routine {
  const { active } = routine;
  return {
    ...routine,
    active: null,
    steps: routine.steps.map((s, i) =>
      i === active ? { ...s, done: s.done || s.seconds >= DONE_SECONDS } : s
    ),
  };
}

/** The next step still to do after `index`; null: none further on */
export function stepAfter(routine: Routine, index: number): number | null {
  const next = routine.steps.findIndex((s, i) => i > index && !s.done);
  return next < 0 ? null : next;
}

/** The ear training being practised in the routine, if that's the step it's on */
export function activeEar(routine: Routine | null): EarSpec | null {
  const spec = routine && routine.active !== null ? routine.steps[routine.active]?.spec : null;
  return spec?.kind === "ear" ? spec : null;
}

export const allDone = (routine: Routine) => routine.steps.every((s) => s.done);

/** "3:05"; the time left in a step, never below zero */
export function timeLeft(step: RoutineStep): string {
  const left = Math.max(0, Math.ceil(step.minutes * 60 - step.seconds));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
