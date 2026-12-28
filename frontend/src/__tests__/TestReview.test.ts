import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import { TestScorer, type TestResult } from "../engine/TestScorer";
import type { SheetBarBox } from "../utils/sheetEditing";
import type { SheetNoteBox } from "../utils/sheetNoteLabels";
import type { StaffBox } from "../utils/sheetStaves";
import { reviewOnSheet, weakestBars } from "../utils/testReview";

describe("the notes of a test", () => {
  const run = (hit: number | null, scored = true) => {
    const s = new TestScorer(300);
    s.noteStarted({ id: "n", midi: 60, hand: "right" }, 1000, scored);
    if (hit !== null) s.input(60, hit, 1);
    return s.finish();
  };

  it("keeps the ones missed", () => {
    expect(run(null).missedNotes).toEqual(["n"]);
    expect(run(null, false).missedNotes).toEqual([]);
  });

  it("keeps the ones off time, which still count", () => {
    expect(run(1090).offTime).toEqual([]);
    expect(run(1150)).toMatchObject({ correct: 1, offTime: [{ id: "n", ms: 150 }] });
    expect(run(1150, false).offTime).toEqual([]);
  });

  it("keeps the early ones pressed before their note arrives", () => {
    const s = new TestScorer(300);
    s.input(60, 850);
    s.noteStarted({ id: "n", midi: 60, hand: "right" }, 1000, true);
    expect(s.finish().offTime).toEqual([{ id: "n", ms: -150 }]);
  });

  it("keeps the wrong keys and when they came", () => {
    const s = new TestScorer(300);
    s.input(61, 1000, 2.5);
    expect(s.finish().wrongKeys).toEqual([{ midi: 61, seconds: 2.5 }]);
  });
});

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

describe("the mistakes on the sheet", () => {
  // Two 4/4 bars at 120, played twice: 2 s each
  const BAR = 3840;
  const bars: SheetBarBox[] = [0, 1].map((i) => ({
    index: i,
    x: i * 100,
    y: 0,
    w: 100,
    h: 80,
    start: i * BAR,
    end: (i + 1) * BAR,
    plays: [0, 2].map((r) => ({ start: (r + i) * BAR, end: (r + i + 1) * BAR })),
  }));
  const staves: StaffBox[] = bars.map((b) => ({
    part: 0,
    staff: 0,
    bar: b.index,
    x: b.x,
    y: 20,
    w: 100,
    h: 40,
    middle: 34, // B4
    beats: [0, 960, 1920, 2880].map((offset, i) => ({ x: b.x + 10 + i * 20, offset, rest: false })),
  }));
  const box = (midi: number, start: number): SheetNoteBox => ({
    midi,
    start,
    bar: Math.floor(start / BAR),
    x: 0,
    y: 0,
    w: 10,
    h: 8,
    accidentalMode: 0,
    keySignature: 1,
    hand: "right",
    open: false,
    tied: false,
  });
  const boxes = [box(71, 0), box(72, BAR)];
  const notes = [0, 1, 2, 3].map(
    (i) => ({ id: `n${i}`, midi: i % 2 ? 72 : 71, startTick: i * 1920, hand: "right" }) as NoteEvent
  );
  const doc = { notes, tempoMap: [{ tick: 0, bpm: 120 }], ppq: 480 };
  const result = (r: Partial<TestResult>) =>
    ({ missedNotes: [], wrongKeys: [], offTime: [], ...r }) as unknown as TestResult;
  const review = (r: Partial<TestResult>) => reviewOnSheet(result(r), doc, boxes, bars, staves);

  it("marks the written note for each time it's played, and loops its first", () => {
    const again = review({ missedNotes: ["n3"] });
    expect(again.marks).toEqual([{ kind: "missed", box: boxes[1] }]);
    expect(again.weak).toEqual({ from: 1, to: 1, start: 2, end: 4 });
  });

  it("shows a note as missed when it was late the other time", () => {
    const both = review({ missedNotes: ["n0"], offTime: [{ id: "n2", ms: 150 }] });
    expect(both.marks.map((m) => m.kind)).toEqual(["missed"]);
  });

  it("puts a wrong key where it would be written, on the beat it's near", () => {
    // F♯5, the top line, just after the second beat of the repeat's first bar
    const [w] = review({ wrongKeys: [{ midi: 78, seconds: 4.55 }] }).wrong;
    expect(w).toEqual({ name: "F♯", x: 30, y: 20 });
  });

  it("puts a wrong key between two beats when it's far from both", () => {
    expect(review({ wrongKeys: [{ midi: 71, seconds: 0.25 }] }).wrong[0]).toMatchObject({
      x: 20,
      y: 40,
    });
  });

  it("puts a wrong key beside the note that's written there", () => {
    const near = { ...boxes[0], x: 5, y: 36 }; // around x 10, y 40
    const { wrong } = reviewOnSheet(
      result({ wrongKeys: [{ midi: 71, seconds: 0 }] }),
      doc,
      [near],
      bars,
      staves
    );
    expect(wrong[0]).toMatchObject({ x: 23, y: 40 });
  });

  it("ignores notes that aren't in the song any more", () => {
    expect(review({ missedNotes: ["gone"] })).toEqual({ marks: [], wrong: [], weak: null });
  });
});
