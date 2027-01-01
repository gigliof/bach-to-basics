import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => {
  const kept = new Map<string, string>();
  const localStorage = {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
  };
  vi.stubGlobal("localStorage", localStorage);
  return localStorage;
});

import type { MusicDocument } from "@bach-to-basics/shared";
import type { TestState } from "../store/useAppStore";
import { BACKUP_APP, restoreBackup } from "../store/backup";
import { activeStep, stepState, useCourse } from "../store/course";
import { useRoutine } from "../store/routine";
import { useAppStore } from "../store/useAppStore";
import { bestForSong, bestScoreKey } from "../utils/bestScores";
import {
  checkedProgress,
  COURSE,
  COURSE_KEY,
  goalLabel,
  mergeProgress,
  passes,
  stepHands,
  stepToDo,
  testedStep,
  unitToDo,
} from "../utils/course";
import { saveEarRound } from "../utils/earTraining";
import { buildExercise, EXERCISE_LEVELS, exerciseNotes, isChordKind } from "../utils/exercises";
import { buildSight } from "../utils/sightReading";

const all = COURSE.flatMap((g, grade) =>
  g.units.flatMap((u, unit) => u.steps.map((step) => ({ step, grade, unit })))
);

describe("the course", () => {
  it("has six grades of six units of five steps, none of them twice", () => {
    expect(COURSE.map((g) => g.label)).toEqual(EXERCISE_LEVELS.map((l) => l.label));
    expect(COURSE.map((g) => g.units.length)).toEqual([6, 6, 6, 6, 6, 6]);
    expect(all).toHaveLength(180);
    expect(new Set(all.map(({ step }) => step.key)).size).toBe(180);
    for (const { units } of COURSE) expect(new Set(units.map((u) => u.name)).size).toBe(6);
  });

  it("starts one hand at a time, in C major", () => {
    const [right, left, together] = COURSE[0].units;
    expect(right.name).toBe("C major, right hand");
    expect(right.steps.map((s) => s.title)).toEqual([
      "C major scale",
      "Pattern 1 in C major",
      "Note reading",
      "Intervals by ear",
      "100 Recreations No. 1",
    ]);
    expect(right.steps.map(goalLabel)).toEqual([
      "Test: 80%",
      "Test: 80%",
      "Pass: 16 of 20",
      "Pass: 8 of 10",
      "Test: 80%",
    ]);
    expect(left.name).toBe("C major, left hand");
    expect(left.steps[2].detail).toBe("Reading · Bass clef, 20 notes");
    expect(together.name).toBe("G major");
    expect(COURSE[0].units[5].steps[0].title).toBe("C major arpeggio");
  });

  it("keeps to its grade's keys, and every exercise and piece can be made", () => {
    for (const { step, grade } of all) {
      const { spec } = step;
      if (spec.kind === "ear" || spec.kind === "notes" || spec.kind === "study") continue;
      if (spec.kind === "sight") {
        expect(buildSight(spec).id).toBe(step.key);
        continue;
      }
      expect(EXERCISE_LEVELS[grade][spec.mode]).toContain(spec.tonic);
      expect(buildExercise(spec).id).toBe(step.key);
      for (const hand of stepHands(step))
        if (!isChordKind(spec.kind) && spec.kind !== "pattern")
          expect(exerciseNotes(spec, hand).length).toBeGreaterThan(5);
    }
  });

  it("has harder studies in later grades", () => {
    const levels = COURSE.map((g) =>
      g.units.map((u) => (u.steps[4].spec.kind === "study" ? u.steps[4].spec.level : 0))
    );
    expect(levels.map((l) => [...new Set(l)])).toEqual([[1], [2], [2], [3], [3], [4]]);
  });

  it("finds what's next, and what was left behind", () => {
    expect(stepToDo([true, false, true, false])).toBe(1);
    expect(stepToDo([true, false, true, false], 2)).toBe(3);
    expect(stepToDo([false, true], 1)).toBeNull();
    expect(unitToDo([false, true, false], 1)).toBe(2);
    expect(unitToDo([false, true, true], 1)).toBe(0);
    expect(unitToDo([true, true])).toBeNull();
  });

  it("is passed with the whole piece and all its hands", () => {
    const [scale] = COURSE[0].units[0].steps;
    const [together] = COURSE[0].units[2].steps;
    expect(testedStep(scale.key, ["right"])).toBe(scale);
    expect(testedStep(together.key, ["right"])).toBeNull();
    expect(testedStep(together.key, ["left", "right"])).toBe(together);
    expect(testedStep("a song", ["left", "right"])).toBeNull();
    expect(passes(scale, 79)).toBe(false);
    expect(passes(scale, 80)).toBe(true);
    expect(passes(scale, null)).toBe(false);
  });
});

describe("its progress", () => {
  it("leaves out what can't be used", () => {
    const empty = { scores: {}, ticked: [] };
    for (const bad of [null, 5, "x", [], { scores: [], ticked: {} }])
      expect(checkedProgress(bad)).toEqual(empty);
    expect(
      checkedProgress({ scores: { a: 90, b: "90", c: -1, d: 1e9 }, ticked: ["a", 5, null] })
    ).toEqual({ scores: { a: 90 }, ticked: ["a"] });
  });

  it("keeps the best of two devices", () => {
    expect(
      mergeProgress(
        { scores: { a: 90, b: 50 }, ticked: ["x"] },
        { scores: { a: 70, b: 80, c: 9 }, ticked: ["x", "y"] }
      )
    ).toEqual({ scores: { a: 90, b: 80, c: 9 }, ticked: ["x", "y"] });
  });

  it("asks a best score for the hands it needs", () => {
    const run = (score: number) => ({ score, tempoPct: 100, date: "2027-01-01" });
    const store = {
      getItem: () =>
        JSON.stringify({
          [bestScoreKey("f", ["right"], null)]: run(95),
          [bestScoreKey("f", ["left", "right"], null)]: run(70),
        }),
      setItem: () => {},
    };
    expect(bestForSong("f", store)?.score).toBe(95);
    expect(bestForSong("f", store, ["right", "left"])?.score).toBe(70);
    expect(bestForSong("f", store, ["left"])?.score).toBe(70);
  });
});

describe("going through it", () => {
  const openExercise = vi.fn((spec: { kind: string }) => {
    const step = all.find(({ step: s }) => s.spec === spec)?.step;
    useAppStore.setState({ document: { id: step?.key } as MusicDocument, appMode: "practice" });
    return Promise.resolve();
  });
  const finishTest = (score: number, hands: string[], section = "piece") => {
    useAppStore.setState({
      testState: { phase: "results", result: { score }, hands, section } as unknown as TestState,
    });
    useAppStore.setState({ testState: null });
  };
  const state = (step: number, unit = 0) =>
    stepState(COURSE[0].units[unit].steps[step], useCourse.getState(), []);

  beforeEach(() => {
    storage.clear();
    openExercise.mockClear();
    useRoutine.setState({ routine: null });
    useCourse.setState({ grade: 0, unit: 0, active: null, scores: {}, ticked: [] });
    useAppStore.setState({
      document: null,
      testState: null,
      appMode: "exercises",
      library: [],
      openExercise,
      pause: () => {},
    });
  });

  it("opens a step, counts its Test and goes on to the next", async () => {
    const course = useCourse.getState();
    await course.begin(0);
    expect(useAppStore.getState().appMode).toBe("practice");
    finishTest(70, ["right"]);
    expect(state(0)).toEqual({ best: 70, passed: false, done: false });
    finishTest(92, ["right"], "loop");
    expect(state(0).best).toBe(70);
    finishTest(85, ["right"]);
    finishTest(60, ["right"]);
    expect(state(0)).toEqual({ best: 85, passed: true, done: true });
    await course.next();
    expect(activeStep(useCourse.getState())?.title).toBe("Pattern 1 in C major");
  });

  it("shows rounds in Exercises, and skips what's done", async () => {
    const course = useCourse.getState();
    const { steps } = COURSE[0].units[0];
    course.tick(steps[3].key);
    await course.begin(2);
    expect(useAppStore.getState().appMode).toBe("exercises");
    expect(openExercise).not.toHaveBeenCalled();
    course.record(steps[2], 15);
    expect(state(2).done).toBe(false);
    course.record(steps[2], 16);
    expect(state(2).done).toBe(true);
    await course.next();
    expect(activeStep(useCourse.getState())).toBe(steps[4]);
    await course.next();
    expect(useCourse.getState().active).toBeNull();
    expect(useAppStore.getState().appMode).toBe("exercises");
  });

  it("can be marked by hand, and unmarked", () => {
    const { key } = COURSE[0].units[0].steps[4];
    useCourse.getState().tick(key);
    expect(state(4)).toEqual({ best: null, passed: false, done: true });
    useCourse.getState().tick(key);
    expect(state(4).done).toBe(false);
  });

  it("counts a round played before, but not for the unit that asks for it again", () => {
    saveEarRound("intervals", 0, 9);
    expect(state(3)).toEqual({ best: 9, passed: true, done: true });
    expect(COURSE[0].units[4].steps[3].title).toBe("Intervals by ear, again");
    expect(state(3, 4)).toEqual({ best: null, passed: false, done: false });
  });

  it("gives way to today's routine, and the other way round", async () => {
    await useCourse.getState().begin(0);
    const step = { slot: "song", id: "a", title: "", detail: "", minutes: 1, seconds: 0 };
    const routine = { day: "", level: 0, hands: "both", length: 10, steps: [step], active: 0 };
    useRoutine.setState({ routine: routine as never });
    expect(useCourse.getState().active).toBeNull();
    await useCourse.getState().begin(1);
    expect(useRoutine.getState().routine?.active).toBeNull();
    expect(useCourse.getState().active?.step).toBe(1);
  });

  it("doesn't stay on a step that couldn't be opened", async () => {
    useAppStore.setState({ openExercise: () => Promise.resolve() });
    await useCourse.getState().begin(4);
    expect(useCourse.getState().active).toBeNull();
  });

  it("comes back from a backup, without losing what's here", async () => {
    useCourse.getState().choose(2, 3);
    useCourse.getState().record(COURSE[0].units[0].steps[0], 90);
    const saved = { scores: { other: 85, bad: "x" }, ticked: ["t"], grade: 0, unit: 0 };
    await restoreBackup({
      app: BACKUP_APP,
      version: 1,
      exportedAt: "",
      storage: { [COURSE_KEY]: JSON.stringify(saved) },
      songs: [],
      lastSongId: null,
    });
    expect(JSON.parse(storage.getItem(COURSE_KEY)!)).toMatchObject({
      grade: 2,
      unit: 3,
      scores: { [COURSE[0].units[0].steps[0].key]: 90, other: 85 },
      ticked: ["t"],
    });
  });
});
