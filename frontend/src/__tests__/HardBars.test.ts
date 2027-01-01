import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import type { TestResult } from "../engine/TestScorer";
import {
  afterPass,
  freshPasses,
  hardBars,
  passesStatus,
  playedBars,
  practiseSteps,
  weakestBars,
} from "../utils/hardBars";
import { playScore } from "../utils/scoreDocument";

describe("weakestBars", () => {
  const of = (...w: number[]) => weakestBars(new Map(w.map((n, i) => [i, n] as [number, number])));

  it("finds the stretch with the most mistakes, without clean bars at its ends", () => {
    expect(of(0, 1, 0, 3, 2, 0, 0, 0, 1)).toEqual({ from: 1, to: 4 });
    expect(of(0, 0, 3, 0, 0, 0, 1)).toEqual({ from: 2, to: 2 });
  });

  it("is at most four bars, and nothing when there are no mistakes", () => {
    expect(of(1, 1, 1, 1, 1, 1)).toEqual({ from: 0, to: 3 });
    expect(of(0, 0)).toBeNull();
  });
});

// Eight 4/4 bars at 120 (2 s each), a note in each hand on every beat
const notes = Array.from({ length: 32 }, (_, beat) =>
  (["right", "left"] as const).map(
    (hand) =>
      ({
        id: `${hand[0]}${beat}`,
        midi: hand === "right" ? 72 : 48,
        startTick: beat * 480,
        durationTick: 480,
        startSeconds: beat / 2,
        endSeconds: beat / 2 + 0.5,
        hand,
      }) as NoteEvent
  )
).flat();
const doc = {
  notes,
  ppq: 480,
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 16,
  musicXml: null,
};
const result = (r: Partial<TestResult>, hands = ["left", "right"]): TestResult => ({
  correct: 0,
  missed: r.missedNotes?.length ?? 0,
  wrong: r.wrongKeys?.length ?? 0,
  score: 0,
  missedNotes: [],
  wrongKeys: [],
  offTime: [],
  byHand: {
    left: { correct: 0, total: hands.includes("left") ? 32 : 0 },
    right: { correct: 0, total: hands.includes("right") ? 32 : 0 },
  },
  ...r,
});

describe("hardBars", () => {
  it("finds the stretches in order, when they're played, and the bars around", () => {
    const [first, second, ...rest] = hardBars(
      result({ missedNotes: ["r8", "r9", "r12", "r28"] }),
      doc
    );
    expect(first).toMatchObject({ from: 2, to: 3, start: 4, end: 8, alone: ["right"] });
    expect(first!.around).toEqual({ from: 1, to: 4, start: 2, end: 10 });
    // 16 notes, 3 missed
    expect(first!.score).toBe(81);
    // The last bar has none after it
    expect(second).toMatchObject({ from: 7, to: 7 });
    expect(second!.around).toEqual({ from: 6, to: 7, start: 12, end: 16 });
    expect(rest).toEqual([]);
  });

  it("practises both hands alone when both made mistakes, and none in a test of one", () => {
    const both = { missedNotes: ["r8", "l9"] };
    expect(hardBars(result(both), doc)[0]!.alone).toEqual(["right", "left"]);
    expect(hardBars(result({ missedNotes: ["r8"] }, ["right"]), doc)[0]!.alone).toEqual([]);
  });

  it("gives a wrong key to the hand it was near", () => {
    const [s] = hardBars(result({ wrongKeys: [{ midi: 50, seconds: 5 }] }), doc);
    expect(s).toMatchObject({ from: 2, to: 2, alone: ["left"], score: 89 });
  });

  it("has nothing after a test with no mistakes", () => {
    expect(hardBars(result({}), doc)).toEqual([]);
  });

  it("numbers the bars as the score does, repeats included", () => {
    const measure = (n: number, step: string, repeat = "") =>
      `<measure number="${n}">${
        n === 1
          ? "<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>"
          : ""
      }<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>${repeat}</measure>`;
    const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">${measure(1, "C")}${measure(2, "D", '<barline location="right"><repeat direction="backward"/></barline>')}${measure(3, "E")}</part></score-partwise>`;
    const played = { ...doc, ...playScore("x", "X", xml), musicXml: xml };
    expect(playedBars(played).map((b) => b.bar)).toEqual([0, 1, 0, 1, 2]);
    // Missed the second time round: practised where it first comes
    const id = played.notes[3]!.id;
    const [s] = hardBars(result({ missedNotes: [id] }, ["right"]), played);
    expect(s).toMatchObject({ from: 1, to: 1, start: 2.4, end: 4.8 });
    // (after it comes the repeat, not bar 3)
    expect(s!.around).toMatchObject({ from: 0, to: 1 });
  });
});

describe("the steps", () => {
  const stretch = (missedNotes: string[]) => hardBars(result({ missedNotes }), doc)[0];
  const titles = (missed: string[]) =>
    practiseSteps(stretch(missed)!, ["left", "right"]).map((s) => s.title);

  it("go from the notes to the whole of it at full speed", () => {
    expect(titles(["r8", "r12"])).toEqual([
      "Bars 3-4: find the notes, right hand",
      "Bars 3-4: right hand",
      "Bars 3-4: both hands",
      "Bars 3-4: both hands, faster",
      "Bars 2-5: both hands, full speed",
    ]);
    const steps = practiseSteps(stretch(["r8", "r12"])!, ["left", "right"]);
    expect(steps.map((s) => [s.wait, s.speed])).toEqual([
      [true, 0.7],
      [false, 0.7],
      [false, 0.7],
      [false, 0.85],
      [false, 1],
    ]);
    expect(steps[4]).toMatchObject({ start: 2, end: 10 });
  });

  it("find the notes of each hand when both need it", () => {
    expect(titles(["r8", "l8"])).toEqual([
      "Bar 3: find the notes, right hand",
      "Bar 3: find the notes, left hand",
      "Bar 3: both hands",
      "Bar 3: both hands, faster",
      "Bars 2-4: both hands, full speed",
    ]);
  });

  it("keep to the hand of a one-hand test", () => {
    const [s] = hardBars(result({ missedNotes: ["r8"] }, ["right"]), doc);
    const steps = practiseSteps(s!, ["right"]);
    expect(steps).toHaveLength(4);
    expect(steps.every((p) => p.hands.join() === "right")).toBe(true);
  });
});

describe("the passes", () => {
  const [step] = practiseSteps(hardBars(result({ missedNotes: ["r8"] }), doc)[0]!, ["right"]);

  it("count the clean ones, and slow down after three in a row that aren't", () => {
    let p = freshPasses(step!);
    expect(passesStatus(p, false)).toBe("0 of 2 clean");
    p = afterPass(p, 92, false);
    expect(passesStatus(p, false)).toBe("92%, 1 of 2 clean");
    p = afterPass(afterPass(p, 78, false), 60, false);
    expect(p).toMatchObject({ clean: 1, speed: 0.7 });
    expect(passesStatus(p, false)).toBe("60%, once more");
    p = afterPass(p, 60, false);
    expect(p).toMatchObject({ misses: 0, speed: 0.6 });
    expect(passesStatus(p, false)).toBe("60%, a little slower");
  });

  it("never go below half speed, nor slow down with no clock", () => {
    let p = freshPasses(step!);
    for (let i = 0; i < 20; i++) p = afterPass(p, 10, false);
    expect(p.speed).toBe(0.5);
    let w = freshPasses(step!);
    for (let i = 0; i < 5; i++) w = afterPass(w, 10, true);
    expect(w.speed).toBe(0.7);
    expect(passesStatus(freshPasses(step!), true)).toBe("No clock: it waits for you");
  });
});
