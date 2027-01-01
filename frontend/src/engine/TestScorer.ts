/**
 * TestScorer - scores one Test Mode run.
 *
 * Pure (no event bus, no clock): callers pass timestamps in ms, so it can be
 * driven by real playback or by tests.
 *
 * A note counts as correct when its key is pressed within WINDOW_MS of the
 * note's start, before OR after (a key pressed slightly early is held as
 * "unmatched" and claimed when the note arrives). A note nobody played within
 * the window is missed; a key press that matches nothing is wrong.
 *
 * Notes of hands that aren't being tested are tracked but not scored, so
 * playing along with them is neither rewarded nor counted as wrong. The same
 * goes for the keys of a trill, mordent or turn, while it lasts: only its
 * written note counts.
 */

export const TEST_WINDOW_MS = 300;

export type TestHand = "left" | "right";

interface Expected {
  id: string;
  midi: number;
  hand: TestHand | "unknown";
  at: number;
  hit: boolean;
  scored: boolean;
}

/** The keys of an ornament, and when it ends */
export interface TestOrnament {
  midis: Set<number>;
  until: number;
}

export interface TestTotals {
  correct: number;
  missed: number;
  wrong: number;
  /** correct / (correct + missed + wrong), 0-100 */
  score: number;
}

/** A right key this far from its note is shown as early or late (it still counts) */
export const OFF_TIME_MS = 100;

export interface TestResult extends TestTotals {
  /** What to show on the sheet: ids of the missed notes */
  missedNotes: string[];
  /** Keys that matched nothing, and when (seconds in the piece) */
  wrongKeys: { midi: number; seconds: number }[];
  /** Right keys that came early (negative) or late */
  offTime: { id: string; ms: number }[];
  /** Scored notes per hand (notes with no hand assigned only count in the totals) */
  byHand: Record<TestHand, { correct: number; total: number }>;
}

export class TestScorer {
  private expected: Expected[] = [];
  private ornaments: TestOrnament[] = [];
  /** Keys that may still be a note about to come. `free`: else an ornament's, so never wrong */
  private unmatched: { midi: number; at: number; seconds: number; free: boolean }[] = [];
  private missedNotes: string[] = [];
  private wrongKeys: TestResult["wrongKeys"] = [];
  private offTime: TestResult["offTime"] = [];
  private correct = 0;
  private missed = 0;
  private wrong = 0;
  private byHand: Record<TestHand, { correct: number; total: number }> = {
    left: { correct: 0, total: 0 },
    right: { correct: 0, total: 0 },
  };

  constructor(private readonly windowMs = TEST_WINDOW_MS) {}

  /** A note of the piece starts sounding (or would, for the player's own notes). */
  noteStarted(
    note: { midi: number; hand: TestHand | "unknown"; id?: string },
    at: number,
    scored: boolean,
    ornament?: TestOrnament
  ) {
    this.advance(at);
    const { midi, hand, id = "" } = note;
    const e: Expected = { id, midi, hand, at, hit: false, scored };
    // Claim a key pressed just before this note arrived
    const early = this.unmatched.findIndex(
      (u) => u.midi === note.midi && at - u.at <= this.windowMs
    );
    if (early !== -1) {
      const [key] = this.unmatched.splice(early, 1);
      this.markHit(e, key!.free ? at : key!.at);
    }
    this.expected.push(e);
    if (!ornament) return;
    this.ornaments.push(ornament);
    for (const u of this.unmatched) if (ornament.midis.has(u.midi)) u.free = true;
  }

  /** The player pressed a key, `seconds` into the piece. */
  input(midi: number, at: number, seconds = 0) {
    this.advance(at);
    let best: Expected | null = null;
    for (const e of this.expected) {
      if (e.hit || e.midi !== midi) continue;
      if (Math.abs(at - e.at) > this.windowMs) continue;
      if (!best || Math.abs(at - e.at) < Math.abs(at - best.at)) best = e;
    }
    if (best) return this.markHit(best, at);
    const free = this.ornaments.some((o) => o.midis.has(midi));
    this.unmatched.push({ midi, at, seconds, free });
  }

  /** Settle everything whose window has closed by `now`. */
  advance(now: number) {
    this.ornaments = this.ornaments.filter((o) => now - o.until <= this.windowMs);
    this.unmatched = this.unmatched.filter((u) => {
      if (now - u.at <= this.windowMs) return true;
      if (u.free) return false;
      this.wrong++;
      this.wrongKeys.push({ midi: u.midi, seconds: u.seconds });
      return false;
    });
    this.expected = this.expected.filter((e) => {
      if (now - e.at <= this.windowMs) return true;
      if (!e.hit && e.scored) {
        this.missed++;
        this.missedNotes.push(e.id);
        this.countHand(e, false);
      }
      return false;
    });
  }

  /** End of the run: settle everything still open, or only what's over by `at` if it was cut short. */
  finish(at = Infinity): TestResult {
    this.advance(at);
    const { missedNotes, wrongKeys, offTime } = this;
    return {
      ...this.totals,
      byHand: structuredClone(this.byHand),
      missedNotes,
      wrongKeys,
      offTime,
    };
  }

  get totals(): TestTotals {
    const total = this.correct + this.missed + this.wrong;
    return {
      correct: this.correct,
      missed: this.missed,
      wrong: this.wrong,
      score: total === 0 ? 0 : Math.round((this.correct / total) * 100),
    };
  }

  private markHit(e: Expected, at: number) {
    e.hit = true;
    if (!e.scored) return;
    this.correct++;
    if (Math.abs(at - e.at) > OFF_TIME_MS) this.offTime.push({ id: e.id, ms: at - e.at });
    this.countHand(e, true);
  }

  private countHand(e: Expected, correct: boolean) {
    if (e.hand === "unknown") return;
    this.byHand[e.hand].total++;
    if (correct) this.byHand[e.hand].correct++;
  }
}
