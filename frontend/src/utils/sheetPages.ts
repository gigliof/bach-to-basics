/**
 * The sheet a page at a time, instead of scrolling: whole lines of music, as many
 * as fit, and which of them to show at each point of the piece.
 */
import type { SheetBarBox } from "./sheetEditing";

/** How the sheet follows the music: scrolling, page by page, or page by page with
 * the next page's first lines already waiting above the last line being played */
export type SheetTurn = "scroll" | "page" | "next";

/** One line of music, in the score container's pixel space */
export interface SheetLine {
  top: number;
  bottom: number;
  bars: number[];
}

export interface SheetPage {
  /** Where the view starts */
  top: number;
  bottom: number;
  /** Lines, the last one included */
  first: number;
  last: number;
}

export interface SheetView {
  page: number;
  /** The page whose lines, down to `last`, are above line `line` */
  peek?: { page: number; last: number; line: number };
}

/** Space above a page's first line */
const ABOVE = 10;

/* eslint-disable @typescript-eslint/no-explicit-any -- alphaTab model types */
export function collectLines(lookup: any): SheetLine[] {
  return (lookup?.staffSystems ?? []).flatMap((system: any) => {
    const b = system.realBounds ?? system.visualBounds;
    const bars = (system.bars ?? []).map((bar: any) => Number(bar.index));
    return b && bars.length ? [{ top: b.y, bottom: b.y + b.h, bars }] : [];
  });
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Pages for a view `height` tall. The first starts at `top`, with the title, when
 * a line of music fits under it. Null when a line alone doesn't fit.
 */
export function pagesOf(lines: SheetLine[], height: number, top = 0): SheetPage[] | null {
  const pages: SheetPage[] = [];
  lines.forEach((line, i) => {
    const page = pages.at(-1);
    if (page && line.bottom - page.top <= height) {
      page.last = i;
      page.bottom = line.bottom;
      return;
    }
    const start = i === 0 && line.bottom - top <= height ? top : line.top - ABOVE;
    pages.push({ top: start, bottom: line.bottom, first: i, last: i });
  });
  return pages.length && pages.every((p) => p.bottom - p.top <= height) ? pages : null;
}

export interface PlayedBar {
  line: number;
  start: number;
  end: number;
}

/** The bars in the order they're played, repeats included */
export function playedBars(bars: SheetBarBox[], lines: SheetLine[]): PlayedBar[] {
  const lineOf = new Map(lines.flatMap((l, i) => l.bars.map((bar) => [bar, i] as const)));
  return bars
    .flatMap((b) => {
      const line = lineOf.get(b.index);
      if (line === undefined) return [];
      return (b.plays?.length ? b.plays : [b]).map(({ start, end }) => ({ line, start, end }));
    })
    .sort((a, b) => a.start - b.start);
}

const pageOf = (pages: SheetPage[], line: number) => pages.findIndex((p) => line <= p.last);

/** The bar being played at a tick: the last one started */
export function barPlayedAt(played: PlayedBar[], tick: number): number {
  let lo = 0;
  let hi = played.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (played[mid]!.start <= tick) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

/** What to show at a tick (alphaTab's, as in `played`) */
export function viewAt(
  played: PlayedBar[],
  lines: SheetLine[],
  pages: SheetPage[],
  turn: SheetTurn,
  tick: number
): SheetView {
  const at = barPlayedAt(played, tick);
  const bar = played[at];
  if (!bar) return { page: 0 };
  const page = pageOf(pages, bar.line);
  const done = (tick - bar.start) / Math.max(1, bar.end - bar.start);

  // The line played after this one, which a repeat may take back
  let after = at + 1;
  while (played[after]?.line === bar.line) after++;
  const next = played[after];
  if (!next) return { page };
  const nextPage = pageOf(pages, next.line);
  if (nextPage === page) return { page };

  if (turn === "next") {
    const room = lines[bar.line]!.top - pages[page]!.top - ABOVE;
    let last = pages[nextPage]!.first - 1;
    while (last < pages[nextPage]!.last && lines[last + 1]!.bottom - pages[nextPage]!.top <= room)
      last++;
    if (last >= next.line) {
      // Not in the middle of the jump to this line: the eyes are still up there
      const settled = done >= 1 / 3 || played[at - 1]?.line === bar.line;
      return settled ? { page, peek: { page: nextPage, last, line: bar.line } } : { page };
    }
    // No room for it above: the whole page turns
  }
  return { page: after === at + 1 && done >= 2 / 3 ? nextPage : page };
}
