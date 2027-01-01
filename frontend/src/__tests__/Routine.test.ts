import { describe, expect, it } from "vitest";
import { DEFAULT_PRACTICE, type SongEntry } from "../store/library";
import { EXERCISE_LEVELS } from "../utils/exercises";
import {
  activeEar,
  allDone,
  countPractice,
  leaveStep,
  planRoutine,
  stepAfter,
  swapStep,
  timeLeft,
  type RoutineContext,
} from "../utils/routine";
import { STUDIES, studyId } from "../utils/studies";

const today = new Date(2026, 11, 25, 9);
const song = (id: string, daysAgo: number | null, over: Partial<SongEntry> = {}): SongEntry => {
  const at = new Date(2026, 11, 25 - (daysAgo ?? 0), 8).toISOString();
  return {
    id,
    fingerprint: id,
    title: `Song ${id}`,
    composer: null,
    keySignature: null,
    totalDuration: 60,
    sourceType: "midi",
    addedAt: at,
    openedAt: at,
    playedAt: daysAgo === null ? null : at,
    favorite: false,
    practice: DEFAULT_PRACTICE,
    ...over,
  };
};
const context = (over: Partial<RoutineContext> = {}): RoutineContext => ({
  level: 2,
  hands: "both",
  library: [song("old", 12), song("main", 1), song("new", null)],
  log: { "2026-12-24": { main: 600, old: 5 } },
  today,
  ...over,
});

describe("the daily routine", () => {
  it("has a warm-up, a study, a piece to read, ear training and your song", () => {
    const { steps, active } = planRoutine(context(), 20);
    expect(steps.map((s) => s.slot)).toEqual(["warmup", "study", "sight", "ear", "song"]);
    expect(steps[0]!.title).toBe("A major scale");
    expect(steps[1]).toMatchObject({
      title: "Allegretto in A minor, Op. 82",
      detail: "Study · A minor · 2/4 · 16 bars",
    });
    expect(steps[2]!.id).toBe("exercise:sight:2:1:both");
    expect(steps.slice(3).map((s) => s.id)).toEqual(["exercise:ear:intervals", "main"]);
    expect(steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(20);
    expect(active).toBeNull();
  });

  it("ends a long session with a song not played for a while", () => {
    const { steps } = planRoutine(context(), 30);
    expect(steps).toHaveLength(6);
    expect(steps[5]).toMatchObject({ id: "old", detail: "Keep it fresh · played last week" });
  });

  it("lasts as long as asked, and leaves steps out of a shorter one", () => {
    for (const length of [10, 20, 30] as const) {
      const { steps } = planRoutine(context(), length);
      expect(steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(length);
      expect(steps.some((s) => s.slot === "review")).toBe(length === 30);
      expect(steps.some((s) => s.slot === "study")).toBe(length > 10);
      expect(steps.some((s) => s.slot === "ear")).toBe(length > 10);
    }
  });

  it("goes through the grade's exercises and unread pieces, day after day", () => {
    const log: RoutineContext["log"] = {};
    const warmups: string[] = [];
    for (let d = 1; d <= 12; d++) {
      const { steps } = planRoutine(context({ log, today: new Date(2026, 11, d, 9) }), 10);
      expect(steps[1]!.id).toBe(`exercise:sight:2:${d}:both`);
      warmups.push(steps[0]!.id);
      log[`2026-12-${String(d).padStart(2, "0")}`] = { [steps[0]!.id]: 120, [steps[1]!.id]: 60 };
    }
    expect(new Set(warmups).size).toBe(12);
    // Not all of a kind in a row
    expect(new Set(warmups.slice(0, 4).map((id) => id.split(":")[1])).size).toBe(4);
  });

  it("fills in with exercises when there are no songs, never the same twice", () => {
    for (const library of [[], [song("only", 3)]]) {
      const { steps } = planRoutine(context({ library, log: {} }), 20);
      expect(steps).toHaveLength(5);
      expect(new Set(steps.map((s) => s.id)).size).toBe(5);
    }
  });

  it("goes round the four kinds of ear training, in your grade", () => {
    const log: RoutineContext["log"] = {};
    const kinds: string[] = [];
    for (let d = 1; d <= 5; d++) {
      const { steps } = planRoutine(context({ log, today: new Date(2026, 11, d, 9) }), 20);
      const ear = steps.find((s) => s.slot === "ear")!;
      expect(ear.spec).toMatchObject({ kind: "ear", level: 2 });
      expect(activeEar({ ...planRoutine(context(), 20), steps, active: 3 })).toBe(ear.spec);
      kinds.push(ear.title);
      log[`2026-12-0${d}`] = { [ear.id]: 60 };
    }
    expect(kinds).toEqual([
      "Intervals by ear",
      "Chords by ear",
      "Melodies by ear",
      "Rhythms by ear",
      "Intervals by ear",
    ]);
    expect(activeEar({ ...planRoutine(context(), 20), active: 0 })).toBeNull();
  });

  it("brings a study back for five days, then the next", () => {
    const log: RoutineContext["log"] = {};
    const studies: string[] = [];
    for (let d = 1; d <= 11; d++) {
      const { steps } = planRoutine(context({ log, today: new Date(2026, 11, d, 9) }), 20);
      const study = steps[1]!;
      if (d === 2) expect(study.detail).toBe("Study · played yesterday");
      studies.push(study.id);
      log[`2026-12-${String(d).padStart(2, "0")}`] = { [study.id]: 240 };
    }
    expect(new Set(studies.slice(0, 5)).size).toBe(1);
    expect(new Set(studies.slice(5, 10)).size).toBe(1);
    expect(new Set(studies).size).toBe(3);
  });

  it("doesn't take opening a study for learning it", () => {
    const first = planRoutine(context(), 20).steps[1]!.id;
    const other = studyId(STUDIES.filter((s) => s.level === 2)[5]!);
    const log = { "2026-12-24": { [other]: 5 } };
    expect(planRoutine(context({ log }), 20).steps[1]!.id).toBe(first);
    log["2026-12-24"][other] = 60;
    expect(planRoutine(context({ log }), 20).steps[1]!.id).toBe(other);
  });

  it("goes back to the study finished longest ago when none are left", () => {
    const log: RoutineContext["log"] = {};
    const ids = STUDIES.filter((s) => s.level === 1).map(studyId);
    // The third was finished in October, the others in November
    ids.forEach((id, i) => {
      for (let d = 1; d <= 5; d++) (log[`2026-${i === 2 ? 10 : 11}-0${d}`] ??= {})[id] = 60;
    });
    expect(planRoutine(context({ level: 0, log }), 20).steps[1]!.id).toBe(ids[2]);
  });

  it("has studies for every grade, harder as they go", () => {
    const levels = EXERCISE_LEVELS.map((_, level) => {
      const { spec } = planRoutine(context({ level }), 20).steps[1]!;
      return spec?.kind === "study" ? spec.level : 0;
    });
    expect(levels).toEqual([1, 2, 2, 3, 3, 4]);
  });

  it("swaps a step for something else, and comes round again", () => {
    const ctx = context();
    let r = planRoutine(ctx, 30);
    const first = r.steps[4]!.id;
    r = swapStep(r, 4, ctx);
    expect(r.steps[4]!.id).toBe("new"); // "old" is the review
    expect(swapStep(r, 4, ctx).steps[4]!.id).toBe(first);
    expect(swapStep(r, 0, ctx).steps[0]!.id).not.toBe(r.steps[0]!.id);
  });

  it("keeps what's been practised, and your swaps, when it's planned again", () => {
    const ctx = context();
    let r = swapStep(planRoutine(ctx, 30), 4, ctx);
    r = leaveStep(countPractice({ ...r, active: 0 }, r.steps[0]!.id, 30));
    const again = planRoutine({ ...ctx, level: 4 }, 30, r);
    expect(again.steps[0]).toMatchObject({ id: r.steps[0]!.id, seconds: 30, done: true });
    expect(again.steps[2]!.id).toBe("exercise:sight:4:1:both");
    expect(again.steps[4]!.id).toBe("new");
    // A song deleted meanwhile is replaced
    const without = planRoutine({ ...ctx, library: [song("main", 1)] }, 20, r);
    expect(without.steps[4]!.id).toBe("main");
    // Tomorrow starts afresh
    const tomorrow = planRoutine({ ...ctx, today: new Date(2026, 11, 26, 9) }, 20, r);
    expect(tomorrow.steps.every((s) => s.seconds === 0 && !s.done)).toBe(true);
  });

  it("keeps a review already practised in a session made shorter", () => {
    const ctx = context();
    const r = planRoutine(ctx, 30);
    const practised = leaveStep(countPractice({ ...r, active: 5 }, r.steps[5]!.id, 60));
    const short = planRoutine(ctx, 10, practised);
    expect(short.steps.map((s) => s.slot)).toEqual(["warmup", "sight", "song", "review"]);
  });

  it("counts time only for the step being practised", () => {
    const r = planRoutine(context(), 20);
    expect(countPractice(r, r.steps[0]!.id, 1)).toBe(r);
    const going = { ...r, active: 1 };
    expect(countPractice(going, "main", 1)).toBe(going);
    const counted = countPractice(going, r.steps[1]!.id, 65);
    expect(timeLeft(counted.steps[1]!)).toBe("2:55");
    expect(timeLeft(countPractice(counted, r.steps[1]!.id, 999).steps[1]!)).toBe("0:00");
  });

  it("moves on, leaving for later what wasn't played", () => {
    let r = { ...planRoutine(context(), 20), active: 0 as number | null };
    r = leaveStep(r);
    expect(r.steps[0]!.done).toBe(false);
    expect(stepAfter(r, 0)).toBe(1);
    expect(stepAfter(r, 4)).toBeNull();
    for (let i = 0; i < 5; i++)
      r = leaveStep(countPractice({ ...r, active: i }, r.steps[i]!.id, 40));
    expect(allDone(r)).toBe(true);
  });
});
