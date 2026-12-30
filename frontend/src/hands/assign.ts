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
export const TOGETHER = 0.04;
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
 * then every chord is shared out between two hands that move like a player's.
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

// What sharing out costs. Fitted to half of the studies (src/studies), whose
// hands are known, and checked on the other half: 2 notes in 100 went to the
// wrong hand there, against 8 with a fixed middle and no sense of speed.

/** Where the hands meet: here (G4), but mostly halfway between what's played around then */
const MIDDLE = 67;
const AROUND = 0.84;
/** Seconds before and after that count as "around then" */
const AROUND_SECONDS = 3;
/** For each semitone on the other hand's side */
const BEYOND = 0.16;
/** For each semitone a hand moves, and what a jump adds: more, the less time there is */
const MOVE = 0.04;
const JUMPED = 0.018;
/** Two hands on a chord one could play */
const SHARED = 0.5;
/** Two or more notes at once in one hand are hard soon after others, more so when wide */
const DOUBLES = 1.4;
const DOUBLES_SECONDS = 2.3;
/** An octave less than its width says: the hand keeps its shape */
const OCTAVE = 0.5;
/** A key the other hand has just played */
const TAKEN = 1.1;
const TAKEN_SECONDS = 1.6;
/** Reaching over a key the other hand holds */
const CROSSED = 2.2;

interface SplitState {
  cost: number;
  /** For each hand: its middle, and what it played last */
  centre: [number, number];
  last: [Chord, Chord];
  /** Played lately, or still held */
  recent: { midi: number; end: number; side: 0 | 1; t: number }[];
  /** How many of the chord's lowest notes the left hand takes, back to the first chord */
  path: { left: number; before: SplitState["path"] } | null;
}

/** For each chord, where the hands meet */
function middles(chords: Chord[]): number[] {
  let first = 0;
  let end = 0;
  return chords.map(({ t }) => {
    while (chords[first].t < t - AROUND_SECONDS) first++;
    while (end < chords.length && chords[end].t <= t + AROUND_SECONDS) end++;
    let low = Infinity;
    let high = -Infinity;
    for (let i = first; i < end; i++) {
      const { notes } = chords[i];
      low = Math.min(low, notes[0].midi);
      high = Math.max(high, notes[notes.length - 1].midi);
    }
    return MIDDLE * (1 - AROUND) + ((low + high) / 2) * AROUND;
  });
}

const sameKeys = (a: HandNote[], b: HandNote[]) =>
  a.length === b.length && a.every((n, i) => n.midi === b[i].midi);

/** How hard these notes are for a hand, coming from what it played last */
function handCost(mine: HandNote[], t: number, centre: number, last: Chord): number {
  const span = spanOf(mine);
  const gap = t - last.t;
  const moved = Math.abs(middleOf(mine) - centre);
  let cost = span > 9 ? 60 : span > 7.2 ? 19 : 0;
  cost += moved * MOVE + (Math.max(0, moved - 7) * JUMPED) / clamp(gap, 0.12, 1);
  if (mine.length > 1 && gap < DOUBLES_SECONDS && !sameKeys(mine, last.notes)) {
    const octave = mine.length === 2 && mine[1].midi - mine[0].midi === 12;
    const width = Math.max(0, span - 1.5) * (octave ? OCTAVE : 1);
    cost += DOUBLES * (1 - gap / DOUBLES_SECONDS) * width;
  }
  return cost;
}

const middleOf = (notes: HandNote[]) => (notes[0].midi + notes[notes.length - 1].midi) / 2;

function splitByPitch(notes: HandNote[]): Side[] {
  const chords = chordsOf(notes);
  const middle = middles(chords);
  const nothing: Chord = { t: -Infinity, notes: [] };
  let states: SplitState[] = [
    { cost: 0, centre: [45, 74], last: [nothing, nothing], recent: [], path: null },
  ];
  chords.forEach(({ t, notes: chord }, i) => {
    const next = new Map<string, SplitState>();
    for (const s of states) {
      const recent = s.recent.filter((r) => r.end > t + 0.05 || r.t > t - TAKEN_SECONDS);
      for (let left = 0; left <= chord.length; left++) {
        const parts = [chord.slice(0, left), chord.slice(left)] as const;
        const centre: [number, number] = [...s.centre];
        const last: [Chord, Chord] = [...s.last];
        let cost = s.cost;
        for (const side of [0, 1] as const) {
          const mine = parts[side];
          if (!mine.length) continue;
          cost += handCost(mine, t, centre[side], last[side]);
          centre[side] = middleOf(mine);
          last[side] = { t, notes: mine };
          for (const n of mine) {
            cost += Math.max(0, side ? middle[i] - n.midi : n.midi - middle[i]) * BEYOND;
            const others = recent.filter((r) => r.side !== side);
            if (others.some((r) => r.midi === n.midi && r.t > t - TAKEN_SECONDS)) cost += TAKEN;
            for (const r of others) {
              const crossed = side ? n.midi < r.midi : n.midi > r.midi;
              if (crossed && r.end > t + 0.05 && t - r.t < 6) cost += CROSSED;
            }
          }
        }
        if (parts[0].length && parts[1].length && spanOf(chord) < 6.5) cost += SHARED;
        const key = `${Math.round(centre[0])}|${Math.round(centre[1])}`;
        const known = next.get(key);
        if (known && known.cost <= cost) continue;
        const now = parts.flatMap((p, side) =>
          p.map((n) => ({ midi: n.midi, end: n.end, side: side as 0 | 1, t }))
        );
        const path = { left, before: s.path };
        next.set(key, { cost, centre, last, recent: [...recent, ...now], path });
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 40);
  });
  const sideOf = new Map<HandNote, Side>();
  let step = states[0].path;
  for (let i = chords.length - 1; i >= 0 && step; i--, step = step.before) {
    const { left } = step;
    chords[i].notes.forEach((n, j) => sideOf.set(n, j < left ? "left" : "right"));
  }
  return notes.map((n) => sideOf.get(n) ?? "right");
}

/** A key both hands play at once only needs one finger: the longer note's */
export function withoutDoubles(notes: HandNote[]): HandNote[] {
  const kept: HandNote[] = [];
  for (const n of notes) {
    let i = kept.length - 1;
    while (i >= 0 && n.start - kept[i].start <= TOGETHER && kept[i].midi !== n.midi) i--;
    if (i < 0 || n.start - kept[i].start > TOGETHER) kept.push(n);
    else if (n.end > kept[i].end) kept[i] = { ...kept[i], end: n.end };
  }
  return kept;
}

/**
 * For each chord, the key nearest to this hand that the other one plays or
 * holds while it sounds, if it's close (in white keys). `s`: 1 right, -1 left.
 */
export function nearestOthers(chords: Chord[], others: HandNote[], s: number): (number | null)[] {
  const longest = others.reduce((most, n) => Math.max(most, n.end - n.start), 0);
  let first = 0;
  return chords.map(({ t, notes }) => {
    while (first < others.length && others[first].start < t - longest - 0.2) first++;
    const until = Math.max(t + 0.3, ...notes.map((n) => n.end));
    const inner = Math.min(...notes.map((n) => keyCentre(n.midi) * s));
    let nearest: number | null = null;
    for (let i = first; i < others.length && others[i].start < until; i++) {
      if (others[i].end < t - 0.1) continue;
      const key = keyCentre(others[i].midi) * s;
      // Beyond this hand's own keys there's no making room
      if (key < inner && inner - key < 6 && (nearest === null || key > nearest)) nearest = key;
    }
    return nearest === null ? null : nearest * s;
  });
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

// One finger after another, in semitones from the lower-numbered finger to the
// higher, away from the thumb: the least and most a hand can do, does with ease,
// and has when relaxed (Parncutt et al., "An ergonomic model of keyboard
// fingering", 1997). Below zero: the thumb passes under, or a finger over it.
type Span = [minEasy: number, minRelaxed: number, maxRelaxed: number, maxEasy: number];
const SPANS: Record<string, Span> = {
  "12": [-3, 1, 5, 8],
  "13": [-2, 3, 7, 10],
  "14": [-1, 5, 9, 12],
  "15": [1, 7, 10, 13],
  "23": [1, 1, 2, 3],
  "24": [1, 3, 4, 5],
  "25": [2, 5, 6, 8],
  "34": [1, 1, 2, 2],
  "35": [1, 3, 4, 5],
  "45": [1, 1, 2, 3],
};

/** A note a finger plays; `at`: semitones away from the thumb's side */
interface Pressed {
  midi: number;
  at: number;
  finger: FingerNumber;
  end: number;
}

const spanOfPair = (a: Pressed, b: Pressed) =>
  a.finger < b.finger
    ? { span: SPANS[`${a.finger}${b.finger}`], d: b.at - a.at }
    : { span: SPANS[`${b.finger}${a.finger}`], d: a.at - b.at };

/** Beyond this a hand has to jump, whatever the fingers */
const JUMP = 13;

/** How hard it is to play `b` right after `a`, one note each */
function stepCost(a: Pressed, b: Pressed): number {
  const distance = Math.abs(b.at - a.at);
  if (distance === 0) return a.finger === b.finger ? 0 : 1;
  if (a.finger === b.finger) return distance > JUMP ? 4 : 16;
  const { span, d } = spanOfPair(a, b);
  const [minEasy, minRelaxed, maxRelaxed, maxEasy] = span;
  const thumb = a.finger === 1 || b.finger === 1;
  let cost = 0;
  if (d < 0 && thumb) {
    // Passing: easy between neighbours, on keys of a kind or under a black one;
    // an arpeggio's is wider, but still the way to go on in one direction
    const [under, other] = a.finger === 1 ? [a, b] : [b, a];
    const [low, high] = [isBlackKey(under.midi), isBlackKey(other.midi)];
    cost += 3 + Math.max(0, -d - 2) * 1.5 + Math.max(0, -d - 5) * 2;
    cost += low && !high ? 10 : low === high ? 4 : 0;
    if (a.finger + b.finger === 6) cost += 8; // the little finger
  } else {
    // A hand closes up without effort; opening it is what tires
    const perSemitone = thumb ? 1 : 2;
    if (d < minRelaxed) cost += (minRelaxed - d) * perSemitone * 0.05;
    if (d > maxRelaxed) cost += (d - maxRelaxed) * perSemitone * 1.6;
    if (d < minEasy) cost += (minEasy - d) * 2;
    if (d > maxEasy) cost += (d - maxEasy) * 2;
    if (d < 0) cost += 6; // fingers climbing over each other
  }
  // 3 and 4 share a tendon, more so with the 4 up on a black key
  const [low, high] = a.finger < b.finger ? [a, b] : [b, a];
  if (low.finger === 3 && high.finger === 4) {
    cost += 0.5;
    if (isBlackKey(high.midi) && !isBlackKey(low.midi)) cost += 1;
  }
  return Math.min(cost, 14);
}

/** What three notes in a row add: the hand changing its place, between the first and the last */
function placeCost(a: Pressed, b: Pressed, c: Pressed): number {
  if (a.at === c.at) return a.finger === c.finger ? 0 : 1;
  if (a.finger === c.finger) return Math.abs(c.at - a.at) > JUMP ? 1 : 2;
  const { span, d } = spanOfPair(a, c);
  const over = Math.max(0, span[0] - d, d - span[3]);
  if (!over) return 0;
  const between = (b.at - a.at) * (c.at - b.at) > 0;
  return (b.finger === 1 && between ? 1.5 : 0.6) + Math.min(over, 6) * 0.25;
}

/** A lone note far from the rest is for the finger on its side: 5 for a deep bass */
function leapCost(alone: Pressed[], rest: Pressed[]): number {
  if (alone.length !== 1) return 0;
  const [{ at, finger }] = alone;
  if (at - rest[rest.length - 1].at >= 10) return (5 - finger) * 0.35;
  if (rest[0].at - at >= 10) return (finger - 1) * 0.35;
  return 0;
}

interface FingerState {
  cost: number;
  t: number;
  /** Where the hand sits */
  base: number;
  now: Pressed[];
  /** The chord before, if the hand came straight from it */
  last: Pressed[];
  /** Still down from earlier chords */
  held: Pressed[];
  before: FingerState | null;
}

/** Kept after each chord: more make no difference */
const BEAM = 60;
/**
 * Between the costs above and those of a chord. The weights here were fitted to
 * half of the textbook fingerings in Exercises, and checked on the other half.
 */
const STEP = 0.4;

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
  const inOrder = (c: Chord) => (dir > 0 ? c.notes : [...c.notes].reverse()).slice(0, 5);
  let states: FingerState[] = [];
  chords.forEach((chord, ci) => {
    const { t } = chord;
    const notes = inOrder(chord);
    const keys = notes.map((n) => keyCentre(n.midi) * dir);
    // The thumb avoids black keys, unless nearly everything around is black
    const around = chords.slice(Math.max(0, ci - 4), ci + 5).flatMap((c) => c.notes);
    const black = around.filter((n) => isBlackKey(n.midi)).length / around.length;
    const shy = clamp((0.95 - black) * 1.6, 0.05, 1);
    const other = others[ci];

    const options = fingerSets(notes.length).map((fingers) => {
      let own = awkwardness(keys, fingers);
      fingers.forEach((f, i) => {
        if (notes[i].finger && notes[i].finger !== f) own += OTHER_FINGER;
        if (isBlackKey(notes[i].midi)) own += (f === 1 ? 1 : f === 5 ? 0.4 : 0) * shy;
        if (f === 4) own += 0.4;
        if (f === 5 && notes.length === 1) own += 0.3;
      });
      // Close to the other hand, the thumb's side of this one has to be free
      if (other !== null && other !== undefined) {
        const room = keys[0] - other * dir;
        own += Math.max(0, fingers[0] - 1 - Math.max(0, room - 0.5)) * 1.6;
      }
      const base =
        fingers.reduce<number>((sum, f, i) => sum + keys[i] + (f === 1 ? 0.2 : 0) - f, 0) /
        fingers.length;
      const now = fingers.map((finger, i) => ({
        midi: notes[i].midi,
        at: notes[i].midi * dir,
        finger,
        end: notes[i].end,
      }));
      return { own, base, now };
    });

    const next = new Map<string, FingerState>();
    for (const { own, base, now } of options) {
      for (const s of states.length ? states : [null]) {
        let cost = own + (s?.cost ?? 0);
        let last: Pressed[] = [];
        const held: Pressed[] = [];
        if (s) {
          const gap = t - s.t;
          const moved = Math.abs(base - s.base);
          cost += leapCost(now, s.now) + leapCost(s.now, now);
          const single = now.length === 1 && s.now.length === 1;
          // In white keys per second: a quick octave is a stretch, not a leap
          cost += clamp(Math.max(0, moved - 1) / gap - 14, 0, 60) * 0.12;
          // After a rest the hand is free to go anywhere
          const rest = t - Math.max(...s.now.map((n) => n.end));
          const ease = rest > 0.35 ? 0.3 : 1;
          if (single) {
            cost += stepCost(s.now[0], now[0]) * STEP * ease;
            if (s.last.length === 1) cost += placeCost(s.last[0], s.now[0], now[0]) * STEP * ease;
          } else {
            cost += (Math.min(moved, 6) * 0.55) / clamp(gap, 0.25, 1.5);
            for (const n of now)
              for (const p of s.now) {
                if (n.at === p.at) {
                  // A chord played again keeps its fingers; its notes in another one needn't
                  if (n.finger !== p.finger) cost += now.length === s.now.length ? 0.1 : 0.6;
                } else if (n.finger === p.finger && gap < 0.8 && Math.abs(n.at - p.at) < 5)
                  cost += now.length > 1 && s.now.length > 1 ? 0.1 : 1.2;
              }
          }
          if (ease === 1) last = s.now;

          // Keys still down keep their finger, if the hand can stay there
          for (const h of [...s.held, ...s.now]) {
            if (h.end <= t + HELD || now.some((n) => n.at === h.at)) continue;
            let trouble = 0;
            for (const n of now) {
              if (n.finger === h.finger) trouble += 6;
              else {
                const { span, d } = spanOfPair(h, n);
                if (d <= 0) trouble += 6;
                else trouble += Math.max(0, d - span[3] - 1) * 1.5;
              }
            }
            // Letting go costs no more than this: the pedal may hold it
            if (trouble < 5) held.push(h);
            cost += Math.min(trouble, 5);
          }
        }
        const key = [now, last, held].map((l) => l.map((n) => n.finger).join("")).join("|");
        const known = next.get(key);
        if (known && known.cost <= cost) continue;
        next.set(key, { cost, t, base, now, last, held, before: s });
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, BEAM);
  });

  const result: (FingerNumber | null)[][] = new Array(chords.length);
  let state: FingerState | null = states[0] ?? null;
  for (let i = chords.length - 1; i >= 0 && state; i--, state = state.before) {
    const notes = inOrder(chords[i]);
    const { now } = state;
    result[i] = chords[i].notes.map((n) => {
      const j = notes.indexOf(n);
      return j < 0 ? null : now[j].finger;
    });
  }
  return result;
}
