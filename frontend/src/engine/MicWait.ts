/**
 * Wait mode by microphone: listens for the keys the engine waits for (or is
 * about to) and tells it which ones were played.
 */
import { Asked, MicNotes } from "./micNotes";
import type { WaitTarget } from "./SyncEngine";

/** What it needs of the engine */
export interface Waiter {
  waitTarget(after?: number): WaitTarget | null;
  heardKey(target: WaitTarget, midi: number): void;
}

export interface Ears {
  /** A key it waited for was heard */
  onKey: (midi: number) => void;
  /** All of them were, or the music is somewhere else */
  onDone: (all: boolean) => void;
  /** Keys it should have heard by now; empty: none, or not any more */
  onMissing: (midis: number[]) => void;
}

/** Listen this long before the notes are due: nobody is exactly on time (seconds) */
const EARLY = 0.5;
/** A key struck, against the room, and when the next may be counted */
const STRUCK = 3;
const OVER = 1.5;
/** Played once more without all of it being heard, or this long after playing once */
const SOON = 1;
const LATE = 2.5;

export class MicWait {
  private notes = new MicNotes();
  private target: WaitTarget | null = null;
  private asked: Asked | null = null;
  private last: number[] = [];
  /** How often they played since it asked, and since when (seconds) */
  private strikes = 0;
  private since = 0;
  private striking = false;
  private missing = "";
  private engine: Waiter;
  private ears: Ears;

  constructor(engine: Waiter, ears: Ears) {
    this.engine = engine;
    this.ears = ears;
  }

  /** What was heard next; `now` in seconds */
  push(block: Float32Array, now: number) {
    const heard = this.notes.push(block);
    const target = this.engine.waitTarget();
    if (!target || target.due > EARLY) {
      if (this.target) this.ask(null);
      if (!target) this.last = [];
      return;
    }
    if (!this.same(target)) this.ask(target);
    const { asked } = this;
    if (!asked) return; // all heard, and waiting for its moment

    // (tapped on the screen)
    for (const midi of target.midis) if (!target.left.includes(midi)) asked.got.add(midi);
    const before = new Set(asked.got);
    const all = asked.hear(heard);
    for (const midi of asked.got) {
      if (before.has(midi)) continue;
      this.ears.onKey(midi);
      this.engine.heardKey(target, midi);
    }
    if (all) {
      this.asked = null;
      this.last = target.midis;
      this.striking = true; // (these still sound: it's not the next ones being played)
      this.showMissing([]);
      this.ears.onDone(true);
      // The same key again has to be struck again
      const next = this.engine.waitTarget(target.at);
      if (next?.midis.some((m) => this.last.includes(m))) this.notes.moveOn();
      return;
    }

    if (heard.strength >= STRUCK && !this.striking) {
      this.striking = true;
      if (this.strikes++ === 0) this.since = now;
    } else if (heard.strength < OVER) this.striking = false;
    const waited = now - this.since;
    const late = (this.strikes > 1 && waited >= SOON) || (this.strikes > 0 && waited >= LATE);
    if (late && target.waiting) this.showMissing(target.midis.filter((m) => !asked.got.has(m)));
  }

  private same({ at, round, midis }: WaitTarget) {
    const was = this.target;
    return was?.at === at && was.round === round && was.midis.join() === midis.join();
  }

  private ask(target: WaitTarget | null) {
    // Somewhere else in the song: what sounded there doesn't matter here
    if (target && this.target && target.round !== this.target.round) this.last = [];
    if (this.asked) this.ears.onDone(false);
    this.target = target;
    this.asked = target && new Asked(target.midis, this.last);
    this.strikes = 0;
    this.showMissing([]);
  }

  private showMissing(midis: number[]) {
    if (midis.join() === this.missing) return;
    this.missing = midis.join();
    this.ears.onMissing(midis);
  }
}
