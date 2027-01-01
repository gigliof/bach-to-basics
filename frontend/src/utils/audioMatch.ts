/**
 * When each bar of a score is played in a recording of it. The pitches
 * sounding, and those starting, are compared moment by moment with what the
 * score says (dynamic time warping), so the playing can be as free as it likes
 * and there can be anything before and after the piece.
 *
 * It takes a few seconds: it runs in a worker (workers/audioMatch.worker.ts).
 */
import type { PlayedBar } from "./videoSync";

export interface MatchNote {
  midi: number;
  /** Seconds of the piece */
  start: number;
  end: number;
}

export interface BarMatch {
  /** When each bar starts in the recording, in seconds. Bars it leaves out (a
   * repeat not taken) start with the next one; it may end before the last */
  times: number[];
  /** The bars worth checking, by their place in `times`, the least sure first */
  unsure: number[];
  /** Bars of a repeat it leaves out */
  skipped: number;
  /** false: it sounds like something else */
  fits: boolean;
}

/** Moments a second */
const FPS = 50;
/** Moments averaged into one for the first, rough comparison */
const ROUGH = 5;
/** The keys told apart in the sound */
const LOW = 28;
const HIGH = 100;
const KEYS = HIGH - LOW + 1;
/** Pitch classes sounding, then pitch classes starting */
const SIZE = 24;
/** What it costs to go slower or faster than the score, for each moment */
const BEND = 0.15;
/** What it costs to leave a moment of the score out, against what one does in
 * another piece. No one value suits every recording: the best outcome counts */
const MISSING = [0.6, 0.68, 0.76, 0.84, 0.92, 1];
/** With more repeats than this, only one or all of them may be left out */
const MAX_REPEATS = 3;
/** What a bar squeezed in counts against an outcome */
const SQUEEZED_COUNTS = 0.5;
/** Pieces are mostly played to the end: getting there counts for an outcome;
 * if it doesn't, a repeat left out before counts against it */
const END_COUNTS = 0.03;
const LEFT_OUT_COUNTS = 0.1;
/** ...and so does a sound that goes on where the piece would */
const GOES_ON_COUNTS = 0.1;
/** A sound that isn't silent this long at the end may have been cut short */
const SILENT_SECONDS = 0.5;
/** How far from the rough way the fine one can go */
const NEAR = 2 * FPS;
/** Notes starting together with less than this in common weren't heard */
const HEARD = 0.1;
/** ...and are moved to where they have this much */
const CLEARLY = 0.4;
/** Speeds tried first, as lengths of the piece */
const SPEEDS = [0.5, 0.6, 0.72, 0.86, 1, 1.2, 1.44, 1.73, 2.07, 2.5, 3, 3.6];
const FEW_SPEEDS = SPEEDS.filter((_, i) => i % 2);
/** A bar this much shorter than the others was squeezed in, not played */
const SQUEEZED = 0.4;
/** The right piece comes this much closer than the same one in other keys */
const FITS = 0.8;
const MAY_FIT = 1;
/** Bars differing less than this in pace, as a logarithm, are as even as played ones */
const EVEN = 0.2;
/** Semitones from today's pitch: harpsichords and the like are often one lower */
const TUNED = [0, -1, 1];
/** Any piece has a few seconds that sound like it */
const ENOUGH_SECONDS = 9;
/** At most this many bars to check: more would be tapping them all again */
const MAX_UNSURE = 3;
/** Bars differing less than this in pace, as a logarithm, go evenly */
const UNEVEN = 0.2;

interface Moments {
  data: Float32Array;
  count: number;
}

// ── The sound ────────────────────────────────────────────────────────────────

class Spectrum {
  private window: Float32Array;
  private cos: Float64Array;
  private sin: Float64Array;
  readonly re: Float64Array;
  readonly im: Float64Array;

  readonly size: number;

  constructor(size: number) {
    this.size = size;
    const angle = (i: number) => (2 * Math.PI * i) / size;
    this.window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(angle(i)));
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(angle(i)));
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin(angle(i)));
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
  }

  /** Two stretches of sound at once: one goes in `re`, the other in `im` */
  of(samples: Float32Array, a: number, b: number) {
    const { size, re, im, window } = this;
    for (let i = 0; i < size; i++) {
      re[i] = (samples[a + i] ?? 0) * window[i]!;
      im[i] = (samples[b + i] ?? 0) * window[i]!;
    }
    this.transform();
  }

  /** Fast Fourier transform, in place */
  private transform() {
    const { size, re, im, cos, sin } = this;
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j]!, re[i]!];
        [im[i], im[j]] = [im[j]!, im[i]!];
      }
    }
    for (let length = 2; length <= size; length <<= 1) {
      const half = length >> 1;
      const step = size / length;
      for (let i = 0; i < size; i += length)
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]!;
          const s = sin[k * step]!;
          const a = i + k;
          const b = a + half;
          const x = re[b]! * c - im[b]! * s;
          const y = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - x;
          im[b] = im[a]! - y;
          re[a]! += x;
          im[a]! += y;
        }
    }
  }
}

/** The energy at each key's pitch, FPS times a second */
function keyEnergies(samples: Float32Array, rate: number, size: number, tuning: number) {
  const hop = rate / FPS;
  const count = Math.floor(samples.length / hop);
  const keyOf = Int16Array.from({ length: size / 2 }, (_, i) => {
    const key = i ? Math.round(69 + 12 * Math.log2((i * rate) / size / 440) - tuning) : 0;
    return key >= LOW && key <= HIGH ? key - LOW : -1;
  });
  const spectrum = new Spectrum(size);
  const { re, im } = spectrum;
  const data = new Float32Array(count * KEYS);
  for (let m = 0; m < count; m += 2) {
    const from = (n: number) => Math.round(n * hop) - size / 2;
    spectrum.of(samples, from(m), from(m + 1));
    for (let i = 1; i < size / 2; i++) {
      const key = keyOf[i]!;
      if (key < 0) continue;
      // Tell the two apart by their symmetries
      const j = size - i;
      data[m * KEYS + key]! += (re[i]! + re[j]!) ** 2 + (im[i]! - im[j]!) ** 2;
      if (m + 1 < count)
        data[(m + 1) * KEYS + key]! += (im[i]! + im[j]!) ** 2 + (re[j]! - re[i]!) ** 2;
    }
  }
  return { data, count };
}

/** How far the piano is from A = 440, in semitones (-0.5 to 0.5) */
export function tuningOf(samples: Float32Array, rate: number): number {
  const STEPS = 50;
  const SAMPLES = 40;
  const spectrum = new Spectrum(16384);
  const { size, re, im } = spectrum;
  const votes = new Float64Array(STEPS);
  const loud = new Float64Array(size / 2);
  for (let n = 0; n < SAMPLES; n++) {
    const at = Math.floor(((n + 0.5) / SAMPLES) * Math.max(0, samples.length - size));
    spectrum.of(samples, at, samples.length);
    let top = 0;
    for (let i = 0; i < loud.length; i++)
      top = Math.max(top, (loud[i] = Math.hypot(re[i]!, im[i]!)));
    if (top < 1e-3) continue;
    for (let i = Math.ceil((200 * size) / rate); i < (2000 * size) / rate; i++) {
      if (loud[i]! < top * 0.05 || loud[i]! < loud[i - 1]! || loud[i]! < loud[i + 1]!) continue;
      // The peak between the three
      const [l, c, r] = [loud[i - 1], loud[i], loud[i + 1]].map((x) => Math.log(x! + 1e-12));
      const peak = i + (0.5 * (l! - r!)) / (l! - 2 * c! + r! || 1);
      const key = 69 + 12 * Math.log2((peak * rate) / size / 440);
      votes[Math.floor(((key + 0.5) % 1) * STEPS) % STEPS]! += Math.sqrt(loud[i]! / top);
    }
  }
  let best = 0;
  let at = STEPS / 2;
  for (let i = 0; i < STEPS; i++) {
    let sum = 0;
    for (let d = -2; d <= 2; d++) sum += votes[(i + d + STEPS) % STEPS]! * (3 - Math.abs(d));
    if (sum > best) [best, at] = [sum, i];
  }
  return (at + 0.5) / STEPS - 0.5;
}

/** Both halves of each moment made comparable between a score and a sound */
function moments(sounding: Float32Array, starting: Float32Array, count: number): Moments {
  const FADE = 8;
  const data = new Float32Array(count * SIZE);
  const length = (from: Float32Array, m: number) => {
    let sum = 0;
    for (let c = 0; c < 12; c++) sum += from[m * 12 + c]! ** 2;
    return Math.sqrt(sum);
  };
  const strength = Float32Array.from({ length: count }, (_, m) => length(starting, m));
  for (let m = 0; m < count; m++) {
    const total = length(sounding, m);
    // A start counts by how strong it is against those around it, and fades
    let around = 1e-3;
    for (let n = Math.max(0, m - FPS); n < Math.min(count, m + FPS); n++)
      around = Math.max(around, strength[n]!);
    for (let c = 0; c < 12; c++) {
      if (total > 1e-3) data[m * SIZE + c] = sounding[m * 12 + c]! / total;
      let start = 0;
      for (let d = 0; d < FADE && d <= m; d++)
        start = Math.max(start, (starting[(m - d) * 12 + c]! / around) * Math.sqrt(1 - d / FADE));
      data[m * SIZE + 12 + c] = start;
    }
  }
  return { data, count };
}

function heard(samples: Float32Array, rate: number): Moments {
  const tuning = tuningOf(samples, rate);
  // A long look tells pitches apart, a short one when they start
  const { data: wide, count } = keyEnergies(samples, rate, 4096, tuning);
  const { data: sharp } = keyEnergies(samples, rate, 2048, tuning);
  let mean = 0;
  for (const x of sharp) mean += x;
  mean = mean / sharp.length || 1;
  const sounding = new Float32Array(count * 12);
  const starting = new Float32Array(count * 12);
  const loudness = (x: number) => Math.log(1 + (10 * x) / mean);
  for (let m = 0; m < count; m++)
    for (let k = 0; k < KEYS; k++) {
      const c = m * 12 + ((k + LOW) % 12);
      sounding[c]! += Math.sqrt(wide[m * KEYS + k]!);
      if (m < 2) continue;
      const up = loudness(sharp[m * KEYS + k]!) - loudness(sharp[(m - 2) * KEYS + k]!);
      if (up > 0) starting[c]! += up;
    }
  let top = 0;
  for (const x of sounding) top = Math.max(top, x);
  for (let i = 0; i < sounding.length; i++)
    sounding[i] = Math.log(1 + (100 * sounding[i]!) / (top || 1));
  return moments(sounding, starting, count);
}

// ── The score ────────────────────────────────────────────────────────────────

/** A string's overtones, in semitones above it, and how much of each */
const TONES = [
  [0, 1.7],
  [7, 0.3],
  [4, 0.12],
];

/** The score as it should sound, `speed` times as long */
function written(notes: MatchNote[], seconds: number, speed: number): Moments {
  const count = Math.ceil(seconds * speed * FPS) + 1;
  const sounding = new Float32Array(count * 12);
  const starting = new Float32Array(count * 12);
  for (const note of notes) {
    const from = Math.round(note.start * speed * FPS);
    const to = Math.max(from + 2, Math.round(note.end * speed * FPS));
    for (const [above, much] of TONES) {
      const c = (note.midi + above!) % 12;
      for (let m = from; m < Math.min(count, to + 15); m++)
        sounding[m * 12 + c]! += much! * Math.exp((from - m) / FPS / 1.5) * (m < to ? 1 : 0.4);
      if (from < count) starting[from * 12 + c]! += much!;
    }
  }
  for (let i = 0; i < sounding.length; i++) {
    sounding[i] = Math.log(1 + 5 * sounding[i]!);
    starting[i] = Math.log(1 + 3 * starting[i]!);
  }
  return moments(sounding, starting, count);
}

function averaged({ data, count }: Moments, by: number): Moments {
  const few = Math.ceil(count / by);
  const out = new Float32Array(few * SIZE);
  for (let m = 0; m < count; m++)
    for (let c = 0; c < SIZE; c++) out[Math.floor(m / by) * SIZE + c]! += data[m * SIZE + c]! / by;
  return { data: out, count: few };
}

function inAnotherKey({ data, count }: Moments, up: number): Moments {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const c = i % 12;
    out[i - c + ((c + up) % 12)] = data[i]!;
  }
  return { data: out, count };
}

// ── Both together ────────────────────────────────────────────────────────────

interface Way {
  /** For each moment of the score, the first one of the sound that goes with it */
  path: Int32Array;
  /** What each of those moments of the score costs */
  costs: Float32Array;
}

interface Bounds {
  /** Stay around this, known roughly */
  near?: (m: number) => number;
  /** The sound may stop before the score does, at this cost for each moment left:
   * a way for each (Infinity: it may not) */
  missing?: number[];
}

const DIAGONAL = 0;
const SOUND_ONLY = 1;
const SCORE_ONLY = 2;

const startsSquared = ({ data, count }: Moments) =>
  Float32Array.from({ length: count }, (_, m) => {
    let sum = 0;
    for (let i = m * SIZE + 12; i < (m + 1) * SIZE; i++) sum += data[i]! ** 2;
    return sum;
  });

/** The best way through both at once; one for each cost in `missing` */
function bestWays(
  score: Moments,
  sound: Moments,
  { near, missing = [Infinity] }: Bounds = {}
): Way[] {
  const rows = score.count;
  const lo = new Int32Array(rows);
  const hi = new Int32Array(rows);
  const at = new Float64Array(rows + 1);
  for (let s = 0; s < rows; s++) {
    const middle = near?.(s) ?? 0;
    const last = sound.count - 1;
    lo[s] = near ? Math.max(0, Math.min(last, middle - NEAR)) : 0;
    hi[s] = near ? Math.min(last, Math.max(lo[s]!, middle + NEAR)) : last;
    at[s + 1] = at[s]! + hi[s]! - lo[s]! + 1;
  }
  const step = new Uint8Array(at[rows]!);
  const a = score.data;
  const b = sound.data;
  const startsOfA = startsSquared(score);
  const startsOfB = startsSquared(sound);
  const between = (s: number, n: number) => {
    const i = s * SIZE;
    const j = n * SIZE;
    let same = 0;
    for (let c = 0; c < 12; c += 4)
      same +=
        a[i + c]! * b[j + c]! +
        a[i + c + 1]! * b[j + c + 1]! +
        a[i + c + 2]! * b[j + c + 2]! +
        a[i + c + 3]! * b[j + c + 3]!;
    // How far apart the notes starting are, from their product and lengths
    let both = 0;
    for (let c = 12; c < SIZE; c += 4)
      both +=
        a[i + c]! * b[j + c]! +
        a[i + c + 1]! * b[j + c + 1]! +
        a[i + c + 2]! * b[j + c + 2]! +
        a[i + c + 3]! * b[j + c + 3]!;
    return 1 - same + Math.sqrt(Math.max(0, startsOfA[s]! + startsOfB[n]! - 2 * both));
  };
  const widest = hi.reduce((w, h, s) => Math.max(w, h - lo[s]! + 1), 0);
  let before = new Float64Array(widest);
  let row = new Float64Array(widest);
  let columns = 0;
  const ends = missing.map(() => ({ s: 0, n: 0, all: Infinity }));
  const early = missing.some((m) => m < Infinity);
  for (let s = 0; s < rows; s++) {
    // Where in the row before the same moment of the sound is
    const shift = s ? lo[s]! - lo[s - 1]! : 0;
    const known = columns;
    columns = hi[s]! - lo[s]! + 1;
    [before, row] = [row, before];
    let last = Infinity;
    for (let i = 0; i < columns; i++) {
      const cost = between(s, lo[s]! + i);
      const j = i + shift;
      // The piece may start anywhere in the sound
      let best = s === 0 ? cost : j > 0 && j <= known ? before[j - 1]! + cost : Infinity;
      let way = DIAGONAL;
      const wait = last + 0.7 * cost + BEND;
      if (wait < best) {
        best = wait;
        way = SOUND_ONLY;
      }
      const rush = s > 0 && j < known ? before[j]! + cost + BEND : Infinity;
      if (rush < best) {
        best = rush;
        way = SCORE_ONLY;
      }
      row[i] = last = best;
      step[at[s]! + i] = way;
    }
    if (!early && s < rows - 1) continue;
    // ...and end anywhere
    let i = 0;
    for (let j = 1; j < columns; j++) if (row[j]! < row[i]!) i = j;
    const left = rows - 1 - s;
    missing.forEach((cost, k) => {
      const all = row[i]! + (left && left * cost);
      if (all <= ends[k]!.all) ends[k] = { s, n: lo[s]! + i, all };
    });
  }
  return ends.map((end) => {
    const path = new Int32Array(end.s + 1);
    const costs = new Float32Array(end.s + 1);
    let n = end.n;
    for (let s = end.s; s >= 0;) {
      path[s] = n;
      const way = step[at[s]! + n - lo[s]!];
      const cost = between(s, n);
      costs[s]! += way === DIAGONAL ? cost : (way === SOUND_ONLY ? 0.7 : 1) * cost + BEND;
      if (way !== SCORE_ONLY) n--;
      if (way !== SOUND_ONLY) s--;
    }
    return { path, costs };
  });
}

/** How much the notes starting at moment `m` of the score start at `n` in the sound */
function startsAt(score: Moments, m: number, sound: Moments, n: number): number {
  let best = 0;
  for (let at = Math.max(2, n - 3); at <= n + 3 && at < sound.count; at++) {
    let much = 0;
    for (let c = 12; c < SIZE; c++) {
      const up = sound.data[at * SIZE + c]! - sound.data[(at - 2) * SIZE + c]!;
      if (up > 0) much += score.data[m * SIZE + c]! * up;
    }
    best = Math.max(best, much);
  }
  return best;
}

interface Piece {
  notes: MatchNote[];
  /** Where each bar starts, then where the last one ends */
  bars: number[];
}

const lengthOf = (piece: Piece) => piece.bars[piece.bars.length - 1];
const sum = (xs: Float32Array) => xs.reduce((t, x) => t + x, 0);
const mean = (xs: Float32Array) => sum(xs) / (xs.length || 1);

/** The rough comparison */
interface RoughFit {
  piece: Piece;
  way: Way;
  /** How long the playing is, against the piece */
  speed: number;
  /** All in all, for each second of the piece: less is better */
  cost: number;
}

/** At each speed, one for each cost in `missing`, as in `Bounds` */
function roughFits(piece: Piece, sound: Moments, missing: number[], speeds = SPEEDS): RoughFit[][] {
  const seconds = lengthOf(piece);
  return speeds.map((speed) => {
    const score = averaged(written(piece.notes, seconds!, speed), ROUGH);
    return bestWays(score, sound, { missing }).map((way, k) => {
      const left = score.count - way.path.length;
      const cost = ((sum(way.costs) + (left && left * missing[k]!)) / score.count) * seconds!;
      return { piece, way, speed, cost };
    });
  });
}

const closest = (fits: RoughFit[]) => fits.reduce((a, b) => (b.cost < a.cost ? b : a));

const roughly = (seconds: number, speed: number) => Math.round((seconds * speed * FPS) / ROUGH);

/** What a moment costs in a piece that isn't in the sound: the same in another key */
function wrongCost(piece: Piece, sound: Moments): number {
  const costs = [1, 6].map((up) => {
    const notes = piece.notes.map((n) => ({ ...n, midi: n.midi + up }));
    return mean(
      closest(roughFits({ ...piece, notes }, sound, [Infinity], FEW_SPEEDS).flat()).way.costs
    );
  });
  return (costs[0]! + costs[1]!) / 2;
}

/** The bars of it the sound gets to: one that's nearly all there is */
function barsReached({ piece: { bars }, way, speed }: RoughFit): number {
  const stop = (way.path.length * ROUGH) / FPS / speed;
  return Math.max(1, bars.slice(1).filter((s, i) => s - 0.3 * (s - bars[i]!) <= stop).length);
}

interface Fit {
  piece: Piece;
  times: number[];
  /** When the last bar ends */
  end: number;
  /** The bars whose first notes weren't heard starting */
  unheard: boolean[];
}

/** Each bar's time, from the rough comparison */
function fineFit({ piece, way: { path }, speed }: RoughFit, sound: Moments): Fit {
  const seconds = lengthOf(piece);
  const score = written(piece.notes, seconds!, speed);
  const near = (m: number) => {
    const x = Math.min(path.length - 1, m / ROUGH);
    const i = Math.floor(x);
    const next = path[Math.min(path.length - 1, i + 1)]!;
    return Math.round((path[i]! + (x - i) * (next - path[i]!)) * ROUGH);
  };
  const [fine] = bestWays(score, sound, { near });
  // Known best where notes start. Where none is heard starting (a held note
  // hides when the next ones come), look for them between those that are
  const starts = [...new Set(piece.notes.map((n) => Math.round(n.start * speed * FPS)))]
    .filter((m) => m < score.count)
    .sort((x, y) => x - y)
    .map((m) => ({ m, n: fine!.path[m], sure: startsAt(score, m, sound, fine!.path[m]!) > HEARD }));
  starts.forEach((start, i) => {
    if (start.sure) return;
    const last = starts
      .slice(0, i)
      .filter((x) => x.sure)
      .pop();
    const next = starts.slice(i + 1).find((x) => x.sure);
    const from = Math.max(last?.n ?? 0, start.n! - FPS);
    const to = Math.min(next?.n ?? Infinity, start.n! + FPS);
    let best = CLEARLY;
    for (let n = Math.max(0, from + 3); n <= to - 3 && n < sound.count; n++) {
      const much = startsAt(score, start.m, sound, n);
      if (much > best) [best, start.n, start.sure] = [much, n, true];
    }
  });
  const points: { piece: number; time: number }[] = [];
  for (const { m, n } of starts)
    if (n! / FPS > (points[points.length - 1]?.time ?? -Infinity))
      points.push({ piece: m / FPS / speed, time: n! / FPS });
  const unheard = new Set(starts.filter((x) => !x.sure).map((x) => x.m));
  const timeAt = (s: number) => {
    if (points.length < 2) return points[0]?.time ?? 0;
    const after = points.findIndex((p) => p.piece > s + 0.5 / FPS);
    const i = after < 0 ? points.length - 1 : Math.max(1, after);
    const [p, q] = [points[i - 1], points[i]];
    return p!.time + ((s - p!.piece) / (q!.piece - p!.piece)) * (q!.time - p!.time);
  };
  let latest = 0;
  const times = piece.bars.map((s) => (latest = Math.max(latest, timeAt(s))));
  return {
    piece,
    times: times.slice(0, -1),
    end: times[times.length - 1]!,
    unheard: piece.bars.slice(0, -1).map((b) => unheard.has(Math.round(b * speed * FPS))),
  };
}

/** How close it comes, against the same piece in other keys */
function againstOthers({ piece, way, speed }: RoughFit, sound: Moments): number {
  const score = averaged(written(piece.notes, piece.bars[piece.bars.length - 1]!, speed), ROUGH);
  const others = [1, 3, 6, 8, 10].map((up) =>
    mean(bestWays(inAnotherKey(score, up), sound)[0]!.costs)
  );
  return mean(way.costs) / (others.reduce((t, x) => t + x, 0) / others.length);
}

/** The first `count` bars of the piece */
function upTo({ notes, bars }: Piece, count: number): Piece {
  if (count >= bars.length - 1) return { notes, bars };
  const end = bars[count]! - 0.01;
  return { notes: notes.filter((n) => n.start < end), bars: bars.slice(0, count + 1) };
}

/** The piece with only these of its bars, one after the other */
function only({ notes, bars }: Piece, kept: number[]): Piece {
  const starts = [0];
  const left = kept.flatMap((bar, i) => {
    const [from, to] = [bars[bar], bars[bar + 1]];
    const earlier = from! - starts[i]!;
    starts.push(to! - earlier);
    return notes
      .filter((n) => n.start >= from! - 0.01 && n.start < to! - 0.01)
      .map((n) => ({ ...n, start: n.start - earlier, end: n.end - earlier }));
  });
  return { notes: left, bars: starts };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

/** How slowly each bar goes, against most of them (1: the same) */
function paces({ piece: { bars }, times, end }: Fit): number[] {
  const all = [...times, end];
  const slow = times.map((t, i) => (all[i + 1]! - t) / Math.max(0.01, bars[i + 1]! - bars[i]!));
  // (those squeezed to nothing aren't "most of them")
  const usual = median(slow.filter((x) => x > 0.2)) || 1;
  return slow.map((x) => x / usual);
}

/** The bars starting at `k` were played before, from `a`: a repeat (null: they weren't) */
function repeatAt(order: number[], k: number): number | null {
  if (k === 0 || order[k]! > order[k - 1]!) return null;
  const a = order.lastIndexOf(order[k]!, k - 1);
  return a < 0 ? null : a;
}

/** The bars the sound doesn't get to, or rushes through */
function lacking(rough: RoughFit): boolean[] {
  const { piece, way, speed } = rough;
  const reached = barsReached(rough);
  const at = (s: number) => way.path[Math.min(way.path.length - 1, roughly(s, speed))];
  const long = piece.bars
    .slice(1)
    .map((to, i) => (at(to)! - at(piece.bars[i]!)!) / (to - piece.bars[i]!));
  const usual = median(long.filter((x) => x > 1)) || 1;
  return long.map((x, i) => i >= reached || x < SQUEEZED * usual);
}

function firstBars({ piece, way, speed, cost }: RoughFit, count: number): RoughFit {
  const short = upTo(piece, count);
  const moments = roughly(lengthOf(short)!, speed) + 1;
  const { path, costs } = way;
  return {
    piece: short,
    way: { path: path.slice(0, moments), costs: costs.slice(0, moments) },
    speed,
    cost,
  };
}

interface Outcome {
  rough: RoughFit;
  /** The bars still in its piece, by their place among all */
  kept: number[];
}

/** The bars that may have been played: every repeat or none, or without some */
function choices(bars: PlayedBar[]): number[][] {
  const order = bars.map((b) => b.bar);
  // Which of the two times it was played can't be told: the first one goes
  const repeats = order.flatMap((_, k) => {
    const from = repeatAt(order, k);
    return from === null ? [] : [{ from, to: k }];
  });
  const left =
    repeats.length <= MAX_REPEATS
      ? Array.from({ length: 2 ** repeats.length }, (_, set) =>
          repeats.filter((_, i) => set & (1 << i))
        )
      : [[], repeats, ...repeats.map((r) => [r])];
  return left.map((gone) =>
    order.flatMap((_, i) => (gone.some(({ from, to }) => i >= from && i < to) ? [] : [i]))
  );
}

/** What may have been played: those bars, up to the end or to where it stops */
function outcomesOf(
  piece: Piece,
  kept: number[],
  sound: Moments,
  missing: number[],
  speeds: number[]
): Outcome[] {
  const fits = roughFits(piece, sound, [Infinity, ...missing], speeds);
  const found = [
    ...fits.map(([whole]) => ({ rough: whole!, kept })),
    ...missing.map((_, k) => {
      const rough = closest(fits.map((atSpeed) => atSpeed[k + 1]!));
      const reached = barsReached(rough);
      return { rough: firstBars(rough, reached), kept: kept.slice(0, reached) };
    }),
  ];
  // The last ones may be squeezed in at the end of a sound that stops before
  const cut = found.flatMap(({ rough, kept: bars }) => {
    const heard = lacking(rough).lastIndexOf(false) + 1;
    return heard && heard < bars.length
      ? [{ rough: firstBars(rough, heard), kept: bars.slice(0, heard) }]
      : [];
  });
  return [...found, ...cut];
}

/** The last moment that isn't silent */
function soundingUntil({ data, count }: Moments): number {
  let m = count - 1;
  while (m > 0 && data.subarray(m * SIZE, m * SIZE + 12).every((x) => x < 0.05)) m--;
  return m;
}

/** How much of the piece it explains: bars heard well count for it, those
 * squeezed in where they weren't played against */
function worth(
  { rough, kept }: Outcome,
  whole: Piece,
  wrong: number,
  end: number,
  count: number
): number {
  const { piece, way, speed } = rough;
  const lacks = lacking(rough);
  const heard = kept.reduce((all, _, i) => {
    const [from, to] = [piece.bars[i], piece.bars[i + 1]];
    const cost = mean(way.costs.subarray(roughly(from!, speed), roughly(to!, speed) + 1));
    return all + (to! - from!) * (lacks[i] ? -SQUEEZED_COUNTS : 1 - cost / wrong);
  }, 0);
  const last = kept[kept.length - 1]!;
  const until = way.path[way.path.length - 1]!;
  if (last === whole.bars.length - 2) {
    const over = ((count - 1 - end) * ROUGH) / FPS >= SILENT_SECONDS;
    return heard + (over ? lengthOf(whole)! * END_COUNTS : 0);
  }
  // The sound goes on and so does the piece
  const more = Math.max(0, ((end - until) * ROUGH) / FPS / speed);
  return (
    heard -
    (whole.bars[last + 1]! - lengthOf(piece)!) * LEFT_OUT_COUNTS -
    Math.min(more, lengthOf(whole)! - whole.bars[last + 1]!) * GOES_ON_COUNTS
  );
}

export function matchBars(
  samples: Float32Array,
  rate: number,
  notes: MatchNote[],
  bars: PlayedBar[],
  seconds: number
): BarMatch {
  const sound = heard(samples, rate);
  const roughSound = averaged(sound, ROUGH);
  let first: BarMatch | null = null;
  for (const up of TUNED) {
    const tuned = up ? notes.map((n) => ({ ...n, midi: n.midi + up })) : notes;
    const piece = { notes: tuned, bars: [...bars.map((b) => b.start), seconds] };
    const match = matchPiece(piece, bars, sound, roughSound);
    if (match.fits) return match;
    first ??= match;
  }
  return first!;
}

function matchPiece(
  piece: Piece,
  bars: PlayedBar[],
  sound: Moments,
  roughSound: Moments
): BarMatch {
  const wrong = wrongCost(piece, roughSound);
  const missing = MISSING.map((part) => part * wrong);
  const end = soundingUntil(roughSound);
  const weighed = (kept: number[], speeds: number[]) =>
    outcomesOf(only(piece, kept), kept, roughSound, missing, speeds)
      .map((o) => ({ ...o, worth: worth(o, piece, wrong, end, roughSound.count) }))
      .sort((a, b) => b.worth - a.worth);
  const [all, ...shorter] = choices(bars);
  const first = weighed(all!, SPEEDS);
  // A repeat left out hardly changes the speed: only the likely ones are tried
  const likely = new Set(first.slice(0, 4).map((o) => o.rough.speed));
  const speeds = SPEEDS.filter((_, i) => [i - 1, i, i + 1].some((j) => likely.has(SPEEDS[j]!)));
  const outcomes = [first, ...shorter.map((kept) => weighed(kept, speeds))].flat();
  const { rough, kept } = outcomes.reduce((a, b) => (b.worth > a.worth ? b : a));
  const now = fineFit(rough, sound);
  const against = againstOthers(rough, roughSound);

  const times: number[] = [];
  const found = new Map(kept.map((bar, i) => [bar, now.times[i]]));
  for (let i = kept[kept.length - 1]; i! >= 0; i!--) times[i!] = found.get(i!) ?? times[i! + 1]!;
  return {
    times,
    unsure: doubtful(now).map((i) => kept[i]!),
    skipped: times.length - kept.length,
    fits: isIt(now, against, lengthOf(piece)!),
  };
}

/** Whether it's this piece: it sounds like it; or a little, but its bars come
 * as evenly as only playing does (a harpsichord's sound is far from the score) */
function isIt(now: Fit, against: number, seconds: number): boolean {
  const played = now.end - now.times[0]!;
  if (played < Math.min(ENOUGH_SECONDS, seconds / 2)) return false;
  if (against < FITS) return true;
  const pace = paces(now);
  const even = pace.filter((x, i) => i && Math.abs(Math.log(x / pace[i - 1]!)) < EVEN).length;
  return against < MAY_FIT && even > (pace.length - 1) * 0.8 && pace.length > 10;
}

/** Not heard starting, and longer or shorter than the bars around it */
function doubtful(now: Fit): number[] {
  const pace = paces(now);
  const uneven = (i: number) =>
    i ? Math.abs(Math.log(Math.max(0.05, pace[i]!) / Math.max(0.05, pace[i - 1]!))) : 0;
  return pace
    .map((_, i) => i)
    .filter((i) => now.unheard[i] && uneven(i) > UNEVEN)
    .sort((x, y) => uneven(y) - uneven(x))
    .slice(0, MAX_UNSURE);
}
