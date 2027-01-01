/**
 * The beats, the metre and the key of notes heard in a recording, which come
 * with nothing but their times. The player's beat is followed as it speeds up
 * and slows down, so bar lines stay where the music has them.
 *
 * Of all the ways to beat time to them, in twos or in threes, the one that
 * makes the notes simplest to write is kept.
 */
import type { KeySignature } from "@bach-to-basics/shared";
import { keyName } from "./keyNames";

export interface HeardNote {
  midi: number;
  /** Seconds */
  start: number;
  end: number;
  /** 1-127 */
  velocity: number;
  /** Where it's known: a MIDI file with a track for each */
  hand?: "right" | "left";
}

export interface HeardRhythm {
  /** When each beat falls, in seconds: from before the first note to after the last */
  beats: number[];
  /** Beats in a bar */
  perBar: number;
  /** Each beat falls into three: 6/8, 9/8, 12/8 */
  compound: boolean;
  /** Beats before the first bar line */
  pickup: number;
}

/** Notes starting this close together (seconds) are struck together */
const TOGETHER = 0.045;

interface Onset {
  t: number;
  notes: HeardNote[];
  weight: number;
}

export function onsetsOf(notes: HeardNote[]): Onset[] {
  const onsets: Onset[] = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const last = onsets[onsets.length - 1];
    if (last && n.start - last.notes[0]!.start <= TOGETHER) last.notes.push(n);
    else onsets.push({ t: n.start, notes: [n], weight: 0 });
  }
  for (const o of onsets) {
    o.t = o.notes.reduce((sum, n) => sum + n.start, 0) / o.notes.length;
    const longest = Math.max(...o.notes.map((n) => n.end - n.start));
    const loudest = Math.max(...o.notes.map((n) => n.velocity));
    const lowest = Math.min(...o.notes.map((n) => n.midi));
    o.weight =
      0.6 +
      0.25 * Math.min(4, o.notes.length) +
      0.4 * Math.min(1, longest) +
      0.4 * (loudest / 127) +
      (lowest < 55 ? 0.3 : 0);
  }
  return onsets;
}

// ── How the notes fall inside a beat ──────────────────────────────────────────

/** Parts a beat is cut into, and how much simpler music is preferred */
const SIMPLE: [parts: number, cost: number][] = [
  [1, 0.36],
  [2, 0.38],
  [4, 1.2],
  [3, 1.6],
  [6, 3],
  [8, 3],
];
const IN_THREES: [parts: number, cost: number][] = [
  [1, 0.35],
  [3, 0.9],
  [6, 1.6],
  [2, 9.9],
  [12, 3.7],
];

/** What it costs to write the onsets from `first` up to `end` with a beat cut into `parts` */
function costOf(
  times: ArrayLike<number>,
  first: number,
  end: number,
  from: number,
  length: number,
  parts: number,
  plain: number,
  limit: number
): number {
  let cost = plain;
  const part = length / parts;
  const loose = 1 / (0.018 + 0.03 * length);
  let before = -1;
  for (let i = first; i < end && cost < limit; i++) {
    const at = times[i]! - from;
    const slot = Math.min(parts, Math.max(0, Math.round(at / part)));
    const off = (at - slot * part) * loose;
    cost += Math.min(9, off * off) + (slot === before ? 4 : 0);
    before = slot;
  }
  return cost;
}

/** The simplest way to cut a beat for these times (seconds) */
export function divide(
  times: ArrayLike<number>,
  from: number,
  to: number,
  compound: boolean,
  first = 0,
  end = times.length
): { parts: number; cost: number } {
  let parts = 1;
  let cost = Infinity;
  for (const [p, plain] of compound ? IN_THREES : SIMPLE) {
    if (plain >= cost || (to - from) / p < 0.045) continue;
    const c = costOf(times, first, end, from, to - from, p, plain, cost);
    if (c < cost) {
      cost = c;
      parts = p;
    }
  }
  return { parts, cost };
}

/** The onsets of each beat; one just before a beat is on it */
function perBeat(onsets: Onset[], beats: number[]): Onset[][] {
  const out: Onset[][] = beats.map(() => []);
  let b = 0;
  for (const o of onsets) {
    while (b < beats.length - 1 && beats[b + 1]! <= o.t + TOGETHER / 2) b++;
    out[b]!.push(o);
  }
  return out;
}

// ── Where the beats fall ──────────────────────────────────────────────────────

/** Beats without a note of their own, one after another, at most */
const MOST_SILENT = 4;
/** Shortest and longest beat, in seconds */
const SHORTEST = 0.3;
const LONGEST = 1.7;

/** What each thing costs in the search below; found by trying it on pieces whose beats are known */
const COSTS = {
  /** A beat of another length than the one before */
  change: 65.6,
  /** A length far from the usual, for each second */
  unusual: 0.902,
  usualSimple: 0.6,
  usualCompound: 0.834,
  /** A beat where nothing is struck */
  silent: 0.716,
  /** What a strong note earns by being on the beat */
  accent: 1.24,
  compound: 0.0881,
};

/** From one struck beat to the next, `count` beats later */
interface Stride {
  from: number;
  to: number;
  count: number;
  length: number;
  own: number;
  /** The cheapest way here, this stride included */
  total: number;
  before: Stride | null;
}

/**
 * The beats that make the music simplest to write: each one's notes on its
 * halves, quarters or thirds, the strong notes on the beats, and a speed that
 * changes little by little.
 */
function follow(onsets: Onset[], compound: boolean): { beats: number[]; cost: number } | null {
  const c = COSTS;
  const usual = compound ? c.usualCompound : c.usualSimple;
  const near = onsets.map((_, i) => {
    const around = onsets.slice(Math.max(0, i - 6), i + 7);
    return around.reduce((s, o) => s + o.weight, 0) / around.length;
  });
  const at = Float64Array.from(onsets, (o) => o.t);
  const arriving: Stride[][] = onsets.map(() => []);
  const last = onsets.length - 1;
  for (let i = 0; i < last; i++) {
    const waiting = arriving[i]!;
    const opening = i < 8 && onsets[i]!.t - onsets[0]!.t < LONGEST;
    if (!waiting.length && !opening) continue;
    for (let j = i + 1; j <= last; j++) {
      const span = onsets[j]!.t - onsets[i]!.t;
      if (span > LONGEST * MOST_SILENT) break;
      if (span < SHORTEST) continue;
      for (let count = 1; count <= MOST_SILENT; count++) {
        const length = span / count;
        if (length > LONGEST) continue;
        if (length < SHORTEST) break;
        // Struck in between too: found as shorter strides
        if (count > 1 && struckBetween(onsets, i, j, count, length)) continue;
        let own = span * c.unusual * Math.log2(length / usual) ** 2;
        own -= c.accent * (onsets[j]!.weight / near[j]! - 1);
        own += (count - 1) * c.silent;
        let k = i;
        for (let b = 0; b < count; b++) {
          const from = onsets[i]!.t + b * length;
          const first = k;
          while (k < j && at[k]! < from + length - (b < count - 1 ? 0.03 : 0)) k++;
          if (k > first) own += divide(at, from, from + length, compound, first, k).cost;
        }
        let total = Infinity;
        let before: Stride | null = null;
        for (const w of waiting) {
          const turn = Math.log(length / w.length);
          if (Math.abs(turn) > 0.35) continue;
          const sum = w.total + c.change * turn * turn;
          if (sum < total) {
            total = sum;
            before = w;
          }
        }
        // The first beat: what comes before it is an upbeat
        if (opening && i * 1.5 < total) {
          total = i * 1.5;
          before = null;
        }
        if (total === Infinity) continue;
        arriving[j]!.push({ from: i, to: j, count, length, own, total: total + own, before });
      }
    }
    // All that arrive at the next one are known now: only the best few go on
    arriving[i + 1] = arriving[i + 1]!.sort((x, y) => x.total - y.total).slice(0, 16);
  }
  let best: Stride | null = null;
  let least = Infinity;
  for (let j = Math.max(0, last - 8); j <= last; j++)
    for (const s of arriving[j]!) {
      const total = s.total + (last - j) * 1.1;
      if (total < least) {
        least = total;
        best = s;
      }
    }
  if (!best) return null;
  const beats = [onsets[best.to]!.t];
  for (let s: Stride | null = best; s; s = s.before)
    for (let b = s.count - 1; b >= 0; b--) beats.unshift(onsets[s.from]!.t + b * s.length);
  return { beats, cost: least / onsets.length + (compound ? c.compound : 0) };
}

function struckBetween(onsets: Onset[], i: number, j: number, count: number, length: number) {
  let k = i + 1;
  for (let b = 1; b < count; b++) {
    const at = onsets[i]!.t + b * length;
    while (k < j && onsets[k]!.t < at - 0.03) k++;
    if (k >= j || onsets[k]!.t > at + 0.03) return false;
  }
  return true;
}

/** The beats go on, at the same speed, over the whole music */
function extend(beats: number[], first: number, last: number): number[] {
  const out = [...beats];
  const some = (from: number) => {
    const part = out.slice(from, from + 5);
    return (part[part.length - 1]! - part[0]!) / (part.length - 1);
  };
  const start = some(0);
  const end = some(Math.max(0, out.length - 5));
  while (out[0]! > first + TOGETHER) out.unshift(out[0]! - start);
  while (out[out.length - 1]! < last) out.push(out[out.length - 1]! + end);
  return out;
}

// ── Bars ──────────────────────────────────────────────────────────────────────

const mean = (list: number[]) => list.reduce((s, x) => s + x, 0) / (list.length || 1);

function normalised(list: number[]): number[] {
  const m = mean(list);
  const sd = Math.sqrt(mean(list.map((x) => (x - m) ** 2))) || 1;
  return list.map((x) => (x - m) / sd);
}

/** Pitch classes sounding in each beat, by how long */
function harmonies(notes: HeardNote[], beats: number[]): number[][] {
  return beats.slice(0, -1).map((from, i) => {
    const to = beats[i + 1]!;
    const out = new Array<number>(12).fill(0);
    for (const n of notes) {
      const time = Math.min(to, n.end) - Math.max(from, n.start);
      if (time > 0) out[n.midi % 12]! += time / (to - from) + (n.midi < 55 ? 0.3 : 0);
    }
    return out;
  });
}

function alike(a: number[], b: number[]): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  a.forEach((x, i) => {
    ab += x * b[i]!;
    aa += x * x;
    bb += b[i]! * b[i]!;
  });
  return aa && bb ? ab / Math.sqrt(aa * bb) : aa || bb ? 0 : 1;
}

/** What says where a bar begins, and by how much; found the same way as COSTS */
const BARS = {
  bass: 1,
  long: 0.8,
  lowLong: 0.9,
  change: 1.1,
  loud: 0.5,
  size: 0.5,
  accent: 0.6,
  repeat: 7,
  half: 0.35,
  four: 0.25,
  three: 0,
  pickup: 0.55,
  ending: 0.5,
};

/**
 * Beats from the start that tell the metre. A free ending, or a new speed, can
 * put the beats after it one off, and then the bars there say nothing.
 */
const OPENING = 128;

function barsOf(
  notes: HeardNote[],
  onsets: Onset[],
  beats: number[],
  compound: boolean
): { perBar: number; pickup: number } {
  const count = beats.length - 1;
  const steady = Math.min(count, OPENING);
  const grouped = perBeat(onsets, beats).slice(0, count);
  const onBeat = grouped.map((g, i) => (g[0] && g[0].t - beats[i]! < 0.08 ? g[0] : null));
  const harmony = harmonies(notes, beats);

  const bass = onBeat.map((o) => {
    const lowest = o ? Math.min(...o.notes.map((n) => n.midi)) : 84;
    return Math.max(0, 62 - lowest) / 12 + (o ? 0.3 : 0);
  });
  const long = onBeat.map((o, i) => {
    if (!o) return 0;
    const beat = beats[i + 1]! - beats[i]!;
    return Math.min(4, Math.max(...o.notes.map((n) => n.end - n.start)) / beat);
  });
  const lowLong = onBeat.map((o, i) => {
    if (!o) return 0;
    const low = o.notes.reduce((a, b) => (b.midi < a.midi ? b : a));
    return Math.min(4, (low.end - low.start) / (beats[i + 1]! - beats[i]!));
  });
  const change = harmony.map((h, i) => (i ? 1 - alike(h, harmony[i - 1]!) : 0.5));
  const loud = onBeat.map((o) => (o ? Math.max(...o.notes.map((n) => n.velocity)) / 32 : 0));
  const size = onBeat.map((o) => (o ? Math.min(5, o.notes.length) : 0));
  const parts = [bass, long, lowLong, change, loud, size].map(normalised);
  const w = BARS;
  const weights = [w.bass, w.long, w.lowLong, w.change, w.loud, w.size];
  const accent = beats
    .slice(0, steady)
    .map((_, i) => parts.reduce((sum, p, k) => sum + p[i]! * weights[k]!, 0));

  // What each beat's rhythm and shape is, to find what comes back
  const shape = grouped.map((g, i) => {
    const out = new Array<number>(24).fill(0);
    for (const o of g) {
      const at = Math.min(11, Math.max(0, ((o.t - beats[i]!) / (beats[i + 1]! - beats[i]!)) * 12));
      const low = o.notes.some((n) => n.midi < 60);
      out[Math.round(at) + (low ? 12 : 0)]! += 1;
    }
    return out;
  });
  const again = (lag: number) => {
    const list: number[] = [];
    for (let i = 0; i + lag < steady; i++) list.push(alike(shape[i]!, shape[i + lag]!));
    return mean(list);
  };
  const returns = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((lag) => (lag ? again(lag) : 1));

  const lastStruck = onBeat.reduce((at, o, i) => (o ? i : at), 0);

  let best = { perBar: 4, pickup: 0, score: -Infinity };
  for (const perBar of [2, 3, 4]) {
    if (count < perBar * 2) continue;
    const repeat =
      perBar === 3
        ? (returns[3]! + returns[6]!) / 2
        : (returns[perBar]! + returns[4]! + returns[8]!) / 3;
    const other =
      perBar === 3
        ? (returns[2]! + returns[4]! + returns[8]!) / 3
        : (returns[3]! + returns[6]! + returns[5]!) / 3;
    for (let pickup = 0; pickup < perBar; pickup++) {
      const down = accent.filter((_, i) => i % perBar === pickup);
      const up = accent.filter((_, i) => i % perBar !== pickup);
      let score = (mean(down) - mean(up)) * w.accent + (repeat - other) * w.repeat;
      if (perBar === 4) {
        // Beats 1 and 3 are alike in music in two: then its bars are of two
        const half = accent.filter((_, i) => i % 4 === (pickup + 2) % 4);
        score += (mean(down) - mean(half)) * w.half + w.four;
      }
      if (perBar === 3) score += w.three;
      if (pickup) score -= w.pickup;
      // Pieces end on a first beat, or in the bar it opens
      if ((lastStruck - pickup) % perBar === 0) score += w.ending;
      if (score > best.score) best = { perBar, pickup, score };
    }
  }
  if (compound && best.perBar === 4) {
    return { perBar: 2, pickup: best.pickup % 2 };
  }
  return best;
}

// ── The key ───────────────────────────────────────────────────────────────────

/** How much each degree is heard in a key, in hundredths (Albrecht and Shanahan, 2013) */
const MAJOR = [23.8, 0.6, 11.1, 0.6, 13.7, 9.4, 1.6, 21.4, 0.9, 8, 0.8, 8.1];
const MINOR = [22, 0.6, 10.4, 12.3, 1.9, 10.3, 1.2, 21.4, 6.2, 2.2, 6.1, 5.2];

export function keyOf(notes: HeardNote[]): { fifths: number; key: KeySignature } {
  const heard = new Array<number>(12).fill(0);
  const end = notes.reduce((e, n) => Math.max(e, n.start), 0);
  for (const n of notes) {
    heard[n.midi % 12]! += Math.min(1.5, n.end - n.start) + 0.1;
    // It's the last chord that says it, and above all its bass
    if (end - n.start < 0.3) heard[n.midi % 12]! += 0.03 * notes.length * 0.25;
  }
  const last = notes.filter((n) => end - n.start < 0.3).map((n) => n.midi);
  const home = last.length ? Math.min(...last) % 12 : -1;
  const wave = normalised(heard);
  let best = { score: -Infinity, tonic: 0, minor: false };
  for (const minor of [false, true]) {
    const profile = normalised(minor ? MINOR : MAJOR);
    for (let tonic = 0; tonic < 12; tonic++) {
      let score = mean(wave.map((x, pc) => x * profile[(pc - tonic + 12) % 12]!));
      if (tonic === home) score += 0.06;
      if (score > best.score) best = { score, tonic, minor };
    }
  }
  const major = best.minor ? (best.tonic + 3) % 12 : best.tonic;
  // The way round the circle with fewer signs: D flat rather than C sharp
  const sharps = (major * 7) % 12;
  const fifths = sharps > 6 ? sharps - 12 : sharps;
  const scale = best.minor ? "minor" : "major";
  return { fifths, key: { key: keyName(fifths, scale), scale } };
}

// ── All of it ─────────────────────────────────────────────────────────────────

/** null: too few notes to hear a beat in */
export function hearRhythm(notes: HeardNote[]): HeardRhythm | null {
  const onsets = onsetsOf(notes);
  if (onsets.length < 6) return null;
  const first = onsets[0]!.t;
  const last = onsets[onsets.length - 1]!.t;
  if (last - first < 2) return null;
  const ways = [false, true].map((compound) => ({ compound, way: follow(onsets, compound) }));
  const { compound, way } = ways.sort(
    (a, b) => (a.way?.cost ?? Infinity) - (b.way?.cost ?? Infinity)
  )[0]!;
  if (!way) return null;
  const beats = extend(way.beats, first, last + 0.01);
  return { beats, compound, ...barsOf(notes, onsets, beats, compound) };
}
