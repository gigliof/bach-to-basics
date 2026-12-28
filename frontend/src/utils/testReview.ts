/** Where the mistakes of a Test go on the sheet, and which bars had the most. */
import type { MusicDocument } from "@bach-to-basics/shared";
import type { TestResult } from "../engine/TestScorer";
import { height } from "./scoreWrite";
import { AT_PPQ, docNoteFor, loopForBars, secondsToAtTick, type SheetBarBox } from "./sheetEditing";
import { sheetNoteLabel, type SheetNoteBox } from "./sheetNoteLabels";
import type { StaffBox } from "./sheetStaves";

export interface ReviewMark {
  kind: "missed" | "early" | "late";
  box: SheetNoteBox;
}

/** A key that matched nothing: where its note would be written */
export interface WrongMark {
  name: string;
  x: number;
  y: number;
}

export interface TestReview {
  marks: ReviewMark[];
  wrong: WrongMark[];
  /** The bars with the most mistakes (0-based), and when they're played */
  weak: { from: number; to: number; start: number; end: number } | null;
}

/** The longest stretch offered to practise */
const WEAK_BARS = 4;
/** A right key at the wrong time weighs less than a wrong one */
const OFF_TIME_WEIGHT = 0.5;
/** A wrong key this close to a beat (a 16th) is drawn on it, in alphaTab ticks */
const NEAR_BEAT = AT_PPQ / 4;
/** From a note's edge to the middle of a cross beside it */
const BESIDE = 8;

export const offTimeCount = (r: TestResult, kind: "early" | "late") =>
  r.offTime.filter((o) => (kind === "early" ? o.ms < 0 : o.ms > 0)).length;

export const hasMistakes = (r: TestResult) => r.missed + r.wrong + r.offTime.length > 0;

/** Up to four bars in a row with the most mistakes: the shortest such stretch, then the first */
export function weakestBars(weights: Map<number, number>): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null;
  let most = 0;
  for (const from of [...weights.keys()].sort((a, b) => a - b)) {
    let sum = 0;
    for (let to = from; to < from + WEAK_BARS; to++) {
      const here = weights.get(to) ?? 0;
      sum += here;
      const shorter = best && to - from < best.to - best.from;
      if (here > 0 && (sum > most || (sum === most && shorter))) {
        most = sum;
        best = { from, to };
      }
    }
  }
  return best;
}

export function reviewOnSheet(
  result: TestResult,
  doc: Pick<MusicDocument, "notes" | "tempoMap" | "ppq">,
  boxes: SheetNoteBox[],
  bars: SheetBarBox[],
  staves: StaffBox[],
  useFlats = false
): TestReview {
  const { notes, tempoMap, ppq } = doc;
  const weights = new Map<number, number>();
  const weigh = (bar: number, by: number) => weights.set(bar, (weights.get(bar) ?? 0) + by);

  // Every time a bar is played, repeats included
  const plays = bars
    .flatMap((bar) => (bar.plays ?? [bar]).map(({ start, end }) => ({ bar, start, end })))
    .sort((a, b) => a.start - b.start);
  /** The bar played at a tick, and how far into it */
  const at = (tick: number) => {
    const play = plays.find((p) => tick < p.end) ?? plays[plays.length - 1];
    return play && { bar: play.bar, offset: Math.max(0, tick - play.start) };
  };

  const byPitch = new Map<number, SheetNoteBox[]>();
  for (const b of boxes) {
    if (b.tied) continue; // a tie is played once, where it starts
    const list = byPitch.get(b.midi);
    if (list) list.push(b);
    else byPitch.set(b.midi, [b]);
  }
  const byId = new Map(notes.map((n) => [n.id, n]));
  let matched: Map<string, SheetNoteBox> | null = null;
  const boxOf = (id: string): SheetNoteBox | null => {
    const note = byId.get(id);
    if (!note) return null;
    const near = AT_PPQ / 8;
    // (a note rounded to just before its bar line still belongs after it)
    const spot = at((note.startTick * AT_PPQ) / ppq + 2);
    const same = (byPitch.get(note.midi) ?? []).filter(
      (b) => spot && Math.abs(b.start - spot.bar.start - spot.offset) <= near
    );
    if (same.length) return same.find((b) => b.hand === note.hand) ?? same[0];
    // An irregular score (a scan, for example) counts its bars differently
    if (!matched) {
      matched = new Map();
      for (const b of boxes) {
        const n = b.tied ? null : docNoteFor(b, boxes, notes, ppq);
        if (n) matched.set(n.id, b);
      }
    }
    return matched.get(id) ?? null;
  };

  const marks = new Map<SheetNoteBox, ReviewMark>();
  for (const { id, ms } of result.offTime) {
    const box = boxOf(id);
    if (!box) continue;
    weigh(box.bar ?? 0, OFF_TIME_WEIGHT);
    marks.set(box, { kind: ms < 0 ? "early" : "late", box });
  }
  for (const id of result.missedNotes) {
    const box = boxOf(id);
    if (!box) continue;
    weigh(box.bar ?? 0, 1);
    marks.set(box, { kind: "missed", box }); // in a repeat, missing it once is what counts
  }

  const wrong = new Map<string, WrongMark>();
  for (const { midi, seconds } of result.wrongKeys) {
    const spot = at(secondsToAtTick(seconds, tempoMap, ppq));
    if (!spot) continue;
    const { index } = spot.bar;
    weigh(index, 1);
    const own = staves.filter((s) => s.bar === index);
    if (!own.length) continue;
    const keySignature = boxes.find((b) => b.bar === index)?.keySignature ?? 0;
    const name = sheetNoteLabel({ midi, accidentalMode: 0, keySignature }, "all", useFlats);
    // (it sounded in the key the sheet is drawn in, transposed or not)
    const line = height({ step: name[0] as "C", octave: Math.floor(midi / 12) - 1 });
    // On the staff it's nearest to
    const [y] = own
      .map((s) => ({ s, y: s.y + s.h / 2 - ((line - s.middle) * s.h) / 8 }))
      .sort((a, b) => Math.abs(a.y - a.s.y - a.s.h / 2) - Math.abs(b.y - b.s.y - b.s.h / 2))
      .map((o) => o.y);
    const beat = xAt(own, spot.offset, spot.bar);
    // Beside a note that's written there
    const under = boxes.find(
      (b) =>
        b.bar === index && Math.abs(b.x + b.w / 2 - beat) < b.w && Math.abs(b.y + b.h / 2 - y) < b.h
    );
    const x = under ? under.x + under.w + BESIDE : beat;
    wrong.set(`${Math.round(x)}@${y}`, { name, x, y });
  }

  const stretch = weakestBars(weights);
  const first = stretch && bars.find((b) => b.index === stretch.from);
  const last = stretch && bars.find((b) => b.index === stretch.to);
  return {
    marks: [...marks.values()],
    wrong: [...wrong.values()],
    weak: first && last ? { ...stretch, ...loopForBars(first, last, tempoMap, ppq) } : null,
  };
}

/** Where a moment of a bar is across it: on a beat when close to one, else between two */
function xAt(staves: StaffBox[], offset: number, bar: SheetBarBox): number {
  const beats = staves.flatMap((s) => s.beats).sort((a, b) => a.offset - b.offset);
  const nearest = [...beats].sort(
    (a, b) => Math.abs(a.offset - offset) - Math.abs(b.offset - offset)
  )[0];
  if (nearest && Math.abs(nearest.offset - offset) <= NEAR_BEAT) return nearest.x;
  const before = beats.filter((b) => b.offset <= offset).pop();
  const after = beats.find((b) => b.offset > offset);
  const from = before ?? { x: bar.x, offset: 0 };
  const to = after ?? { x: bar.x + bar.w, offset: bar.end - bar.start };
  const share = (offset - from.offset) / Math.max(1, to.offset - from.offset);
  return from.x + (to.x - from.x) * Math.min(1, share);
}
