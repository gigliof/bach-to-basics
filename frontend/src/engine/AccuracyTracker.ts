/**
 * AccuracyTracker - real-time scoring of user input vs. expected notes.
 *
 * Strategy:
 *   - When a note:on fires, record it in a "window" of expected notes.
 *   - When the user plays (input:note:on), check if any expected note in the
 *     ±HIT_WINDOW_MS tolerance matches the MIDI number. If yes: correct hit.
 *   - When a note's off-time passes without a matching input: missed.
 *   - If the user plays a MIDI that doesn't match any expected note: wrong,
 *     unless it belongs to the trill, mordent or turn being played.
 *
 * Emits bus event "accuracy:update" with running totals after every event.
 */

import bus from "./EventBus";
import type { NoteEvent, PlayedNote } from "@bach-to-basics/shared";

/** How many milliseconds before/after note start counts as a "hit" */
const HIT_WINDOW_MS = 300;

interface PendingNote {
  note: NoteEvent;
  startMs: number; // performance.now() when note:on fired
  hit: boolean;
}

/** The keys of an ornament, which may be played as often as it takes */
interface Ornament {
  noteId: string;
  midis: Set<number>;
  untilMs: number;
}

class AccuracyTracker {
  private enabled = false;
  /** Keys only count while playback runs: paused or stopped, nothing is
   *  expected, so playing around (or a tap that wakes a tablet) isn't "wrong". */
  private transportRunning = false;
  private pending: PendingNote[] = [];
  private ornaments: Ornament[] = [];

  private correct = 0;
  private wrong = 0;
  private missed = 0;

  constructor() {
    bus.on("note:on", (note) => this.onNoteOn(note as PlayedNote));
    bus.on("note:off", (note) => this.onNoteOff(note as NoteEvent));
    bus.on("input:note:on", ({ midi, audition }) => {
      if (!audition) this.onInput(midi);
    });
    bus.on("transport:stateChange", ({ status }) => {
      this.transportRunning = status === "playing";
      if (status === "stopped") this.reset();
    });
    bus.on("transport:seek", () => {
      // Clear pending notes on seek - they're no longer relevant
      this.pending = [];
      this.ornaments = [];
    });
  }

  enable(on: boolean) {
    this.enabled = on;
    if (!on) this.reset();
  }

  reset() {
    this.pending = [];
    this.ornaments = [];
    this.correct = 0;
    this.wrong = 0;
    this.missed = 0;
    this.emit();
  }

  get score(): number {
    const total = this.correct + this.wrong + this.missed;
    return total === 0 ? 0 : Math.round((this.correct / total) * 100);
  }

  private onNoteOn(note: PlayedNote) {
    if (!this.enabled) return;
    const startMs = performance.now();
    this.pending.push({ note, startMs, hit: false });
    if (!note.ornament) return;
    const midis = new Set(note.ornament.map((o) => o.midi));
    this.ornaments = this.ornaments.filter((o) => o.untilMs >= startMs);
    this.ornaments.push({ noteId: note.id, midis, untilMs: Infinity });
  }

  private onNoteOff(note: NoteEvent) {
    if (!this.enabled) return;
    const ornament = this.ornaments.find((o) => o.noteId === note.id);
    if (ornament) ornament.untilMs = performance.now() + HIT_WINDOW_MS;
    const idx = this.pending.findIndex((p) => p.note.id === note.id);
    if (idx === -1) return;
    const [pending] = this.pending.splice(idx, 1);
    if (!pending.hit) {
      this.missed++;
      this.emit();
    }
  }

  private onInput(midi: number) {
    if (!this.enabled || !this.transportRunning) return;
    const now = performance.now();

    // Find the closest pending note matching this MIDI within the hit window
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      if (p.hit) continue;
      if (p.note.midi !== midi) continue;
      const delta = Math.abs(now - p.startMs);
      if (delta <= HIT_WINDOW_MS && delta < bestDelta) {
        bestDelta = delta;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      this.pending[bestIdx].hit = true;
      this.correct++;
    } else if (this.ornaments.some((o) => o.midis.has(midi) && now <= o.untilMs)) {
      return;
    } else {
      this.wrong++;
    }
    this.emit();
  }

  private emit() {
    bus.emit("accuracy:update", {
      correct: this.correct,
      wrong: this.wrong,
      missed: this.missed,
      score: this.score,
    });
  }
}

export const accuracyTracker = new AccuracyTracker();
export default accuracyTracker;
