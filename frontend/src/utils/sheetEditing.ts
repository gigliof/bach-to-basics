/**
 * Helpers for editing from the sheet music with the Apple Pencil: matching a
 * notehead to the playback note behind it, and turning bars into loop times.
 *
 * alphaTab counts time in its own ticks (960 per quarter note); the document
 * counts in the MIDI file's ticks (`ppq` per quarter). Both start at the first
 * bar, so a position converts by quarter notes - the same mapping the sheet's
 * cursor already uses to follow playback.
 */
import type { NoteEvent, TempoEvent } from "@bach-to-basics/shared";

export const AT_PPQ = 960;

/** One bar as laid out by alphaTab, in its host's pixel space, with its time span. */
export interface SheetBarBox {
  /** Bar index in the score (0-based) */
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** alphaTab ticks */
  start: number;
  end: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- alphaTab model types */
/** Every bar of every line of music, from alphaTab's bounds lookup. */
export function collectBarBoxes(lookup: any): SheetBarBox[] {
  const bars: SheetBarBox[] = [];
  for (const system of lookup?.staffSystems ?? []) {
    for (const mb of system.bars ?? []) {
      const b = mb.lineAlignedBounds ?? mb.realBounds ?? mb.visualBounds;
      const masterBar = mb.bars?.[0]?.bar?.masterBar;
      if (!b || !masterBar) continue;
      const start = Number(masterBar.start ?? 0);
      const length = Number(masterBar.calculateDuration?.(true) ?? 0);
      bars.push({
        index: Number(mb.index ?? masterBar.index ?? bars.length),
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        start,
        end: start + Math.max(0, length),
      });
    }
  }
  return bars;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The bar under a point, or null. */
export function findBarAt(bars: SheetBarBox[], x: number, y: number): SheetBarBox | null {
  return bars.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) ?? null;
}

/** Seconds (at normal speed) of a document tick, following the tempo map. */
export function docTickToSeconds(tick: number, tempoMap: TempoEvent[], ppq: number): number {
  if (!tempoMap.length) return tick * (60 / (120 * ppq));
  let sec = 0;
  for (let i = 0; i < tempoMap.length; i++) {
    const ev = tempoMap[i];
    const next = tempoMap[i + 1];
    const from = i === 0 ? 0 : ev.tick;
    const to = next && next.tick < tick ? next.tick : tick;
    if (to > from) sec += (to - from) * (60 / (ev.bpm * ppq));
    if (!next || next.tick >= tick) break;
  }
  return sec;
}

/** Seconds of an alphaTab tick. */
export function atTickToSeconds(atTick: number, tempoMap: TempoEvent[], ppq: number): number {
  return docTickToSeconds((atTick * ppq) / AT_PPQ, tempoMap, ppq);
}

/** Loop points covering every bar from `a` to `b` (either order, inclusive). */
export function loopForBars(
  a: SheetBarBox,
  b: SheetBarBox,
  tempoMap: TempoEvent[],
  ppq: number
): { start: number; end: number } {
  const first = a.start <= b.start ? a : b;
  const last = a.start <= b.start ? b : a;
  return {
    start: atTickToSeconds(first.start, tempoMap, ppq),
    end: atTickToSeconds(last.end, tempoMap, ppq),
  };
}

/** Bars that lie inside a loop (by time), for highlighting it on the sheet. */
export function barsInLoop(
  bars: SheetBarBox[],
  loop: { start: number; end: number },
  tempoMap: TempoEvent[],
  ppq: number
): SheetBarBox[] {
  const eps = 0.01;
  return bars.filter((b) => {
    const s = atTickToSeconds(b.start, tempoMap, ppq);
    const e = atTickToSeconds(b.end, tempoMap, ppq);
    return e > s && s >= loop.start - eps && e <= loop.end + eps;
  });
}

/**
 * The playback note a notehead stands for: same pitch, nearest start, within a
 * 32nd note. Notes repeated by repeat signs are matched by their first time.
 */
export function findDocNote(
  notes: NoteEvent[],
  midi: number,
  atStart: number,
  ppq: number
): NoteEvent | null {
  const target = (atStart * ppq) / AT_PPQ;
  const tolerance = ppq / 8;
  let best: NoteEvent | null = null;
  let bestD = Infinity;
  for (const n of notes) {
    if (n.midi !== midi) continue;
    const d = Math.abs(n.startTick - target);
    if (d <= tolerance && d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}
