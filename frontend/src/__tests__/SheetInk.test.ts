import { describe, it, expect, beforeEach } from "vitest";
import type { InkStroke, MusicDocument } from "@bach-to-basics/shared";
import {
  anchorBar,
  arrowHead,
  hitsShape,
  hitsStamp,
  hitsStroke,
  hitsText,
  moveShape,
  moveText,
  placeShape,
  placeText,
  toShape,
  toText,
  indexBars,
  isStampKind,
  moveStamp,
  placeStamp,
  placeStroke,
  STAMP_GROUPS,
  STAMPS,
  strokePath,
  toStamp,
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
    const stroke = toStroke(pts, bars[1]!, { id: "s", tool: "pen", color: "red", sizePx: 4 });
    expect(stroke.bar).toBe(1);
    // Same layout: same pixels
    const same = placeStroke(stroke, indexBars(bars))!;
    expect(same.points[1]![0]).toBeCloseTo(150);
    expect(same.points[1]![1]).toBeCloseTo(60);
    expect(same.sizePx).toBeCloseTo(4);
    // Bar moved and scaled to half: the stroke goes with it
    const moved = placeStroke(stroke, indexBars([bar(1, 500, 200, 50, 40)]))!;
    expect(moved.points[0]![0]).toBeCloseTo(505);
    expect(moved.points[1]![1]).toBeCloseTo(230);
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
        bars[0]!,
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

describe("sheet stamps", () => {
  const bars = [bar(0, 0, 0), bar(1, 100, 0), bar(2, 0, 100)];

  it("a stamp keeps its place and size in its bar when the score is laid out again", () => {
    const st = toStamp(150, 40, bars[1]!, { id: "a", stamp: "mf", color: "ink", fontPx: 32 });
    expect(st).toMatchObject({ tool: "stamp", bar: 1, x: 0.5, y: 0.5, size: 0.4 });
    const same = placeStamp(st, indexBars(bars))!;
    expect(same.x).toBeCloseTo(150);
    expect(same.y).toBeCloseTo(40);
    expect(same.fontPx).toBeCloseTo(32);
    // The glyph's box is centred on the stamp
    expect((same.left + same.right) / 2).toBeCloseTo(150);
    expect((same.top + same.bottom) / 2).toBeCloseTo(40);
    const half = placeStamp(st, indexBars([bar(1, 500, 200, 50, 40)]))!;
    expect(half.x).toBeCloseTo(525);
    expect(half.y).toBeCloseTo(220);
    expect(half.fontPx).toBeCloseTo(16);
    expect(placeStamp(st, indexBars([bar(0, 0, 0)]))).toBeNull();
  });

  it("hits a stamp on its glyph, and tiny ones get a finger-sized target", () => {
    const idx = indexBars(bars);
    const forte = placeStamp(
      toStamp(50, 40, bars[0]!, { id: "f", stamp: "ff", color: "red", fontPx: 32 }),
      idx
    )!;
    expect(hitsStamp(forte, 50, 40, 0)).toBe(true);
    expect(hitsStamp(forte, 90, 40, 0)).toBe(false);
    const dot = placeStamp(
      toStamp(50, 40, bars[0]!, { id: "d", stamp: "staccato", color: "ink", fontPx: 32 }),
      idx
    )!;
    expect(hitsStamp(dot, 56, 46, 0)).toBe(true);
    expect(hitsStamp(dot, 70, 40, 0)).toBe(false);
  });

  it("dragging a stamp into another bar re-anchors it there", () => {
    const placed = placeStamp(
      toStamp(50, 40, bars[0]!, { id: "m", stamp: "p", color: "blue", fontPx: 32 }),
      indexBars(bars)
    )!;
    const moved = moveStamp(placed, 80, 0, bars);
    expect(moved).toMatchObject({ id: "m", stamp: "p", color: "blue", bar: 1 });
    const again = placeStamp(moved, indexBars(bars))!;
    expect(again.x).toBeCloseTo(130);
    expect(again.fontPx).toBeCloseTo(32);
  });

  it("every stamp in the picker exists, once", () => {
    const listed = STAMP_GROUPS.flatMap((g) => g.stamps);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(Object.keys(STAMPS).sort());
    expect(isStampKind("mf")).toBe(true);
    expect(isStampKind("toString")).toBe(false);
  });
});

describe("sheet shapes and text", () => {
  const bars = [bar(0, 0, 0), bar(1, 100, 0), bar(2, 0, 100)];
  const idx = indexBars(bars);

  it("a shape keeps its two points in its bar when the score is laid out again", () => {
    const s = toShape(10, 20, 90, 60, bars[0]!, {
      id: "s",
      shape: "rect",
      color: "red",
      sizePx: 2.4,
    });
    expect(s).toMatchObject({ tool: "shape", bar: 0, x1: 0.1, y1: 0.25, x2: 0.9, y2: 0.75 });
    const half = placeShape(s, indexBars([bar(0, 200, 100, 50, 40)]))!;
    expect(half.x1).toBeCloseTo(205);
    expect(half.y2).toBeCloseTo(130);
    expect(half.sizePx).toBeCloseTo(1.2);
  });

  it("hits a shape on its outline, not inside or away from it", () => {
    const opts = { id: "e", color: "red" as const, sizePx: 2 };
    const ellipse = placeShape(
      toShape(0, 0, 80, 40, bars[0]!, { ...opts, shape: "ellipse" }),
      idx
    )!;
    expect(hitsShape(ellipse, 40, 0, 0)).toBe(true); // top of the outline
    expect(hitsShape(ellipse, 80, 20, 0)).toBe(true); // right end
    expect(hitsShape(ellipse, 40, 20, 0)).toBe(false); // the middle
    const rect = placeShape(toShape(0, 0, 80, 40, bars[0]!, { ...opts, shape: "rect" }), idx)!;
    expect(hitsShape(rect, 0, 20, 0)).toBe(true);
    expect(hitsShape(rect, 40, 20, 0)).toBe(false);
    const arrow = placeShape(toShape(0, 0, 80, 0, bars[0]!, { ...opts, shape: "arrow" }), idx)!;
    expect(hitsShape(arrow, 40, 1, 0)).toBe(true);
    expect(hitsShape(arrow, 40, 20, 0)).toBe(false);
  });

  it("an arrowhead points back from the tip, on both sides", () => {
    const [ax, ay, bx, by] = arrowHead(0, 0, 100, 0, 2);
    expect(ax).toBeLessThan(100);
    expect(bx).toBeLessThan(100);
    expect(Math.sign(ay)).toBe(-Math.sign(by));
  });

  it("moving a shape into another bar re-anchors it and keeps its size", () => {
    const placed = placeShape(
      toShape(10, 10, 30, 30, bars[0]!, { id: "l", shape: "line", color: "ink", sizePx: 2 }),
      idx
    )!;
    const moved = moveShape(placed, 100, 0, bars);
    expect(moved.bar).toBe(1);
    const again = placeShape(moved, idx)!;
    expect(again.x1).toBeCloseTo(110);
    expect(again.x2).toBeCloseTo(130);
  });

  it("a text follows its bar, can be hit on its words, and moves", () => {
    const t = toText(20, 40, bars[0]!, { id: "t", text: "rit.", color: "blue", fontPx: 16 });
    expect(t).toMatchObject({ tool: "text", text: "rit.", bar: 0, x: 0.2, y: 0.5, size: 0.2 });
    const placed = placeText(t, idx)!;
    expect(hitsText(placed, 25, 40, 0)).toBe(true);
    expect(hitsText(placed, 90, 40, 0)).toBe(false);
    expect(hitsText(placed, 25, 70, 0)).toBe(false);
    const moved = moveText(placed, 0, 100, bars);
    expect(moved).toMatchObject({ bar: 2, text: "rit." });
  });
});
