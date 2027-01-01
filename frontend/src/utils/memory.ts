/**
 * Playing from memory: a few bars at a time, more of them covered at each step.
 * A bar forgotten comes back to be read, and is covered again once played right.
 */
import type { NoteEvent } from "@bach-to-basics/shared";
import type { TestHand, TestResult } from "../engine/TestScorer";
import {
  CLEAN_SCORE,
  afterPass,
  barsLabel,
  capital,
  passesStatus,
  timesOf,
  type Passes,
  type PlayedBar,
  type PractiseStep,
} from "./hardBars";

/** Bars learnt together (0-based), and when they're played (seconds) */
export interface Chapter {
  from: number;
  to: number;
  start: number;
  end: number;
  /** All of the piece, after its chapters: played covered from the start */
  whole?: boolean;
}

export type ChapterSize = 4 | 8 | "all";

/** A bar with a lower score than this was forgotten, 0-100 */
const KNOWN_SCORE = 75;
const EPS = 0.02;

/** What to learn: the loop if there's one, else the piece in chapters and then all of it */
export function chaptersOf(
  bars: PlayedBar[],
  size: ChapterSize,
  loop: { start: number; end: number } | null = null
): Chapter[] {
  if (!bars.length) return [];
  if (loop) {
    const inside = bars.filter((b) => b.start < loop.end - EPS && b.end > loop.start + EPS);
    if (!inside.length) return [];
    const at = inside.map((b) => b.bar);
    return [{ from: Math.min(...at), to: Math.max(...at), ...loop }];
  }
  const last = Math.max(...bars.map((b) => b.bar));
  const all = { from: 0, to: last, start: bars[0]!.start, end: bars[bars.length - 1]!.end };
  if (size === "all" || last < size) return [all];
  const chapters: Chapter[] = [];
  for (let from = 0; from <= last;) {
    // A short end goes with what's before it
    const to = last - (from + size - 1) < size / 2 ? last : from + size - 1;
    const times = timesOf({ from, to }, bars);
    if (times) chapters.push({ from, to, start: times.start, end: times.end });
    from = to + 1;
  }
  return chapters.length > 1 ? [...chapters, { ...all, whole: true }] : [all];
}

/** The chapter with the bar played at a time, in a repeat too */
export function chapterAt(chapters: Chapter[], bars: PlayedBar[], seconds: number): number {
  const at = bars.find((b) => seconds >= b.start - EPS && seconds < b.end - EPS)?.bar ?? 0;
  return Math.max(
    0,
    chapters.findIndex((c) => at >= c.from && at <= c.to)
  );
}

export const chapterLabel = (c: Chapter) => (c.whole ? "the whole piece" : barsLabel(c.from, c.to));

export interface MemoryStep extends PractiseStep {
  /** The bars covered (0-based) */
  hidden: number[];
}

export function memorySteps(chapter: Chapter, hands: TestHand[]): MemoryStep[] {
  const { from, to, start, end } = chapter;
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const here = `${capital(chapterLabel(chapter))}: `;
  const base = { hands, wait: false, speed: 1, start, end };
  const last = { ...base, title: `${here}from memory`, hidden: all };
  if (chapter.whole) return [last];
  const some = all.filter((_, i) => i % 3 === 1);
  const half = all.filter((_, i) => i % 2 === 1);
  return [
    // (In four bars or fewer it would hide next to nothing)
    ...(some.length > 1 ? [{ ...base, title: `${here}some bars hidden`, hidden: some }] : []),
    ...(half.length ? [{ ...base, title: `${here}every other bar hidden`, hidden: half }] : []),
    last,
  ];
}

/** How remembering goes, in a step */
export interface Memory {
  /** Covered bars that came back to be read */
  back: number[];
  /** Bars looked at in this pass */
  peeked: number[];
  /** Every bar forgotten so far, for the end */
  forgotten: number[];
  /** The last pass covered some again */
  covered: boolean;
}

export const freshMemory = (forgotten: number[] = []): Memory => ({
  back: [],
  peeked: [],
  forgotten,
  covered: false,
});

/** After a pass: what was forgotten comes back. A pass is clean only from memory */
export function afterMemoryPass(
  passes: Passes,
  memory: Memory,
  hidden: number[],
  score: number,
  missed: number[]
): { passes: Passes; memory: Memory } {
  const lost = new Set([...missed, ...memory.peeked]);
  const back = hidden.filter((b) => lost.has(b));
  const clean = score >= CLEAN_SCORE && !back.length && !memory.back.length;
  return {
    passes: clean
      ? afterPass(passes, score, true)
      : { ...passes, misses: passes.misses + 1, last: { score, slowed: false } },
    memory: {
      back,
      peeked: [],
      forgotten: [...new Set([...memory.forgotten, ...back])].sort((a, b) => a - b),
      covered: !back.length && memory.back.length > 0,
    },
  };
}

/** The bars played so badly that they were forgotten (0-based) */
export function forgottenBars(
  result: Pick<TestResult, "missedNotes" | "wrongKeys">,
  notes: NoteEvent[],
  bars: PlayedBar[],
  hands: TestHand[],
  span: { start: number; end: number }
): number[] {
  const counts = new Map<number, { right: number; total: number }>();
  const add = (seconds: number, right: number) => {
    const at = bars.find((b) => seconds >= b.start - EPS && seconds < b.end - EPS);
    if (!at) return;
    const c = counts.get(at.bar) ?? { right: 0, total: 0 };
    counts.set(at.bar, { right: c.right + right, total: c.total + 1 });
  };
  const missed = new Set(result.missedNotes);
  for (const n of notes) {
    if (n.startSeconds < span.start - EPS || n.startSeconds >= span.end - EPS) continue;
    if (n.hand === "unknown" || hands.includes(n.hand))
      add(n.startSeconds, missed.has(n.id) ? 0 : 1);
  }
  for (const k of result.wrongKeys) add(k.seconds, 0);
  return [...counts]
    .filter(([, c]) => (c.right / c.total) * 100 < KNOWN_SCORE)
    .map(([bar]) => bar)
    .sort((a, b) => a - b);
}

/** "bar 6", "bars 3 and 6", "4 bars" */
export function barsList(bars: number[]): string {
  if (bars.length > 2) return `${bars.length} bars`;
  return bars.length === 1 ? `bar ${bars[0]! + 1}` : `bars ${bars.map((b) => b + 1).join(" and ")}`;
}

/** What the bar says about the step */
export function memoryStatus(passes: Passes, memory: Memory): string {
  const { last } = passes;
  if (!last) return passesStatus(passes, false);
  const { back } = memory;
  if (back.length)
    return `${last.score}%, ${barsList(back)} ${back.length > 1 ? "are" : "is"} back`;
  return memory.covered ? `${last.score}%, all covered again` : passesStatus(passes, false);
}
