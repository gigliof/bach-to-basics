/**
 * The bars a Test went worst in, and the steps to practise them: the notes with
 * no clock, slowly, faster, and at last in their place, with the bars around.
 */
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import type { TestHand, TestResult } from "../engine/TestScorer";
import { barsAndBeats } from "./easier";
import { howPlayed } from "./scoreReplay";
import { heardNotes, readScore } from "./scoreXml";
import { docTickToSeconds } from "./sheetEditing";
import { hasMistakes } from "./testReview";

type Doc = Pick<
  MusicDocument,
  "notes" | "ppq" | "tempoMap" | "timeSignatures" | "totalDuration" | "musicXml"
>;

/** A bar each time it's played: its place in the score (0-based), and when (seconds) */
export interface PlayedBar {
  bar: number;
  start: number;
  end: number;
}

/** Bars to practise (0-based) */
export interface Stretch {
  from: number;
  to: number;
  start: number;
  end: number;
  /** The same with the bar before and the bar after, where there are any */
  around: { from: number; to: number; start: number; end: number };
  /** The hands to practise alone first; empty: straight to the whole of it */
  alone: TestHand[];
  /** How the test went here, 0-100 */
  score: number;
}

/** The longest stretch offered to practise */
const WEAK_BARS = 4;
/** A right key at the wrong time weighs less than a wrong one */
const OFF_TIME_WEIGHT = 0.5;
/** A note rounded to just before its bar line belongs after it (seconds) */
export const NEAR_LINE = 0.02;

/** The bars in the order they're played, by the score, or by the time signatures without one */
export function playedBars(doc: Doc): PlayedBar[] {
  const { notes, ppq, tempoMap, totalDuration } = doc;
  const seconds = (tick: number) => docTickToSeconds(tick, tempoMap, ppq);
  let order: number[] | null = null;
  let starts: number[] = [];
  if (doc.musicXml) {
    const score = readScore(doc.musicXml);
    const played = howPlayed(score, heardNotes(score), doc);
    const found = [...played.notes.values()].reduce((sum, times) => sum + times.size, 0);
    // A score that isn't of these notes says nothing about their bars
    if (found >= notes.length / 2) ({ order, starts } = played);
  }
  if (!order) {
    const last = Math.max(0, ...notes.map((n) => n.startTick)) + 1;
    starts = barsAndBeats(doc, last).bars;
    order = starts.map((_, i) => i);
  }
  return order
    .map((bar, i) => ({
      bar,
      start: seconds(starts[i]!),
      end: i + 1 < starts.length ? seconds(starts[i + 1]!) : totalDuration,
    }))
    .filter((b) => b.end > b.start);
}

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

/** The hands a test was of. (Notes of no known hand count for both) */
export function testedHands(result: TestResult): TestHand[] {
  const hands = (["left", "right"] as const).filter((h) => result.byHand[h].total > 0);
  return hands.length ? hands : ["left", "right"];
}

/** The stretches worth practising after a Test, the hardest first */
export function hardBars(result: TestResult, doc: Doc): Stretch[] {
  if (!hasMistakes(result)) return [];
  const bars = playedBars(doc);
  const byId = new Map(doc.notes.map((n) => [n.id, n]));
  const barAt = (s: number) => bars.find((b) => s >= b.start - NEAR_LINE && s < b.end - NEAR_LINE);

  const mistakes: { bar: number; weight: number; hand: NoteEvent["hand"] }[] = [];
  const add = (seconds: number, weight: number, hand: NoteEvent["hand"]) => {
    const at = barAt(seconds);
    if (at) mistakes.push({ bar: at.bar, weight, hand });
  };
  for (const id of result.missedNotes) {
    const n = byId.get(id);
    if (n) add(n.startSeconds, 1, n.hand);
  }
  for (const { id } of result.offTime) {
    const n = byId.get(id);
    if (n) add(n.startSeconds, OFF_TIME_WEIGHT, n.hand);
  }
  for (const { midi, seconds } of result.wrongKeys)
    add(seconds, 1, handNear(midi, seconds, doc.notes));

  const weights = new Map<number, number>();
  for (const m of mistakes) weights.set(m.bar, (weights.get(m.bar) ?? 0) + m.weight);

  const tested = testedHands(result);
  const found: Stretch[] = [];
  for (;;) {
    const worst = weakestBars(weights);
    if (!worst) return found;
    for (let b = worst.from; b <= worst.to; b++) weights.delete(b);
    const times = timesOf(worst, bars);
    if (!times) continue;
    const inside = mistakes.filter((m) => m.bar >= worst.from && m.bar <= worst.to);
    found.push({
      ...worst,
      ...times,
      alone: handsAlone(inside, doc.notes, times, tested),
      score: scoreIn(times, result, doc.notes, tested),
    });
  }
}

/** The first time bars are played in a row, alone and with their neighbours */
export function timesOf({ from, to }: { from: number; to: number }, bars: PlayedBar[]) {
  const inRow = (i: number) => {
    for (let n = 0; n <= to - from; n++) if (bars[i + n]?.bar !== from + n) return false;
    return true;
  };
  let first = bars.findIndex((_, i) => inRow(i));
  let last = first + to - from;
  if (first < 0) {
    // Never straight through (a repeat ends inside): as far as it goes
    first = bars.findIndex((b) => b.bar === from);
    last = bars.findIndex((b, i) => i >= first && b.bar === to);
    if (first < 0 || last < 0) return null;
  }
  const before = bars[first - 1]?.bar === from - 1 ? bars[first - 1] : null;
  const after = bars[last + 1]?.bar === to + 1 ? bars[last + 1] : null;
  const { start } = bars[first]!;
  const { end } = bars[last]!;
  return {
    start,
    end,
    around: {
      from: before ? from - 1 : from,
      to: after ? to + 1 : to,
      start: before?.start ?? start,
      end: after?.end ?? end,
    },
  };
}

const within = (n: NoteEvent, { start, end }: { start: number; end: number }) =>
  n.startSeconds >= start - NEAR_LINE && n.startSeconds < end - NEAR_LINE;

/** The hand that made most of the mistakes, or each in turn when both did */
function handsAlone(
  mistakes: { weight: number; hand: NoteEvent["hand"] }[],
  notes: NoteEvent[],
  times: { start: number; end: number },
  tested: TestHand[]
): TestHand[] {
  const here = tested.filter((h) => notes.some((n) => n.hand === h && within(n, times)));
  if (here.length < 2) return [];
  const sum = (hand: TestHand) =>
    mistakes.filter((m) => m.hand === hand).reduce((s, m) => s + m.weight, 0);
  const left = sum("left");
  const right = sum("right");
  if (left === right || Math.min(left, right) > Math.max(left, right) / 2) return ["right", "left"];
  return left > right ? ["left"] : ["right"];
}

/** A wrong key was most likely meant for the note nearest to it */
export function handNear(midi: number, seconds: number, notes: NoteEvent[]): NoteEvent["hand"] {
  let best: NoteEvent | null = null;
  let least = Infinity;
  for (const n of notes) {
    const late = Math.abs(n.startSeconds - seconds);
    if (late > 1) continue;
    const far = Math.abs(n.midi - midi) + late;
    if (far < least) [best, least] = [n, far];
  }
  return best?.hand ?? "unknown";
}

function scoreIn(
  times: { start: number; end: number },
  result: TestResult,
  notes: NoteEvent[],
  tested: TestHand[]
): number {
  const mine = notes.filter(
    (n) => within(n, times) && (n.hand === "unknown" || tested.includes(n.hand))
  );
  const missed = new Set(result.missedNotes);
  const correct = mine.filter((n) => !missed.has(n.id)).length;
  const wrong = result.wrongKeys.filter(
    (k) => k.seconds >= times.start && k.seconds < times.end
  ).length;
  const total = mine.length + wrong;
  return total ? Math.round((correct / total) * 100) : 0;
}

// ── The steps ─────────────────────────────────────────────────────────────────

export interface PractiseStep {
  title: string;
  hands: TestHand[];
  /** Wait for the right keys, with no clock */
  wait: boolean;
  /** Speed, as a share of the test's */
  speed: number;
  start: number;
  end: number;
}

export const SLOWLY = 0.7;
export const FASTER = 0.85;

/** "bar 5" or "bars 5-7" */
export const barsLabel = (from: number, to: number) =>
  from === to ? `bar ${from + 1}` : `bars ${from + 1}-${to + 1}`;

export const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function practiseSteps(stretch: Stretch, tested: TestHand[]): PractiseStep[] {
  const { start, end, around, alone } = stretch;
  const here = `${capital(barsLabel(stretch.from, stretch.to))}: `;
  const place = `${capital(barsLabel(around.from, around.to))}: `;
  const all = tested.length > 1 ? "both hands" : `${tested[0]} hand`;
  const base = { hands: tested, wait: false, speed: SLOWLY, start, end };
  const find = (hands: TestHand[], who: string): PractiseStep => ({
    ...base,
    title: `${here}find the notes, ${who}`,
    hands,
    wait: true,
  });
  return [
    ...(alone.length ? alone.map((h) => find([h], `${h} hand`)) : [find(tested, all)]),
    // One hand alone at a slow speed too, when only that one needs it
    ...(alone.length === 1 ? [{ ...base, title: `${here}${alone[0]} hand`, hands: alone }] : []),
    { ...base, title: `${here}${all}` },
    { ...base, title: `${here}${all}, faster`, speed: FASTER },
    {
      ...base,
      title: `${place}${all}, full speed`,
      speed: 1,
      start: around.start,
      end: around.end,
    },
  ];
}

// ── Passes ────────────────────────────────────────────────────────────────────

/** A pass with this score is clean */
export const CLEAN_SCORE = 90;
/** Clean passes that finish a step */
export const CLEAN_PASSES = 2;
/** Passes in a row that aren't clean before it slows down */
const MISSES_TO_SLOW = 3;
const SLOWER_BY = 0.1;
const SLOWEST = 0.5;

/** How a step is going */
export interface Passes {
  clean: number;
  /** Not clean, in a row */
  misses: number;
  speed: number;
  /** The last pass's score, and whether it made the step slower */
  last: { score: number; slowed: boolean } | null;
}

export const freshPasses = (step: PractiseStep): Passes => ({
  clean: 0,
  misses: 0,
  speed: step.speed,
  last: null,
});

export function afterPass(p: Passes, score: number, wait: boolean): Passes {
  if (score >= CLEAN_SCORE)
    return { ...p, clean: p.clean + 1, misses: 0, last: { score, slowed: false } };
  const misses = p.misses + 1;
  const slowed = !wait && misses >= MISSES_TO_SLOW && p.speed > SLOWEST;
  return {
    clean: p.clean,
    misses: slowed ? 0 : misses,
    speed: slowed ? Math.max(SLOWEST, Math.round((p.speed - SLOWER_BY) * 100) / 100) : p.speed,
    last: { score, slowed },
  };
}

/** What the bar says about the step */
export function passesStatus({ last, clean }: Passes, wait: boolean): string {
  if (!last) return wait ? "No clock: it waits for you" : `0 of ${CLEAN_PASSES} clean`;
  if (last.score >= CLEAN_SCORE) return `${last.score}%, ${clean} of ${CLEAN_PASSES} clean`;
  return `${last.score}%, ${last.slowed ? "a little slower" : "once more"}`;
}
