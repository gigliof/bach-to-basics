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
  /**
   * When it's played, in alphaTab ticks: more than once with repeat signs, and
   * later than `start` after one (`start` counts the bars as they're written).
   * Absent until alphaTab has worked it out.
   */
  plays?: { start: number; end: number }[];
}

/* eslint-disable @typescript-eslint/no-explicit-any -- alphaTab model types */
/** Every bar of every line of music, from alphaTab's bounds lookup. */
export function collectBarBoxes(lookup: any, tickCache?: any): SheetBarBox[] {
  const bars: SheetBarBox[] = [];
  const plays = new Map<number, { start: number; end: number }[]>();
  for (const { masterBar, start, end } of tickCache?.masterBars ?? []) {
    const list = plays.get(masterBar.index);
    if (list) list.push({ start, end });
    else plays.set(masterBar.index, [{ start, end }]);
  }
  for (const system of lookup?.staffSystems ?? []) {
    for (const mb of system.bars ?? []) {
      const b = mb.lineAlignedBounds ?? mb.realBounds ?? mb.visualBounds;
      const masterBar = mb.bars?.[0]?.bar?.masterBar;
      if (!b || !masterBar) continue;
      const start = Number(masterBar.start ?? 0);
      const length = Number(masterBar.calculateDuration?.(true) ?? 0);
      const index = Number(mb.index ?? masterBar.index ?? bars.length);
      const played = plays.get(index);
      bars.push({
        index,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        start,
        end: start + Math.max(0, length),
        ...(played && { plays: played }),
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

/** The tempo to name a piece by: its first, or the usual one when it follows a player beat by beat. */
export function mainTempo(tempoMap: TempoEvent[], ppq: number): number | undefined {
  const last = tempoMap[tempoMap.length - 1];
  if (!last || tempoMap.length < 8) return tempoMap[0]?.bpm;
  // In time as well as in beats: its notes may be written twice as long (scoreBars.ts)
  const often =
    last.tick / tempoMap.length <= ppq * 1.6 ||
    docTickToSeconds(last.tick, tempoMap, ppq) / tempoMap.length <= 1.6;
  if (!often) return tempoMap[0]!.bpm;
  const sorted = tempoMap.map((t) => t.bpm).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Seconds (at normal speed) of a document tick, following the tempo map. */
export function docTickToSeconds(tick: number, tempoMap: TempoEvent[], ppq: number): number {
  if (!tempoMap.length) return tick * (60 / (120 * ppq));
  let sec = 0;
  for (let i = 0; i < tempoMap.length; i++) {
    const ev = tempoMap[i]!;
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

/** Position in alphaTab ticks at a time (at normal speed): the other way round */
export function secondsToAtTick(seconds: number, tempoMap: TempoEvent[], ppq: number): number {
  if (!tempoMap.length) return Math.round(seconds * 2 * AT_PPQ);
  let i = 0;
  while (tempoMap[i + 1] && docTickToSeconds(tempoMap[i + 1]!.tick, tempoMap, ppq) <= seconds) i++;
  const from = i === 0 ? 0 : tempoMap[i]!.tick;
  const left = seconds - docTickToSeconds(from, tempoMap, ppq);
  return Math.round(((from + (left * tempoMap[i]!.bpm * ppq) / 60) * AT_PPQ) / ppq);
}

const playsOf = (b: SheetBarBox) => (b.plays?.length ? b.plays : [b]);

/** Loop points covering every bar from `a` to `b` (either order, inclusive), the first time they're played. */
export function loopForBars(
  a: SheetBarBox,
  b: SheetBarBox,
  tempoMap: TempoEvent[],
  ppq: number
): { start: number; end: number } {
  const first = a.start <= b.start ? a : b;
  const last = a.start <= b.start ? b : a;
  const { start } = playsOf(first)[0]!;
  const { end } = playsOf(last).find((p) => p.start >= start) ?? last;
  return {
    start: atTickToSeconds(start, tempoMap, ppq),
    end: atTickToSeconds(end, tempoMap, ppq),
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
  return bars.filter((b) =>
    playsOf(b).some((p) => {
      const s = atTickToSeconds(p.start, tempoMap, ppq);
      const e = atTickToSeconds(p.end, tempoMap, ppq);
      return e > s && s >= loop.start - eps && e <= loop.end + eps;
    })
  );
}

/** A notehead's note: its pitch, when it starts (alphaTab ticks) and its bar */
export interface SheetNoteRef {
  midi: number;
  start: number;
  bar?: number;
}

const noteKey = (midi: number, start: number) => `${midi}@${start}`;

/**
 * Pairs every note on the sheet with the playback note behind it.
 *
 * The sheet (alphaTab) and playback (the MIDI made from the same MusicXML)
 * usually agree on when each note starts. They can disagree on irregular
 * files, such as a scanned PDF read with empty or incomplete bars: alphaTab
 * still counts an empty bar as a full one, the MIDI may skip it, and every
 * later note is off by that much. So this matches bar by bar: each bar's
 * notes are moved by the time shift that pairs most of them with playback
 * notes of the same pitch, never going back before the previous bar's notes.
 * A well-formed file keeps a shift of 0, which is a plain time match. Notes
 * repeated by repeat signs are matched by their first time.
 */
export function matchSheetNotes(
  sheet: SheetNoteRef[],
  notes: NoteEvent[],
  ppq: number
): Map<string, NoteEvent> {
  const toDoc = (start: number) => (start * ppq) / AT_PPQ;
  const tolerance = ppq / 8;
  const byPitch = new Map<number, NoteEvent[]>();
  for (const n of notes) {
    const list = byPitch.get(n.midi);
    if (list) list.push(n);
    else byPitch.set(n.midi, [n]);
  }
  for (const list of byPitch.values()) list.sort((a, b) => a.startTick - b.startTick);

  // Each distinct note once (a tie's notes share the first one's start), by bar
  const bars = new Map<number, SheetNoteRef[]>();
  const seen = new Set<string>();
  for (const r of sheet) {
    const key = noteKey(r.midi, r.start);
    if (seen.has(key)) continue;
    seen.add(key);
    const bar = r.bar ?? Math.floor(r.start / (4 * AT_PPQ));
    const list = bars.get(bar);
    if (list) list.push(r);
    else bars.set(bar, [r]);
  }

  /** First index in `list` whose start is after `tick` */
  const after = (list: NoteEvent[], tick: number) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.startTick > tick) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  /** The playback note for `r` moved by `shift`, after `cursor`: same pitch, nearest */
  const find = (r: SheetNoteRef, shift: number, cursor: number) => {
    const list = byPitch.get(r.midi);
    if (!list) return null;
    const target = toDoc(r.start) + shift;
    let best: NoteEvent | null = null;
    let bestD = Infinity;
    for (let i = after(list, Math.max(cursor, target - tolerance - 1)); i < list.length; i++) {
      const n = list[i]!;
      const d = Math.abs(n.startTick - target);
      if (n.startTick > target + tolerance) break;
      if (n.startTick > cursor && d <= tolerance && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };

  const out = new Map<string, NoteEvent>();
  let cursor = -Infinity; // the latest playback note matched so far
  let prevShift = 0;
  for (const index of [...bars.keys()].sort((a, b) => a - b)) {
    const refs = bars.get(index)!;
    // Shifts worth trying: the last bar's, and those that line one of this
    // bar's notes up with one of the next few playback notes of its pitch
    const shifts = new Set<number>([prevShift]);
    for (const r of refs) {
      const list = byPitch.get(r.midi);
      if (!list) continue;
      const from = after(list, cursor);
      for (let i = from; i < Math.min(from + 4, list.length); i++)
        shifts.add(list[i]!.startTick - toDoc(r.start));
    }
    // Most notes paired wins; on a tie, keep the last bar's shift, else the
    // earliest (a repeated passage pairs with its first time)
    const preferred = (a: number, b: number) =>
      a === prevShift ? b !== prevShift : b !== prevShift && a < b;
    let bestShift = prevShift;
    let bestScore = 0;
    for (const shift of shifts) {
      let score = 0;
      for (const r of refs) if (find(r, shift, cursor)) score++;
      if (score > bestScore || (score > 0 && score === bestScore && preferred(shift, bestShift))) {
        bestScore = score;
        bestShift = shift;
      }
    }
    if (!bestScore) continue; // nothing in this bar plays: leave it unmatched
    let latest = cursor;
    for (const r of refs) {
      const n = find(r, bestShift, cursor);
      if (!n) continue;
      out.set(noteKey(r.midi, r.start), n);
      latest = Math.max(latest, n.startTick);
    }
    cursor = latest;
    prevShift = bestShift;
  }
  return out;
}

/** Matches are worked out once per layout and document notes */
const matchCache = new WeakMap<
  SheetNoteRef[],
  { notes: NoteEvent[]; ppq: number; map: Map<string, NoteEvent> }
>();

/** The playback note behind a notehead on the sheet (see matchSheetNotes). */
export function docNoteFor(
  ref: SheetNoteRef,
  sheet: SheetNoteRef[],
  notes: NoteEvent[],
  ppq: number
): NoteEvent | null {
  let cached = matchCache.get(sheet);
  if (!cached || cached.notes !== notes || cached.ppq !== ppq) {
    cached = { notes, ppq, map: matchSheetNotes(sheet, notes, ppq) };
    matchCache.set(sheet, cached);
  }
  return cached.map.get(noteKey(ref.midi, ref.start)) ?? null;
}
