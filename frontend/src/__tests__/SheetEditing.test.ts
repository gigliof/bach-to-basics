import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import {
  atTickToSeconds,
  barsInLoop,
  collectBarBoxes,
  findBarAt,
  findDocNote,
  loopForBars,
  type SheetBarBox,
} from "../utils/sheetEditing";

const PPQ = 480;
const tempo120 = [{ tick: 0, bpm: 120 }]; // a quarter note = 0.5 s

const note = (id: string, midi: number, startTick: number): NoteEvent => ({
  id,
  midi,
  pitch: "",
  startTick,
  durationTick: PPQ,
  startSeconds: 0,
  endSeconds: 0,
  hand: "right",
  finger: null,
  velocity: 80,
  channel: 0,
});

describe("matching a notehead to its playback note", () => {
  const notes = [note("a", 60, 0), note("b", 64, 0), note("c", 60, 480), note("d", 60, 1920)];

  it("finds the same pitch at the same moment (alphaTab ticks are 960 per quarter)", () => {
    expect(findDocNote(notes, 60, 960, PPQ)?.id).toBe("c"); // 2nd quarter
    expect(findDocNote(notes, 64, 0, PPQ)?.id).toBe("b"); // other note of the chord
  });

  it("tolerates small timing differences, but not a different beat", () => {
    expect(findDocNote(notes, 60, 960 + 60, PPQ)?.id).toBe("c");
    expect(findDocNote(notes, 60, 480, PPQ)).toBeNull(); // an eighth away
    expect(findDocNote(notes, 62, 0, PPQ)).toBeNull(); // no such pitch
  });
});

describe("bars and loop times", () => {
  it("converts alphaTab ticks to seconds through the tempo map", () => {
    expect(atTickToSeconds(960, tempo120, PPQ)).toBeCloseTo(0.5);
    // 120 bpm for the first bar (4 quarters = 2 s), then 60 bpm
    const change = [
      { tick: 0, bpm: 120 },
      { tick: 4 * PPQ, bpm: 60 },
    ];
    expect(atTickToSeconds(4 * 960, change, PPQ)).toBeCloseTo(2);
    expect(atTickToSeconds(5 * 960, change, PPQ)).toBeCloseTo(3);
  });

  const bar = (index: number, x: number, y = 0): SheetBarBox => ({
    index,
    x,
    y,
    w: 100,
    h: 80,
    start: index * 3840,
    end: (index + 1) * 3840,
  });
  const bars = [bar(0, 0), bar(1, 100), bar(2, 200), bar(3, 0, 120)];

  it("finds the bar under a point, on any line", () => {
    expect(findBarAt(bars, 150, 40)?.index).toBe(1);
    expect(findBarAt(bars, 50, 150)?.index).toBe(3);
    expect(findBarAt(bars, 50, 100)).toBeNull(); // between lines
  });

  it("loops from the first to the end of the last bar, tapped in either order", () => {
    expect(loopForBars(bars[1], bars[2], tempo120, PPQ)).toEqual({ start: 2, end: 6 });
    expect(loopForBars(bars[2], bars[1], tempo120, PPQ)).toEqual({ start: 2, end: 6 });
    expect(loopForBars(bars[3], bars[3], tempo120, PPQ)).toEqual({ start: 6, end: 8 });
  });

  it("knows which bars a loop covers", () => {
    expect(barsInLoop(bars, { start: 2, end: 6 }, tempo120, PPQ).map((b) => b.index)).toEqual([
      1, 2,
    ]);
    expect(barsInLoop(bars, { start: 2.5, end: 6 }, tempo120, PPQ).map((b) => b.index)).toEqual([
      2,
    ]);
  });

  it("reads bars from alphaTab's layout, including a short pickup bar", () => {
    const mb = (index: number, start: number, duration: number, x: number) => ({
      index,
      lineAlignedBounds: { x, y: 10, w: 90, h: 70 },
      bars: [{ bar: { masterBar: { start, calculateDuration: () => duration } } }],
    });
    const lookup = { staffSystems: [{ bars: [mb(0, 0, 960, 0), mb(1, 960, 3840, 90)] }] };
    expect(collectBarBoxes(lookup)).toEqual([
      { index: 0, x: 0, y: 10, w: 90, h: 70, start: 0, end: 960 },
      { index: 1, x: 90, y: 10, w: 90, h: 70, start: 960, end: 4800 },
    ]);
    expect(collectBarBoxes(null)).toEqual([]);
  });
});
