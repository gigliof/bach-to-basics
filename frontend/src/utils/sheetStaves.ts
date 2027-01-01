/** Where each staff of each bar is on the sheet, to tell what a tap on it means. */
import type { Spot } from "./scoreAdd";
import { height } from "./scoreWrite";

/** A staff in one bar, in the score container's pixel space */
export interface StaffBox {
  part: number;
  staff: number;
  bar: number;
  /** From the first line to the fifth */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The note on its middle line, in lines and spaces up from C0 */
  middle: number;
  beats: { x: number; offset: number; rest: boolean }[];
}

/** By alphaTab's Clef: neutral, C3, C4, F4, G2 */
const MIDDLE = [
  height({ step: "B", octave: 4 }),
  height({ step: "C", octave: 4 }),
  height({ step: "A", octave: 3 }),
  height({ step: "D", octave: 3 }),
  height({ step: "B", octave: 4 }),
];
/** By alphaTab's Ottavia: 15ma, 8va, none, 8vb, 15mb */
const OCTAVES = [2, 1, 0, -1, -2];

/* eslint-disable @typescript-eslint/no-explicit-any -- alphaTab model types */
export function collectStaves(lookup: any): StaffBox[] {
  const staves: StaffBox[] = [];
  for (const system of lookup?.staffSystems ?? [])
    for (const masterBar of system.bars ?? [])
      for (const { bar, visualBounds: b, beats } of masterBar.bars ?? []) {
        if (!bar || !b?.h) continue;
        staves.push({
          part: Number(bar.staff?.track?.index ?? 0),
          staff: Number(bar.staff?.index ?? 0),
          bar: Number(bar.index ?? 0),
          x: b.x,
          y: b.y,
          w: b.w,
          h: b.h,
          middle: (MIDDLE[bar.clef] ?? MIDDLE[4]!) + 7 * (OCTAVES[bar.clefOttava] ?? 0),
          beats: (beats ?? []).flatMap((x: any) =>
            x.beat && !x.beat.isEmpty && !x.beat.graceType
              ? [{ x: x.onNotesX, offset: Number(x.beat.displayStart), rest: !!x.beat.isRest }]
              : []
          ),
        });
      }
  return staves;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The staff nearest to a point, if it's close to one */
function staffAt(staves: StaffBox[], x: number, y: number): StaffBox | null {
  const far = (s: StaffBox) => Math.abs(y - s.y - s.h / 2);
  const near = staves
    .filter((s) => x >= s.x && x < s.x + s.w && far(s) < 2 * s.h)
    .sort((a, b) => far(a) - far(b));
  return near[0] ?? null;
}

/** Where a note tapped at a point goes, or null off the staves */
export function spotAt(staves: StaffBox[], x: number, y: number): Spot | null {
  const s = staffAt(staves, x, y);
  if (!s) return null;
  const reach = s.h * 0.3;
  const nearest = (beats: StaffBox["beats"]) =>
    beats
      .filter((b) => Math.abs(b.x - x) <= reach)
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]?.offset;
  // Level with its own notes first, then with the other hand's
  const at =
    nearest(s.beats) ?? nearest(staves.filter((o) => o.bar === s.bar).flatMap((o) => o.beats));
  return {
    part: s.part,
    staff: s.staff,
    bar: s.bar,
    height: s.middle + Math.round((s.y + s.h / 2 - y) / (s.h / 8)),
    at: at ?? null,
    after: Math.max(-1, ...s.beats.filter((b) => b.x < x).map((b) => b.offset)),
  };
}

export interface RestBox {
  part: number;
  staff: number;
  bar: number;
  offset: number;
  x: number;
  y: number;
}

export const restBoxes = (staves: StaffBox[]): RestBox[] =>
  staves.flatMap(({ part, staff, bar, y, h, beats }) =>
    beats.flatMap((b) =>
      b.rest ? [{ part, staff, bar, offset: b.offset, x: b.x, y: y + h / 2 }] : []
    )
  );

/** The rest under a point */
export function restAt(rests: RestBox[], x: number, y: number): RestBox | null {
  const near = rests
    .filter((r) => Math.abs(r.x - x) <= 14 && Math.abs(r.y - y) <= 22)
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  return near[0] ?? null;
}

/** The whole bar a point is in, across its staves */
export function barAround(staves: StaffBox[], bar: number) {
  const own = staves.filter((s) => s.bar === bar);
  if (!own.length) return null;
  const top = Math.min(...own.map((s) => s.y));
  return {
    x: own[0]!.x,
    y: top,
    w: own[0]!.w,
    h: Math.max(...own.map((s) => s.y + s.h)) - top,
  };
}
export const barAt = (staves: StaffBox[], x: number, y: number) =>
  staffAt(staves, x, y)?.bar ?? null;
