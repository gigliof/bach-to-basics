import { describe, it, expect, beforeEach } from "vitest";
import type { InkStroke, MusicDocument } from "@bach-to-basics/shared";
import {
  anchorBar,
  hitsStroke,
  indexBars,
  placeStroke,
  strokePath,
  toStroke,
  type InkPoint,
} from "../utils/sheetInk";
import type { SheetBarBox } from "../utils/sheetEditing";
import { useAppStore } from "../store/useAppStore";

const bar = (index: number, x: number, y: number, w = 100, h = 80): SheetBarBox => ({
  index,
  x,
  y,
  w,
  h,
  start: index * 3840,
  end: (index + 1) * 3840,
});

describe("sheet ink geometry", () => {
  const bars = [bar(0, 0, 0), bar(1, 100, 0), bar(2, 0, 100)];

  it("anchors to the bar under the first point, else the nearest", () => {
    expect(anchorBar(bars, 150, 40)?.index).toBe(1);
    expect(anchorBar(bars, 20, 300)?.index).toBe(2);
    expect(anchorBar([], 0, 0)).toBeNull();
  });

  it("a stroke follows its bar when the score is laid out again", () => {
    const pts: InkPoint[] = [
      [110, 20, 0.5],
      [150, 60, 0.7],
    ];
    const stroke = toStroke(pts, bars[1], { id: "s", tool: "pen", color: "red", sizePx: 4 });
    expect(stroke.bar).toBe(1);
    // Same layout: same pixels
    const same = placeStroke(stroke, indexBars(bars))!;
    expect(same.points[1][0]).toBeCloseTo(150);
    expect(same.points[1][1]).toBeCloseTo(60);
    expect(same.sizePx).toBeCloseTo(4);
    // Bar moved and scaled to half: the stroke goes with it
    const moved = placeStroke(stroke, indexBars([bar(1, 500, 200, 50, 40)]))!;
    expect(moved.points[0][0]).toBeCloseTo(505);
    expect(moved.points[1][1]).toBeCloseTo(230);
    expect(moved.sizePx).toBeCloseTo(2);
    // Bar not on screen
    expect(placeStroke(stroke, indexBars([bar(0, 0, 0)]))).toBeNull();
  });

  it("the eraser touches a stroke near its line, not away from it", () => {
    const placed = placeStroke(
      toStroke(
        [
          [0, 0, 0.5],
          [100, 0, 0.5],
        ],
        bars[0],
        { id: "s", tool: "pen", color: "ink", sizePx: 4 }
      ),
      indexBars(bars)
    )!;
    expect(hitsStroke(placed, 50, 8, 10)).toBe(true);
    expect(hitsStroke(placed, 50, 30, 10)).toBe(false);
  });

  it("draws an outline path, even for a single dot", () => {
    expect(strokePath([[10, 10, 0.5]], 4, "pen", { pressure: false, last: true })).toMatch(
      /^M.*Z$/
    );
    expect(strokePath([], 4, "pen", { pressure: false, last: true })).toBe("");
  });
});

describe("annotation undo / redo", () => {
  const doc = (id: string) =>
    ({
      id,
      title: "t",
      sourceType: "musicxml",
      musicXml: null,
      midiBuffer: null,
      notes: [],
      tempoMap: [],
      timeSignatures: [],
      totalDuration: 1,
      ppq: 480,
      keySignature: null,
      youtubeId: null,
      youtubeSyncOffset: 0,
      fingeringVersion: "none",
    }) as MusicDocument;
  const stroke = (id: string): InkStroke => ({
    id,
    tool: "pen",
    color: "ink",
    bar: 0,
    size: 0.05,
    points: [0, 0, 0.5],
  });

  beforeEach(() => {
    useAppStore.setState({
      document: doc("a"),
      inkHistory: { docId: null, past: [], future: [] },
    });
  });

  const ids = () => (useAppStore.getState().document?.annotations ?? []).map((s) => s.id);

  it("undoes and redoes each change", () => {
    const { setAnnotations } = useAppStore.getState();
    setAnnotations([stroke("1")]);
    setAnnotations([stroke("1"), stroke("2")]);
    useAppStore.getState().undoInk();
    expect(ids()).toEqual(["1"]);
    useAppStore.getState().undoInk();
    expect(ids()).toEqual([]);
    useAppStore.getState().redoInk();
    expect(ids()).toEqual(["1"]);
  });

  it("a new change drops the redo steps", () => {
    const { setAnnotations } = useAppStore.getState();
    setAnnotations([stroke("1")]);
    useAppStore.getState().undoInk();
    useAppStore.getState().setAnnotations([stroke("3")]);
    useAppStore.getState().redoInk();
    expect(ids()).toEqual(["3"]);
  });

  it("history belongs to one song", () => {
    useAppStore.getState().setAnnotations([stroke("1")]);
    useAppStore.setState({ document: doc("b") });
    useAppStore.getState().undoInk();
    expect(useAppStore.getState().document?.id).toBe("b");
    expect(ids()).toEqual([]);
  });
});
