import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import { barCovers } from "../utils/barCovers";
import type { PlayedBar } from "../utils/hardBars";
import {
  afterMemoryPass,
  barsList,
  chapterAt,
  chapterLabel,
  chaptersOf,
  forgottenBars,
  freshMemory,
  memoryStatus,
  memorySteps,
} from "../utils/memory";
import type { SheetBarBox } from "../utils/sheetEditing";
import type { SheetNoteBox } from "../utils/sheetNoteLabels";
import type { StaffBox } from "../utils/sheetStaves";

/** Bars of two seconds */
const played = (n: number): PlayedBar[] =>
  Array.from({ length: n }, (_, bar) => ({ bar, start: bar * 2, end: bar * 2 + 2 }));

describe("the chapters", () => {
  const labels = (...a: Parameters<typeof chaptersOf>) => chaptersOf(...a).map(chapterLabel);

  it("go through the piece, a short end with the one before, and then all of it", () => {
    expect(labels(played(18), 8)).toEqual(["bars 1-8", "bars 9-18", "the whole piece"]);
    expect(labels(played(20), 8)).toEqual([
      "bars 1-8",
      "bars 9-16",
      "bars 17-20",
      "the whole piece",
    ]);
    expect(chaptersOf(played(18), 8)[1]).toMatchObject({ start: 16, end: 36 });
  });

  it("are one when the piece is short, wanted whole, or looped", () => {
    expect(labels(played(8), 8)).toEqual(["bars 1-8"]);
    expect(labels(played(9), 8)).toEqual(["bars 1-9"]);
    expect(labels(played(30), "all")).toEqual(["bars 1-30"]);
    expect(chaptersOf(played(30), 4, { start: 4, end: 10 })).toEqual([
      { from: 2, to: 4, start: 4, end: 10 },
    ]);
  });

  it("start where the piece stands", () => {
    // Played twice through
    const bars = [
      ...played(24),
      ...played(24).map((b) => ({ ...b, start: b.start + 48, end: b.end + 48 })),
    ];
    const c = chaptersOf(bars, 8);
    expect(chapterAt(c, bars, 0)).toBe(0);
    expect(chapterAt(c, bars, 17)).toBe(1);
    expect(chapterAt(c, bars, 48 + 33)).toBe(2);
    expect(chapterAt(c, bars, 999)).toBe(0);
  });
});

describe("the steps", () => {
  const hidden = (from: number, to: number, whole = false) =>
    memorySteps({ from, to, start: 0, end: 1, whole }, ["left", "right"]).map((s) => s.hidden);

  it("cover more each time", () => {
    expect(hidden(8, 15)).toEqual([
      [9, 12, 15],
      [9, 11, 13, 15],
      [8, 9, 10, 11, 12, 13, 14, 15],
    ]);
    expect(hidden(0, 3)).toEqual([
      [1, 3],
      [0, 1, 2, 3],
    ]);
    expect(hidden(4, 4)).toEqual([[4]]);
    expect(hidden(0, 3, true)).toEqual([[0, 1, 2, 3]]);
  });
});

describe("remembering", () => {
  const passes = { clean: 0, misses: 0, speed: 1, last: null };
  const hidden = [0, 1, 2, 3];

  it("counts a pass only when all of it was from memory", () => {
    const first = afterMemoryPass(passes, freshMemory(), hidden, 82, [1]);
    expect(first.memory).toMatchObject({ back: [1], forgotten: [1] });
    expect(memoryStatus(first.passes, first.memory)).toBe("82%, bar 2 is back");
    const read = afterMemoryPass(first.passes, first.memory, hidden, 100, []);
    expect(read.passes.clean).toBe(0);
    expect(memoryStatus(read.passes, read.memory)).toBe("100%, all covered again");
    const clean = afterMemoryPass(read.passes, read.memory, hidden, 95, []);
    expect(memoryStatus(clean.passes, clean.memory)).toBe("95%, 1 of 2 clean");
  });

  it("leaves bars that weren't covered alone", () => {
    const { memory } = afterMemoryPass(passes, freshMemory(), [1, 3], 70, [0, 2]);
    expect(memory).toMatchObject({ back: [], forgotten: [] });
    expect(barsList([0, 4])).toBe("bars 1 and 5");
    expect(barsList([0, 4, 5])).toBe("3 bars");
  });

  it("calls a bar forgotten when much of it went wrong, not for one slip", () => {
    const notes = Array.from({ length: 24 }, (_, i) => ({
      id: `n${i}`,
      startSeconds: i / 4,
      hand: i % 2 ? "left" : "right",
    })) as NoteEvent[];
    const lost = (missedNotes: string[], wrong: number[] = [], hands = ["left", "right"]) =>
      forgottenBars(
        { missedNotes, wrongKeys: wrong.map((seconds) => ({ midi: 60, seconds })) },
        notes,
        played(3),
        hands as ("left" | "right")[],
        { start: 0, end: 4 }
      );
    expect(lost(["n1"])).toEqual([]);
    expect(lost(["n8", "n9", "n10"])).toEqual([1]);
    expect(lost([], [0.5, 0.6, 0.7])).toEqual([0]);
    // One hand: its four notes in a bar are all there are
    expect(lost(["n0", "n2"], [], ["right"])).toEqual([0]);
    // After the bars being learnt
    expect(lost(["n16", "n17", "n18", "n19"])).toEqual([]);
  });
});

describe("the covers", () => {
  // Two lines of two bars, 40 px apart
  const bars: SheetBarBox[] = [0, 1, 2, 3].map((index) => ({
    index,
    x: (index % 2) * 200,
    y: index < 2 ? 100 : 240,
    w: 200,
    h: 100,
    start: 0,
    end: 0,
  }));
  const staves = bars.map((b) => ({ bar: b.index, beats: [{ x: b.x + 70 }] })) as StaffBox[];
  const note = (bar: number, y: number) =>
    ({ bar, x: bar === 0 ? 65 : 300, y, w: 10, h: 8 }) as SheetNoteBox;

  it("hide the bar but not the clef, nor the staves around", () => {
    const [first, second] = barCovers([0, 1], bars, [], staves);
    expect(first).toEqual({ bar: 0, x: 60, y: 74, w: 137, h: 138.5 });
    expect(second).toMatchObject({ x: 203, w: 194 });
    // A small note before the first beat
    expect(barCovers([0], bars, [{ ...note(0, 120), x: 50 }], staves)[0]!.x).toBe(46);
    // Very low notes: down to the next line, whose covers then start under these
    const [low, under] = barCovers([0, 2], bars, [note(1, 230)], staves);
    expect(low!.y + low!.h).toBeLessThan(240);
    expect(under!.y).toBeGreaterThan(low!.y + low!.h);
  });
});
