/** Where to draw the covers over bars played from memory: hiding all of a bar, but not its clef. */
import type { SheetBarBox } from "./sheetEditing";
import type { SheetNoteBox } from "./sheetNoteLabels";
import type { StaffBox } from "./sheetStaves";

export interface Cover {
  bar: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Room for what's written over and under the staves: stems, ornaments, fingers */
const ABOVE = 26;
const BELOW = 14;
/** Between two covers */
const GAP = 3;
/** Before the first beat, and before a small note or anything else further left */
const BEFORE_BEAT = 10;
const BEFORE_NOTE = 4;

export function barCovers(
  hidden: number[],
  bars: SheetBarBox[],
  notes: SheetNoteBox[],
  staves: StaffBox[]
): Cover[] {
  // The lines of the page, from the top
  const lines: SheetBarBox[][] = [];
  for (const b of [...bars].sort((p, q) => p.index - q.index)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0]!.y - b.y) < b.h / 2) line.push(b);
    else lines.push([b]);
  }
  const edges = lines.map((line) => {
    const inLine = new Set(line.map((b) => b.index));
    const own = notes.filter((n) => n.bar !== undefined && inLine.has(n.bar));
    const top = Math.min(...line.map((b) => b.y));
    const bottom = Math.max(...line.map((b) => b.y + b.h));
    return {
      top,
      bottom,
      from: Math.min(top - ABOVE, ...own.map((n) => n.y - BELOW)),
      to: Math.max(bottom + BELOW, ...own.map((n) => n.y + n.h + BELOW)),
    };
  });
  // Between two lines: halfway when both want the room, but never over the staves
  const limits = edges.slice(0, -1).map((e, i) => {
    const next = edges[i + 1]!;
    const middle = (e.to + next.from) / 2;
    return e.to + GAP <= next.from
      ? null
      : Math.min(next.top - GAP, Math.max(e.bottom + GAP, middle));
  });
  const wanted = new Set(hidden);
  return lines.flatMap((line, i) => {
    const e = edges[i]!;
    const above = limits[i - 1] ?? null;
    const below = limits[i] ?? null;
    const y = above === null ? e.from : above + GAP / 2;
    const to = below === null ? e.to : below - GAP / 2;
    return line
      .filter((b) => wanted.has(b.index))
      .map((b) => {
        const beats = staves.filter((s) => s.bar === b.index).flatMap((s) => s.beats);
        // The first of a line starts after the clef, the key and the time
        const first = b === line[0] && beats.length > 0;
        const x = first
          ? Math.max(
              b.x,
              Math.min(
                ...beats.map((t) => t.x - BEFORE_BEAT),
                ...notes.filter((n) => n.bar === b.index).map((n) => n.x - BEFORE_NOTE)
              )
            )
          : b.x + GAP;
        return { bar: b.index, x, y, w: Math.max(0, b.x + b.w - GAP - x), h: to - y };
      });
  });
}
