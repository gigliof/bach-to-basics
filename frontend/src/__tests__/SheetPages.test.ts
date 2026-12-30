import { describe, expect, it } from "vitest";
import {
  barPlayedAt,
  pagesOf,
  playedBars,
  viewAt,
  type SheetLine,
  type SheetTurn,
} from "../utils/sheetPages";
import type { SheetBarBox } from "../utils/sheetEditing";

/** Lines 100 tall under an 80 title, two bars each, 30 ticks a bar */
const lines: SheetLine[] = [0, 1, 2, 3, 4].map((i) => ({
  top: 80 + i * 100,
  bottom: 180 + i * 100,
  bars: [i * 2, i * 2 + 1],
}));
const box = (index: number, plays?: [number, number][]): SheetBarBox => ({
  index,
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  start: index * 30,
  end: index * 30 + 30,
  ...(plays && { plays: plays.map(([start, end]) => ({ start, end })) }),
});
const straight = playedBars(
  lines.flatMap((l) => l.bars.map((b) => box(b))),
  lines
);

describe("pagesOf", () => {
  it("fits whole lines, the title with the first", () => {
    expect(pagesOf(lines, 320, -8)).toEqual([
      { top: -8, bottom: 280, first: 0, last: 1 },
      { top: 270, bottom: 580, first: 2, last: 4 },
    ]);
  });
  it("leaves the title out where no music fits under it", () => {
    expect(pagesOf(lines, 120)!.map((p) => p.top)).toEqual([70, 170, 270, 370, 470]);
  });
  it("gives up where a line doesn't fit, or there are none", () => {
    expect(pagesOf(lines, 90)).toBeNull();
    expect(pagesOf([], 500)).toBeNull();
  });
});

describe("viewAt", () => {
  const pages = pagesOf(lines, 320)!;
  const view = (turn: SheetTurn, tick: number, played = straight) =>
    viewAt(played, lines, pages, turn, tick);

  it("finds the bar being played", () => {
    expect([0, 29, 30, 299, 9999].map((t) => barPlayedAt(straight, t))).toEqual([0, 0, 1, 9, 9]);
  });

  it("turns the whole page at the end of its last bar", () => {
    expect([0, 60, 109, 110, 120, 299].map((t) => view("page", t).page)).toEqual([
      0, 0, 0, 1, 1, 1,
    ]);
    expect(view("page", 95).peek).toBeUndefined();
  });

  it("shows the next line above the last one, and turns when it's played", () => {
    expect(view("next", 45)).toEqual({ page: 0 });
    expect(view("next", 65)).toEqual({ page: 0 });
    const peek = { page: 1, last: 2, line: 1 };
    // Line 1 starts 180 into the page: one line of the next page fits above it
    expect(view("next", 70)).toEqual({ page: 0, peek });
    expect(view("next", 119)).toEqual({ page: 0, peek });
    expect(view("next", 120)).toEqual({ page: 1 });
    expect(view("next", 299)).toEqual({ page: 1 });
  });

  it("turns the whole page where there's no room above", () => {
    const single = pagesOf(lines, 120)!;
    expect(viewAt(straight, lines, single, "next", 45)).toEqual({ page: 0 });
    expect(viewAt(straight, lines, single, "next", 55)).toEqual({ page: 1 });
  });

  it("follows a repeat back, without covering what's played again", () => {
    // Bars 0 to 3 (page 1) twice, then the rest
    const repeated = playedBars(
      lines.flatMap((l) =>
        l.bars.map((b) =>
          b < 4
            ? box(b, [
                [b * 30, b * 30 + 30],
                [b * 30 + 120, b * 30 + 150],
              ])
            : box(b, [[b * 30 + 120, b * 30 + 150]])
        )
      ),
      lines
    );
    expect(view("next", 100, repeated)).toEqual({ page: 0 });
    expect(view("page", 118, repeated)).toEqual({ page: 0 });
    expect(view("next", 220, repeated).peek?.page).toBe(1);
    expect(view("next", 241, repeated)).toEqual({ page: 1 });
  });

  it("goes back a page for a repeat that started there", () => {
    const back = playedBars(
      [...lines.flatMap((l) => l.bars)].map((b) =>
        b < 6
          ? box(b, [
              [b * 30, b * 30 + 30],
              [b * 30 + 180, b * 30 + 210],
            ])
          : box(b, [[b * 30 + 180, b * 30 + 210]])
      ),
      lines
    );
    expect(view("page", 175, back)).toEqual({ page: 0 });
    expect(view("page", 160, back)).toEqual({ page: 1 });
  });

  it("stays at the start without anything to play", () => {
    expect(viewAt([], lines, pages, "next", 50)).toEqual({ page: 0 });
  });
});
