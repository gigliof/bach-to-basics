/** The course (utils/course.ts): where you are in it, what you've passed, and moving through it. */
import { create } from "zustand";
import { bestForSong } from "../utils/bestScores";
import {
  checkedProgress,
  COURSE,
  COURSE_KEY,
  passes,
  stepHands,
  stepToDo,
  testedStep,
  type CourseProgress,
  type CourseStep,
} from "../utils/course";
import { bestEarRound } from "../utils/earTraining";
import { bestRound } from "../utils/noteReading";
import type { SongEntry } from "./library";
import { backToList, useRoutine } from "./routine";
import { useAppStore } from "./useAppStore";

interface Place {
  grade: number;
  unit: number;
}

interface Kept extends Place, CourseProgress {
  /** The step being practised */
  active: (Place & { step: number }) | null;
}

interface CourseState extends Kept {
  /** Show a unit */
  choose: (grade: number, unit: number) => void;
  /** Mark a step as done by hand, or as not done */
  tick: (key: string) => void;
  /** Open a step of the unit shown */
  begin: (step: number) => Promise<void>;
  /** On to the next step still to do, or back to the list after the last */
  next: () => Promise<void>;
  /** The step being practised is over, or left for later */
  leave: () => void;
  /** Back to the list */
  end: () => void;
  /** A result of a step: kept if it's the best */
  record: (step: CourseStep, score: number) => void;
}

const stepsAt = (p: Place): CourseStep[] | undefined =>
  typeof p.grade === "number" ? COURSE[p.grade]?.units[p.unit]?.steps : undefined;

function load(): Kept {
  let saved: Partial<Kept> = {};
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(COURSE_KEY) ?? "{}");
    if (typeof kept === "object" && kept !== null) saved = kept;
  } catch {
    /* damaged, or storage unavailable: from the start */
  }
  const { grade = 0, unit = 0, active } = saved;
  return {
    ...checkedProgress(saved),
    ...(stepsAt({ grade, unit }) ? { grade, unit } : { grade: 0, unit: 0 }),
    active: active && stepsAt(active)?.[active.step] ? active : null,
  };
}

export const useCourse = create<CourseState>((set, get) => {
  const keep = (patch: Partial<Kept>) => {
    set(patch);
    const { grade, unit, active, scores, ticked } = get();
    try {
      localStorage.setItem(
        COURSE_KEY,
        JSON.stringify({ version: 1, grade, unit, active, scores, ticked })
      );
    } catch {
      /* storage unavailable: it lasts until the app closes */
    }
  };

  return {
    ...load(),

    choose: (grade, unit) => keep({ grade, unit }),

    tick: (key) => {
      const { ticked } = get();
      keep({ ticked: ticked.includes(key) ? ticked.filter((k) => k !== key) : [...ticked, key] });
    },

    begin: async (index) => {
      const { grade, unit } = get();
      const step = stepsAt({ grade, unit })?.[index];
      if (!step) return;
      useRoutine.getState().leave(); // one bar at a time
      const active = { grade, unit, step: index };
      keep({ active });
      const app = useAppStore.getState();
      const { spec } = step;
      if (spec.kind === "ear" || spec.kind === "notes") {
        app.pause();
        return app.setAppMode("exercises"); // it shows the step
      }
      if (app.document?.id === step.key) app.setAppMode("practice");
      else await app.openExercise(spec);
      // It couldn't be opened: the app said so, and there's nothing to practise
      if (get().active === active && useAppStore.getState().document?.id !== step.key)
        keep({ active: null });
    },

    next: async () => {
      const { active } = get();
      if (!active) return;
      const { library } = useAppStore.getState();
      const done = (stepsAt(active) ?? []).map((s) => stepState(s, get(), library).done);
      const following = stepToDo(done, active.step + 1);
      if (following === null) return get().end();
      keep({ grade: active.grade, unit: active.unit });
      await get().begin(following);
    },

    leave: () => {
      if (get().active) keep({ active: null });
    },

    end: () => {
      const { active } = get();
      if (!active) return;
      keep({ grade: active.grade, unit: active.unit, active: null });
      backToList();
    },

    record: ({ key }, score) => {
      const { scores } = get();
      if (score > (scores[key] ?? 0)) keep({ scores: { ...scores, [key]: score } });
    },
  };
});

/**
 * How a step stands. What was played before, or outside the course, counts:
 * its best Test, or its best round unless an earlier step of the grade is the
 * same round.
 */
export function stepState(
  step: CourseStep,
  { scores, ticked }: CourseProgress,
  library: SongEntry[]
): { best: number | null; passed: boolean; done: boolean } {
  const { spec, key, again } = step;
  const before = (() => {
    if (again) return null;
    if (spec.kind === "ear") return bestEarRound(spec.ear, spec.level);
    if (spec.kind === "notes") return bestRound(spec.level, spec.clefs)?.right ?? null;
    const entry = library.find((e) => e.id === key);
    return (
      (entry &&
        bestForSong(entry.fingerprint, undefined, { hands: stepHands(step), tempoPct: step.speed })
          ?.score) ??
      null
    );
  })();
  const kept = scores[key] ?? null;
  const best = kept === null ? before : Math.max(kept, before ?? 0);
  const passed = passes(step, best);
  return { best, passed, done: passed || ticked.includes(key) };
}

/** The step being practised */
export const activeStep = ({ active }: Pick<Kept, "active">): CourseStep | null =>
  (active && stepsAt(active)?.[active.step]) ?? null;

// A finished Test of a step's piece counts, wherever it was started from
useAppStore.subscribe(({ testState, document }, before) => {
  if (testState === before.testState || testState?.phase !== "results" || !document) return;
  const { hands, tempoPct, section } = testState;
  const step = testedStep(document.id, { hands, tempoPct, whole: section === "piece" });
  if (step) useCourse.getState().record(step, testState.result.score);
});

// Today's routine was started: its bar takes the course's place
useRoutine.subscribe(({ routine }) => {
  if (routine && routine.active !== null) useCourse.getState().leave();
});
