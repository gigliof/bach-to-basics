import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import {
  atTickToSeconds,
  barsInLoop,
  collectBarBoxes,
  findBarAt,
  docNoteFor,
  loopForBars,
  matchSheetNotes,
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

describe("matching noteheads to their playback notes", () => {
  const BAR = 4 * 960; // a 4/4 bar in alphaTab ticks
  const ids = (sheet: { midi: number; start: number; bar?: number }[], notes: NoteEvent[]) => {
    const map = matchSheetNotes(sheet, notes, PPQ);
    return sheet.map((r) => map.get(`${r.midi}@${r.start}`)?.id ?? null);
  };

  it("pairs the same pitch at the same moment (alphaTab ticks are 960 per quarter)", () => {
    const notes = [note("a", 60, 0), note("b", 64, 0), note("c", 60, 480), note("d", 60, 1920)];
    const sheet = [
      { midi: 60, start: 0, bar: 0 },
      { midi: 64, start: 0, bar: 0 },
      { midi: 60, start: 960, bar: 0 },
      { midi: 60, start: BAR, bar: 1 },
    ];
    expect(ids(sheet, notes)).toEqual(["a", "b", "c", "d"]);
  });

  it("tolerates small timing differences, and leaves a pitch that never plays unmatched", () => {
    const notes = [note("a", 60, 0), note("c", 60, 480)];
    const sheet = [
      { midi: 60, start: 0, bar: 0 },
      { midi: 60, start: 960 + 60, bar: 0 },
      { midi: 62, start: 1920, bar: 0 },
    ];
    expect(ids(sheet, notes)).toEqual(["a", "c", null]);
  });

  it("finds bars whose playback moved, e.g. empty bars the MIDI skipped", () => {
    // A scanned score: bars 1-2 are empty on the sheet, but the MIDI starts
    // with bar 3's notes; bar 4 is short in the MIDI too
    const notes = [
      note("g", 67, 0),
      note("e", 64, 480),
      note("c", 60, 960),
      note("d", 62, 1200),
      note("f", 65, 1440),
    ];
    const sheet = [
      { midi: 67, start: 2 * BAR, bar: 2 },
      { midi: 64, start: 2 * BAR + 960, bar: 2 },
      { midi: 60, start: 2 * BAR + 1920, bar: 2 },
      { midi: 62, start: 3 * BAR, bar: 3 },
      { midi: 65, start: 3 * BAR + 480, bar: 3 },
    ];
    expect(ids(sheet, notes)).toEqual(["g", "e", "c", "d", "f"]);
  });

  it("pairs a repeated passage with its first time, and the bar after it with what follows", () => {
    // Playback plays bar 1 twice (a repeat sign), then bar 2
    const notes = [note("a1", 60, 0), note("a2", 60, 1920), note("b", 67, 3840)];
    const sheet = [
      { midi: 60, start: 0, bar: 0 },
      { midi: 67, start: BAR, bar: 1 },
    ];
    expect(ids(sheet, notes)).toEqual(["a1", "b"]);
  });

  it("works it out once, and again when the notes change (a finger edit)", () => {
    const sheet = [{ midi: 60, start: 0, bar: 0 }];
    const before = [note("a", 60, 0)];
    expect(docNoteFor(sheet[0]!, sheet, before, PPQ)?.finger).toBeNull();
    const after = [{ ...before[0]!, finger: 3 as const }];
    expect(docNoteFor(sheet[0]!, sheet, after, PPQ)?.finger).toBe(3);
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
    expect(loopForBars(bars[1]!, bars[2]!, tempo120, PPQ)).toEqual({ start: 2, end: 6 });
    expect(loopForBars(bars[2]!, bars[1]!, tempo120, PPQ)).toEqual({ start: 2, end: 6 });
    expect(loopForBars(bars[3]!, bars[3]!, tempo120, PPQ)).toEqual({ start: 6, end: 8 });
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

  it("loops a bar when it's played, after a repeat", () => {
    // Bars 1 and 2 are repeated, then bar 3
    const play = (i: number) => ({ start: i * 3840, end: (i + 1) * 3840 });
    const written = [[0, 2], [1, 3], [4]].map((plays, index) => ({
      index,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      ...play(index),
      plays: plays.map(play),
    }));
    expect(loopForBars(written[2]!, written[2]!, tempo120, PPQ)).toEqual({ start: 8, end: 10 });
    expect(loopForBars(written[0]!, written[1]!, tempo120, PPQ)).toEqual({ start: 0, end: 4 });
    const shown = (start: number, end: number) =>
      barsInLoop(written, { start, end }, tempo120, PPQ).map((b) => b.index);
    expect(shown(8, 10)).toEqual([2]);
    expect(shown(4, 8)).toEqual([0, 1]);
  });
});
