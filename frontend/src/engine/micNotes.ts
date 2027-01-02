/**
 * Which piano keys were just struck, from what a microphone hears. Only what's
 * new in the sound counts, so notes still ringing are left out. Built to answer
 * "did they play these?", not to write down everything.
 */
import { SOUND_RATE as RATE } from "./hearSound";

export const HOP = 512;
const SIZE = 4096;
const LOW = 21;
const KEYS = 88;
/** Up to about 5.5 kHz */
const BINS = 1024;
/** Softer parts count for more than they would as they are */
const POWER = 0.6;
/**
 * New is what's louder than its quietest in this many hops (0.3 s): a key struck
 * again was let go for a moment before, so it counts too
 */
const BACK = 14;
/** By this much: what rings sways a little by itself */
const LOUDER = 1.15;

/** How far off a key may be tuned, in cents */
const TUNINGS = [0, -14, 14];
const OFF = 0.97;

const hann = Float32Array.from(
  { length: SIZE },
  (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)) / (SIZE / 4)
);

// ── FFT of a real signal, as one of half the size ─────────────────────────────
const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
function magnitudes(x: Float32Array): Float32Array {
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const bits = Math.log2(SIZE);
  for (let i = 0; i < SIZE; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    re[r] = x[i]! * hann[i]!;
  }
  for (let n = 2; n <= SIZE; n *= 2) {
    const step = SIZE / n;
    for (let at = 0; at < SIZE; at += n)
      for (let k = 0; k < n / 2; k++) {
        const a = at + k;
        const b = a + n / 2;
        const c = cos[k * step]!;
        const s = -sin[k * step]!;
        const tr = re[b]! * c - im[b]! * s;
        const ti = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a]! += tr;
        im[a]! += ti;
      }
  }
  return Float32Array.from({ length: BINS }, (_, k) => Math.hypot(re[k]!, im[k]!) ** POWER);
}

// ── What each key sounds like ─────────────────────────────────────────────────
const lobe = (bins: number) => {
  // Of a Hann window, 1 in the middle
  const x = Math.abs(bins);
  if (x < 1e-6) return 1;
  if (x >= 2) return 0;
  if (Math.abs(x - 1) < 1e-6) return 0.5;
  return Math.abs(Math.sin(Math.PI * x) / (Math.PI * x) / (1 - x * x));
};
function template(midi: number, cents = 0): Float32Array {
  const t = new Float32Array(BINS);
  const f0 = 440 * 2 ** ((midi - 69 + cents / 100) / 12);
  // Strings are stiff: the higher the partial, the sharper
  const stiff = 1e-4 * 2 ** (Math.max(-12, midi - 60) / 9);
  for (let h = 1; h <= 24; h++) {
    const f = f0 * h * Math.sqrt((1 + stiff * h * h) / (1 + stiff));
    const bin = (f * SIZE) / RATE;
    if (bin > BINS + 2) break;
    // Low strings are weak at the bottom, and small microphones hear less there
    const size = h ** -(0.5 + Math.max(0, midi - 33) / 30) * Math.min(1, (f / 130) ** 1.5);
    for (let k = Math.max(0, Math.ceil(bin - 2)); k <= Math.min(BINS - 1, bin + 2); k++)
      t[k] = Math.max(t[k]!, (size * lobe(k - bin)) ** POWER);
  }
  const length = Math.hypot(...t);
  return t.map((x) => x / length);
}
interface Key {
  at: Int32Array;
  size: Float32Array;
}
const keys: Key[][] = Array.from({ length: KEYS }, (_, i) =>
  TUNINGS.map((cents) => {
    const t = template(LOW + i, cents);
    const at = Int32Array.from([...t.keys()].filter((k) => t[k]! > 0));
    return { at, size: Float32Array.from(at, (k) => t[k]! * (cents ? OFF : 1)) };
  })
);

/** How much two keys sound alike; each with itself, 1 */
const templates = Array.from({ length: KEYS }, (_, i) => template(LOW + i));
const dot = (a: Float32Array, b: Float32Array) => a.reduce((sum, x, k) => sum + x * b[k]!, 0);
const alike = templates.map((a) => Float32Array.from(templates, (b) => dot(a, b)));

export interface Heard {
  /** How much what's new looks like each key, from the lowest */
  like: Float32Array;
  /** How much there is of it, squared */
  size: number;
  /** How loud it is, against the room; below 1 it's nothing */
  strength: number;
}

export class MicNotes {
  private sound = new Float32Array(SIZE);
  private past: Float32Array[] = [];
  private levels: number[] = [];
  private deaf = 0;

  /** What sounds now isn't new any more (once its attack is over, 0.1 s) */
  moveOn() {
    this.deaf = 4;
  }

  /** HOP samples more, at RATE */
  push(block: Float32Array): Heard {
    this.sound.copyWithin(0, HOP);
    this.sound.set(block, SIZE - HOP);
    const now = magnitudes(this.sound);
    if (this.deaf > 0) {
      this.deaf--;
      this.past = Array.from({ length: BACK }, () => now);
      return { like: new Float32Array(KEYS), size: 0, strength: 0 };
    }
    const { past } = this;
    this.past = [...past.slice(1 - BACK), now];
    const heard: Heard = { like: new Float32Array(KEYS), size: 0, strength: 0 };
    if (past.length < BACK) return heard;
    const fresh = now.map((x, k) => {
      let least = past[0]![k]!;
      for (const then of past) least = Math.min(least, then[k]!);
      return Math.max(0, x - least * LOUDER);
    });
    const size = Math.hypot(...fresh);
    // The room is the quietest of the last few seconds
    this.levels.push(size);
    if (this.levels.length > 300) this.levels.shift();
    const room = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length / 10)]!;
    heard.strength = size / Math.max(room * 2, 0.01);
    if (heard.strength < 1) return heard;
    heard.size = size * size;
    heard.like = Float32Array.from(keys, (tunings) => {
      let most = 0;
      for (const { at, size: much } of tunings) {
        let sum = 0;
        for (let i = 0; i < at.length; i++) sum += fresh[at[i]!]! * much[i]!;
        most = Math.max(most, sum);
      }
      return most;
    });
    return heard;
  }
}

/** The part of what's new that these keys (from 0) explain together, 0 to 1 */
function explained({ like, size }: Heard, some: number[]): number {
  const much = some.map(() => 0);
  for (let round = 0; round < 12; round++)
    some.forEach((a, i) => {
      let left = like[a]!;
      some.forEach((b, j) => {
        if (j !== i) left -= much[j]! * alike[a]![b]!;
      });
      much[i] = Math.max(0, left);
    });
  return some.reduce((sum, a, i) => sum + much[i]! * like[a]!, 0) / size;
}

export interface Rules {
  /** All the keys asked for explain at least this much of what's new */
  least: number;
  /** A key explains this much more than any other would in its place */
  better: number;
  /** Keys that weren't asked for, let in to explain the rest */
  extras: number;
  /** For this many hops */
  hops: number;
}
export const RULES: Rules = { least: 0.15, better: 0.002, extras: 1, hops: 2 };
const FADE = 0.95;
const CLEARLY = 0.15;
/** (the first moment of an attack looks a little like many keys) */
const CONVINCING = 0.4;
const MEMORY = 16;
const LIKELY = 3;
const QUIET = 0.08;

/** Waits for some keys; each is ticked off once it's been heard */
export class Asked {
  readonly got = new Set<number>();
  private loudest = 0;
  private another = 0;
  private runs = new Map<number, number>();
  private likely = new Map<number, number>();
  readonly midis: number[];
  private before: number[];
  private rules: Rules;
  /** `before`: the keys heard last, whose sound may still be growing */
  constructor(midis: number[], before: number[] = [], rules = RULES) {
    this.midis = midis;
    this.before = before.filter((m) => !midis.includes(m)).map((m) => m - LOW);
    this.rules = rules;
  }

  /** True once all of them have been heard */
  hear(heard: Heard): boolean {
    const { least, better, extras, hops } = this.rules;
    this.loudest = Math.max(this.loudest * FADE, heard.size);
    const asked = this.midis.map((m) => m - LOW);
    const all = [...asked, ...this.before];
    let sure = heard.strength >= 1 && heard.size >= this.loudest * QUIET;
    /** The most explained by these and one more */
    const withOneMore = (some: number[], not: number, near = KEYS) => {
      let most = explained(heard, some);
      let which = -1;
      for (let k = Math.max(0, not - near); k < Math.min(KEYS, not + near + 1); k++) {
        if (k === not || some.includes(k)) continue;
        const e = explained(heard, [...some, k]);
        if (e > most) [most, which] = [e, k];
      }
      return { most, which };
    };
    if (sure && asked.length === 1)
      for (let i = 0; i < extras; i++) {
        const { which } = withOneMore(all, -1, KEYS + 1);
        if (which >= 0) all.push(which);
      }
    const whole = sure ? explained(heard, all) : 0;
    sure &&= explained(heard, [...asked, ...this.before]) >= least;
    // A key played instead goes on ringing, and its overtones stay longest: what
    // it leaves isn't the one asked for
    this.another = Math.max(0, this.another - 1);
    if (sure && asked.length === 1) {
      const { most, which } = withOneMore(this.before, -1, KEYS + 1);
      const mine = explained(heard, [...this.before, ...asked]);
      const known = this.before.length ? explained(heard, this.before) : 0;
      if (which !== asked[0] && most > Math.max(known + CONVINCING, mine + CLEARLY))
        this.another = MEMORY;
    }
    for (const m of asked) {
      if (this.got.has(m + LOW)) continue;
      const others = all.filter((k) => k !== m);
      // Its overtones are also those of a lower key that was asked for: only the
      // keys beside it can tell
      const covered = asked.some((k) => [12, 19, 24, 28].includes(m - k));
      const gain = sure ? whole - withOneMore(others, m, covered ? 2 : KEYS).most : -1;
      const run = !this.another && gain >= better ? (this.runs.get(m) ?? 0) + 1 : 0;
      this.runs.set(m, run);
      if (run >= hops) this.got.add(m + LOW);
      // Hidden under the rest of a chord: no key beside it fits better
      const fits = sure && (covered || asked.length > 2);
      const maybe = fits && whole >= withOneMore(others, m, 2).most;
      this.likely.set(m, maybe ? (this.likely.get(m) ?? 0) + 1 : 0);
    }
    // With most of a chord heard, the rest only has to be likely
    const left = asked.filter((m) => !this.got.has(m + LOW));
    if (left.length && left.length <= asked.length / 2)
      if (left.every((m) => this.likely.get(m)! >= LIKELY))
        for (const m of left) this.got.add(m + LOW);
    return this.got.size === this.midis.length;
  }
}
