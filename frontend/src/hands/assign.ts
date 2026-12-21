/** Which hand and which finger plays each note. */
import { isBlackKey } from "@bach-to-basics/shared";
import { clamp, keyCentre } from "./geometry";
import { shareNotes } from "./share";
import { FINGERS, type FingerNumber, type Side } from "./kinematics";

/** A note as the hands see it: times in song seconds */
export interface HandNote {
  midi: number;
  start: number;
  end: number;
  /** The song's own hand and finger, if it has them */
  hand: Side | "unknown";
  finger: FingerNumber | null;
}

/** Notes starting within this time are one chord */
const TOGETHER = 0.04;
/** Wider than this (in white keys) can't be played at once */
const WIDEST = 9.5;

export interface Chord<N extends HandNote = HandNote> {
  t: number;
  /** Lowest first */
  notes: N[];
}

/** `notes` must be sorted by start */
export function chordsOf<N extends HandNote>(notes: N[]): Chord<N>[] {
  const chords: Chord<N>[] = [];
  for (const n of notes) {
    const last = chords[chords.length - 1];
    if (last && n.start - last.t <= TOGETHER) last.notes.push(n);
    else chords.push({ t: n.start, notes: [n] });
  }
  for (const c of chords) c.notes.sort((a, b) => a.midi - b.midi);
  return chords;
}

const spanOf = (notes: HandNote[]) =>
  notes.length ? keyCentre(notes[notes.length - 1].midi) - keyCentre(notes[0].midi) : 0;

/**
 * The hand of each note. The song's own hands, unless some notes have none or
 * too many chords would be too wide for one hand (tracks that aren't hands);
 * then every chord is split by pitch, with little jumping and no crossing.
 */
export function assignHands(notes: HandNote[]): Side[] {
  if (notes.every((n) => n.hand !== "unknown")) {
    let wide = 0;
    let all = 0;
    for (const side of ["left", "right"]) {
      for (const c of chordsOf(notes.filter((n) => n.hand === side))) {
        all++;
        if (spanOf(c.notes) > WIDEST) wide++;
      }
    }
    if (wide <= all * 0.04) return shareNotes(notes);
  }
  // An exercise on one staff: one hand plays it, if it's all on its side
  const oneAtATime = chordsOf(notes).every((c) => spanOf(c.notes) <= 7);
  if (oneAtATime && notes.every((n) => n.midi >= 59)) return notes.map(() => "right");
  if (oneAtATime && notes.every((n) => n.midi <= 60)) return notes.map(() => "left");
  return splitByPitch(notes);
}

/** Around here (G4) a note could go to either hand */
const MIDDLE = 67;

interface SplitState {
  cost: number;
  centre: [number, number];
  held: { midi: number; end: number; side: 0 | 1; t: number }[];
  /** How many of the chord's lowest notes the left hand takes, back to the first chord */
  path: { left: number; before: SplitState["path"] } | null;
}

function splitByPitch(notes: HandNote[]): Side[] {
  const chords = chordsOf(notes);
  let states: SplitState[] = [{ cost: 0, centre: [45, 74], held: [], path: null }];
  for (const { t, notes: chord } of chords) {
    const next = new Map<string, SplitState>();
    for (const s of states) {
      const held = s.held.filter((h) => h.end > t + 0.05);
      for (let left = 0; left <= chord.length; left++) {
        const parts = [chord.slice(0, left), chord.slice(left)] as const;
        const centre: [number, number] = [...s.centre];
        let cost = s.cost;
        for (const side of [0, 1] as const) {
          const mine = parts[side];
          if (!mine.length) continue;
          const span = spanOf(mine);
          cost += span > 9 ? 60 : span > 7.2 ? 6 : 0;
          const mid = (mine[0].midi + mine[mine.length - 1].midi) / 2;
          cost += Math.abs(mid - s.centre[side]) * 0.03;
          centre[side] = mid;
          for (const n of mine) {
            cost += Math.max(0, side ? MIDDLE - n.midi : n.midi - MIDDLE) * 0.22;
            for (const h of held) {
              const crossed = side ? n.midi < h.midi : n.midi > h.midi;
              if (h.side !== side && t - h.t < 6 && crossed) cost += 5;
            }
          }
        }
        if (parts[0].length && parts[1].length) {
          // One hand is enough for a narrow chord; two need some room
          const gap = keyCentre(parts[1][0].midi) - keyCentre(parts[0][left - 1].midi);
          if (spanOf(chord) < 6.5) cost += 2.5;
          else if (gap < 3) cost += 0.8;
        }
        const key = `${Math.round(centre[0])}|${Math.round(centre[1])}`;
        const known = next.get(key);
        if (known && known.cost <= cost) continue;
        const now = parts.flatMap((p, side) =>
          p.map((n) => ({ midi: n.midi, end: n.end, side: side as 0 | 1, t }))
        );
        next.set(key, { cost, centre, held: [...held, ...now], path: { left, before: s.path } });
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 40);
  }
  const sideOf = new Map<HandNote, Side>();
  let step = states[0].path;
  for (let i = chords.length - 1; i >= 0 && step; i--, step = step.before) {
    const { left } = step;
    chords[i].notes.forEach((n, j) => sideOf.set(n, j < left ? "left" : "right"));
  }
  return notes.map((n) => sideOf.get(n) ?? "right");
}

// ── Fingers ───────────────────────────────────────────────────────────────────

/** Every way to put `count` notes on fingers, in order from the thumb */
export function fingerSets(count: number, from = 1): FingerNumber[][] {
  if (count === 0) return [[]];
  return FINGERS.filter((f) => f >= from).flatMap((f) =>
    fingerSets(count - 1, f + 1).map((rest) => [f, ...rest])
  );
}

/** Not using the song's own finger: only for what a hand can't do */
const OTHER_FINGER = 30;

/** Comfortable and largest distance between two fingers, in white keys */
const comfortable = (a: number, b: number) => (a === 1 ? 0.4 : 0) + (b - a);
const largest = (a: number, b: number) => (a === 1 ? 2.6 : 0) + (b - a) * 1.75;

/** How uncomfortable a chord is with these fingers; `at`: its keys from the thumb's side */
export function awkwardness(at: number[], fingers: FingerNumber[]): number {
  let cost = 0;
  fingers.forEach((f, i) => {
    for (let j = 0; j < i; j++) {
      const d = at[i] - at[j];
      const most = largest(fingers[j], f);
      cost += Math.abs(d - comfortable(fingers[j], f)) * 0.5;
      if (d > most) cost += (d - most) * 8;
      if (d < (f - fingers[j]) * 0.45) cost += 3;
    }
  });
  return cost;
}

/** A note still sounding this long (seconds) after the next one starts is held */
export const HELD = 0.3;

interface FingerState {
  cost: number;
  t: number;
  /** Where the hand sits */
  base: number;
  fingers: FingerNumber[];
  notes: HandNote[];
  before: FingerState | null;
}

/**
 * Fingers for one hand's chords: the cheapest path over the whole song. The
 * song's own fingers are kept wherever a hand can play them. Notes beyond the
 * fifth of a chord get none. Same order as each chord's notes.
 */
export function assignFingers(
  chords: Chord[],
  side: Side,
  /** Per chord: the nearest key the other hand uses meanwhile, in white keys */
  others: (number | null)[] = []
): (FingerNumber | null)[][] {
  const dir = side === "right" ? 1 : -1;
  let states: FingerState[] = [];
  chords.forEach((chord, ci) => {
    const { t } = chord;
    const ahead = chords[ci + 1];
    // A leap that opens the hand: better started from the little finger's side
    const leap = ahead
      ? (keyCentre(ahead.notes[0].midi) - keyCentre(chord.notes[0].midi)) * -dir
      : 0;
    // The thumb avoids black keys, unless nearly everything around is black
    const around = chords.slice(Math.max(0, ci - 4), ci + 5).flatMap((c) => c.notes);
    const black = around.filter((n) => isBlackKey(n.midi)).length / around.length;
    const shy = clamp((0.95 - black) * 1.6, 0.05, 1);
    const notes = (dir > 0 ? chord.notes : [...chord.notes].reverse()).slice(0, 5);
    const at = notes.map((n) => keyCentre(n.midi) * dir);

    states = fingerSets(notes.length).map((fingers) => {
      let own = awkwardness(at, fingers);
      fingers.forEach((f, i) => {
        if (notes[i].finger && notes[i].finger !== f) own += OTHER_FINGER;
        if (isBlackKey(notes[i].midi)) own += (f === 1 ? 1.6 : f === 5 ? 0.9 : 0) * shy;
        if (f === 4) own += 0.25;
        if (notes.length === 1 && leap > 5) own += (5 - f) * 0.9;
        else if (notes.length === 1 && f === 5) own += 0.35;
      });
      // Close to the other hand, the thumb's side of this one has to be free
      const other = others[ci];
      if (other !== null && other !== undefined) {
        const room = at[0] - other * dir;
        own += Math.max(0, fingers[0] - 1 - Math.max(0, room - 0.5)) * 1.6;
      }
      const base =
        fingers.reduce<number>((sum, f, i) => sum + at[i] + (f === 1 ? 0.2 : 0) - f, 0) /
        fingers.length;
      let best: FingerState | null = null;
      for (const s of states.length ? states : [null]) {
        let cost = own;
        if (s) {
          const gap = t - s.t;
          const moved = Math.abs(base - s.base);
          cost += s.cost + (Math.min(moved, 6) * 0.55) / clamp(gap, 0.25, 1.5);
          // In white keys per second: a quick octave is a stretch, not a leap
          cost += clamp(Math.max(0, moved - 1) / gap - 14, 0, 60) * 0.12;
          fingers.forEach((f, i) =>
            s.fingers.forEach((pf, j) => {
              const step = (notes[i].midi - s.notes[j].midi) * dir;
              if (step === 0) {
                if (pf !== f) cost += 0.8;
                return;
              }
              if (pf === f && gap < 0.8) cost += 1.2;
              // A note that goes on for a while keeps its finger, if the hand can stay
              const apart = Math.abs(at[i] - keyCentre(s.notes[j].midi) * dir);
              const stays = s.notes[j].end > t + HELD && apart < 6;
              // ... and the others play on their own side of it
              if (stays && step * (f - pf) <= 0) cost += 6;
              // A finger crossing another: only the thumb does that easily
              if (moved < 3 && step * (f - pf) < 0) cost += pf === 1 || f === 1 ? 1 : 4;
            })
          );
        }
        if (!best || cost < best.cost) best = { cost, t, base, fingers, notes, before: s };
      }
      return best!;
    });
  });

  const result: (FingerNumber | null)[][] = new Array(chords.length);
  let state: FingerState | null = states.length
    ? states.reduce((a, b) => (a.cost <= b.cost ? a : b))
    : null;
  for (let i = chords.length - 1; i >= 0 && state; i--, state = state.before) {
    const { notes, fingers } = state;
    result[i] = chords[i].notes.map((n) => {
      const j = notes.indexOf(n);
      return j < 0 ? null : fingers[j];
    });
  }
  return result;
}
