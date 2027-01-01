/**
 * From what the listening model answers to notes. The model (Basic Pitch) hears
 * a recording in windows of two seconds and says, for every moment and every key
 * of the piano, how surely the key sounds and how surely it was just struck.
 *
 * The rules for making notes of that are Basic Pitch's own; the leftovers are
 * sorted once, instead of being searched again for each note.
 */
import type { HeardNote } from "./heardRhythm";

/** The model's sound: samples a second, and samples from one moment to the next */
export const RATE = 22050;
const STEP = 256;

/** One window, and how far the next one is: they overlap, and the edges are dropped */
export const WINDOW = 43844;
const OVERLAP = 30;
export const HOP = WINDOW - OVERLAP * STEP;
/** Silence before the first window, for its dropped edge */
export const LEAD = (OVERLAP / 2) * STEP;

/** Moments the model answers for a window, and those kept, from the `EDGE`th */
export const MOMENTS = 172;
export const EDGE = OVERLAP / 2;
export const KEPT = MOMENTS - OVERLAP;
export const KEYS = 88;
/** The first key, A0 */
const LOWEST = 21;

/**
 * The model's own value for a strike (0.5) takes more overtones of a piano for
 * notes, and its shortest note (128 ms) leaves out sixteenths at 120 a minute.
 */
const STRUCK = 0.6;
const SOUNDING = 0.3;
const SHORTEST = 6;
/** A note goes on over this many quiet moments */
const PATIENCE = 11;

/** Moments in a recording of so many samples */
export function momentsIn(samples: number): number {
  return Math.floor(samples / HOP) * KEPT + Math.min(KEPT, Math.ceil((samples % HOP) / STEP));
}

/** Seconds from the start. Windows are a little closer than the moments kept of each */
export function secondsAt(moment: number): number {
  return (Math.floor(moment / KEPT) * HOP + (moment % KEPT) * STEP) / RATE;
}

/** Strikes, together with sudden rises in how surely a key sounds */
function withRises(sounding: Float32Array, struck: Float32Array, moments: number): Float32Array {
  const size = moments * KEYS;
  const rises = new Float32Array(size);
  let surest = 0;
  let steepest = 0;
  for (let i = 0; i < size; i++) {
    surest = Math.max(surest, struck[i]!);
    if (i < 2 * KEYS) continue;
    const rise = sounding[i]! - Math.max(sounding[i - KEYS]!, sounding[i - 2 * KEYS]!);
    rises[i] = Math.max(0, rise);
    steepest = Math.max(steepest, rises[i]!);
  }
  const scale = steepest > 0 ? surest / steepest : 0;
  return rises.map((rise, i) => Math.max(struck[i]!, rise * scale));
}

/** `sounding` and `struck`: a row of 88 keys for every moment */
export function toNotes(
  sounding: Float32Array,
  struck: Float32Array,
  moments: number
): HeardNote[] {
  const strikes = withRises(sounding, struck, moments);
  // What no note has taken yet
  const left = sounding.slice(0, moments * KEYS);
  const notes: HeardNote[] = [];

  /** The keys next to it, too: they sound along */
  const take = (moment: number, key: number) => {
    const at = moment * KEYS + key;
    left[at] = 0;
    if (key > 0) left[at - 1] = 0;
    if (key < KEYS - 1) left[at + 1] = 0;
  };

  const add = (from: number, to: number, key: number) => {
    let sum = 0;
    for (let m = from; m < to; m++) sum += sounding[m * KEYS + key]!;
    notes.push({
      midi: key + LOWEST,
      start: secondsAt(from),
      end: secondsAt(to),
      velocity: Math.min(127, Math.max(1, Math.round((127 * sum) / (to - from)))),
    });
  };

  // From the end: a key struck again ends the note before
  for (let from = moments - 2; from >= 0; from--) {
    for (let key = KEYS - 1; key >= 0; key--) {
      const at = from * KEYS + key;
      const sure = strikes[at]!;
      if (sure <= STRUCK || sure <= strikes[at + KEYS]!) continue;
      if (from > 0 && sure <= strikes[at - KEYS]!) continue;
      let to = from + 1;
      let quiet = 0;
      for (; to < moments - 1 && quiet < PATIENCE; to++)
        quiet = left[to * KEYS + key]! < SOUNDING ? quiet + 1 : 0;
      to -= quiet;
      if (to - from <= SHORTEST) continue;
      for (let m = from; m < to; m++) take(m, key);
      add(from, to, key);
    }
  }

  // Keys that sound without a strike the model was sure of, the surest first
  const rest: number[] = [];
  left.forEach((sure, at) => sure > SOUNDING && rest.push(at));
  const surely = left.slice();
  rest.sort((a, b) => surely[b]! - surely[a]! || a - b);
  for (const at of rest) {
    if (!left[at]) continue;
    const middle = Math.floor(at / KEYS);
    const key = at % KEYS;
    left[at] = 0;
    const reach = (step: 1 | -1) => {
      let m = middle + step;
      let quiet = 0;
      for (; m > 0 && m < moments - 1 && quiet < PATIENCE; m += step) {
        quiet = left[m * KEYS + key]! < SOUNDING ? quiet + 1 : 0;
        take(m, key);
      }
      return m - step * (1 + quiet);
    };
    const to = reach(1);
    const from = reach(-1);
    if (to - from > SHORTEST) add(from, to, key);
  }

  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}
