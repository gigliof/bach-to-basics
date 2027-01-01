/** Where one hand rests for each chord of a song, and when each key goes down and comes up */
import { isBlackKey } from "@bach-to-basics/shared";
import { Vector3 } from "three";
import { HELD, assignFingers, awkwardness, fingerSets, nearestOthers } from "./assign";
import { chordsOf, type HandNote } from "./chords";
import { KEY, keyCentre } from "./geometry";
import { type FingerNumber, type Hand } from "./kinematics";
import {
  MISSED,
  PRESS,
  THUMB_BLACK_Z,
  WHITE_Z,
  between,
  holding,
  landing,
  placeWrist,
  wristMatrix,
  type Aim,
  type Wrist,
} from "./wrist";

/** A note with its finger and the moments its key goes down and comes up */
export interface PlayedNote extends HandNote {
  finger: FingerNumber;
  target: Vector3;
  down: number;
  up: number;
  /** When the thumb passes under the hand (or a finger over the thumb) for this note: the start */
  pass?: number;
}

/** A place where the hand rests to play */
export interface Stop {
  t: number;
  wrist: Wrist;
  notes: PlayedNote[];
  /** The next one is so close that the hand glides there without leaving the keys */
  near: boolean;
  /** Near a passing of the thumb: the notes are tied together, also in a wide arpeggio */
  inRun: boolean;
  /** The key before is held until this one is down */
  tied?: boolean;
  /** ... and reached by passing the thumb */
  passed?: boolean;
  /** After passing the thumb, where the hand opens again over the keys that follow */
  opened?: Wrist;
  /** Points on the way to the next one where the finger that stays down still reaches its key */
  via?: Wrist[];
  /** When it gets here, and when it sets off for the next one */
  arrive: number;
  leave: number;
  /** Distance to the next one */
  distance: number;
  /** How much the hand plays along with these notes (0 to 1) */
  ease: number;
}

const newStop = (t: number, wrist: Wrist, notes: PlayedNote[], inRun: boolean): Stop => ({
  t,
  wrist,
  notes,
  inRun,
  near: false,
  arrive: t,
  leave: Infinity,
  distance: 0,
  // Not where the thumb passes: there the hand has no room
  ease: inRun ? 0 : 1,
});

/** The most two notes of a rolled chord are apart */
const ROLL = 0.13;

/** Faster than this from chord to chord (metres per second), a leap looks frantic */
const HURRY = 1.2;
/** The most a key may go down before or after its sound to help a leap (seconds) */
const BORROW = 0.04;

/** Steps on the way of a hand that keeps a key down while it moves */
const WAY = 8;
/** Up to here the hand glides from one place to the next (metres) */
const NEAR = 0.045;
/** ... and up to here while the key before is still held */
const NEAR_TIED = 0.1;

/** The first stop later than `t` */
export function after(stops: Stop[], t: number): number {
  let lo = 0;
  let hi = stops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid]!.t > t) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Two single notes, the first held until the second, more or less, by another finger */
function tied(a: PlayedNote[], b: PlayedNote[]): boolean {
  if (a.length !== 1 || b.length !== 1) return false;
  const [n, m] = [a[0], b[0]];
  return (
    n!.finger !== m!.finger && n!.end >= m!.start - Math.max(0.06, (m!.start - n!.start) * 0.3)
  );
}

/** Whether one goes to the other by passing the thumb under, or a finger over the thumb */
function passes(a: PlayedNote[], b: PlayedNote[], s: number): boolean {
  if (!tied(a, b)) return false;
  const [n, m] = [a[0], b[0]];
  return (
    (n!.finger === 1 || m!.finger === 1) && (m!.midi - n!.midi) * s * (m!.finger - n!.finger) < 0
  );
}

/**
 * Where the hand goes and when, and which finger plays what: its stops over a
 * whole song. `centre`: the middle of the music, in metres. `notes` sorted by
 * start, not empty.
 */
export function planStops(
  hand: Hand,
  notes: HandNote[],
  centre: number,
  others: HandNote[]
): Stop[] {
  const s = hand.side === "right" ? 1 : -1;
  const chords = chordsOf(notes);
  const neighbours = nearestOthers(chords, others, s);
  const fingers = assignFingers(chords, hand.side, neighbours);
  /** Where the free fingers of a chord have to stop, in metres */
  const wallOf = (i: number) => (neighbours[i] === null ? null : neighbours[i]! * KEY);

  // ── Which finger lands where, chord by chord ──────────────────────────────
  const played: PlayedNote[][] = chords.map((c, i) => {
    const near = chords.slice(Math.max(0, i - 6), i + 7).filter((o) => Math.abs(o.t - c.t) < 0.45);
    const amongBlack = near.some((o) => o.notes.some((n) => isBlackKey(n.midi)));
    return c.notes.flatMap((n, j) => {
      const f = fingers[i]![j];
      if (!f) return [];
      const target = landing(n.midi, f, amongBlack);
      return [{ ...n, finger: f, target, down: n.start, up: n.end }];
    });
  });

  /** Chords near a passing of the thumb: there the hand keeps its position between passes */
  const inRun = played.map(() => false);
  played.forEach((now, i) => {
    if (i > 0 && passes(played[i - 1]!, now, s)) inRun.fill(true, Math.max(0, i - 4), i + 4);
  });
  // On a black key, the thumb stays near its end, so the others fit behind it
  played.forEach((now, i) => {
    if (inRun[i] && now.length === 1 && now[0]!.finger === 1 && isBlackKey(now[0]!.midi))
      now[0]!.target.z = THUMB_BLACK_Z;
  });

  /** Where the hand would sit for a note, in white keys */
  const seat = (n: PlayedNote) => keyCentre(n.midi) * s - n.finger;
  /** Joined to the next chord, also when it's slow: the hand stays over both */
  const joined = played.map((now, i) => {
    const next = played[i + 1];
    return !!next && tied(now, next) && now[0]!.end < next[0]!.start + HELD;
  });
  /** Whether the hand keeps its position from one chord to the other */
  const sameHold = (i: number, j: number) =>
    inRun[i] || joined.slice(Math.min(i, j), Math.max(i, j)).every(Boolean);
  const aimsFor = (i: number, now: PlayedNote[]): Aim[] => {
    const aims: Aim[] = now.map((n) => ({ finger: n.finger, at: n.target, weight: 1 }));
    const here = now.reduce((sum, n) => sum + seat(n), 0) / now.length;
    // Keys still held from before, if this hand can keep them
    for (let j = i - 1; j >= Math.max(0, i - 4); j--)
      for (const n of played[j]!)
        if (
          n.end > chords[i]!.t + HELD &&
          !aims.some((a) => a.finger === n.finger) &&
          now.every((o) => Math.abs(keyCentre(o.midi) - keyCentre(n.midi)) < 7) &&
          now.every((o) => (keyCentre(o.midi) - keyCentre(n.midi)) * s * (o.finger - n.finger) > 0)
        )
          aims.push({ finger: n.finger, at: n.target, weight: 0.9 });
    // Free fingers get ready for the keys that come soon or were just played
    const around: PlayedNote[][] = [];
    const soon = (j: number) =>
      Math.abs(chords[j]!.t - chords[i]!.t) < (sameHold(i, j) && Math.abs(j - i) <= 3 ? 2.5 : 0.45);
    for (let j = i - 1; j >= 0 && soon(j); j--) around.push(played[j]!);
    for (let j = i + 1; j < chords.length && soon(j); j++) around.push(played[j]!);
    const away = (p: PlayedNote[]) => Math.abs(p[0]!.start - chords[i]!.t);
    for (const n of around.sort((a, b) => away(a) - away(b)).flat())
      if (!aims.some((a) => a.finger === n.finger) && Math.abs(seat(n) - here) < 1.6)
        aims.push({ finger: n.finger, at: n.target, weight: 0.4 });
    return aims;
  };

  const stops: Stop[] = [];
  const addStop = (t: number, wrist: Wrist, now: PlayedNote[], run = false) => {
    for (const n of now) n.down = t;
    stops.push(newStop(t, wrist, now, run));
  };
  chords.forEach((c, i) => {
    let now = played[i];
    let best = placeWrist(hand, aimsFor(i, now!), centre, wallOf(i));
    if (best.miss > MISSED) {
      // These fingers can't all get there: maybe others can, without contortion
      const inOrder = s > 0 ? now : [...now!].reverse();
      const at = inOrder!.map((n) => keyCentre(n.midi) * s);
      const sets = fingerSets(inOrder!.length)
        .map((set) => ({ set, awkward: awkwardness(at, set) }))
        .filter((o) => o.awkward < 8)
        .sort((a, b) => a.awkward - b.awkward);
      for (const { set } of sets) {
        const other = inOrder!.map((n, j) => ({
          ...n,
          finger: set[j]!,
          target: landing(n.midi, set[j]!, n.target.z !== WHITE_Z[n.finger]),
        }));
        const tried = placeWrist(hand, aimsFor(i, other), centre, wallOf(i));
        if (tried.miss < best.miss - 0.001) {
          best = tried;
          now = s > 0 ? other : other.reverse();
        }
        if (best.miss <= MISSED) break;
      }
      played[i] = now!;
    }
    if (best.miss <= MISSED || now!.length < 2) {
      addStop(c.t, best.wrist, now!, inRun[i]);
      return;
    }
    // Wider than the hand: rolled from the bottom note up, as pianists do. The
    // hand turns over the notes in the middle, and the first ones let go.
    const before = c.t - (chords[i - 1]?.t ?? -9);
    const after = (chords[i + 1]?.t ?? Infinity) - c.t;
    const spread = Math.min(ROLL, before * 0.35, after * 0.35);
    const low = now!.length > 2 ? now!.slice(0, -1) : now!.slice(0, 1);
    const top = now!.slice(-1);
    const pivot = now!.length > 2 ? now!.slice(1) : top;
    addStop(c.t - spread * 0.4, placeWrist(hand, aimsFor(i, low), centre, wallOf(i)).wrist, low);
    addStop(c.t + spread * 0.6, placeWrist(hand, aimsFor(i, pivot), centre, wallOf(i)).wrist, top);
  });

  // ── Passing the thumb: the hand turns over the key it holds ───────────────
  // The same for a wide step of an arpeggio, where it opens to hold both keys
  const stretch = (a: PlayedNote[], b: PlayedNote[], to: Wrist) => {
    if (!tied(a, b)) return false;
    const { finger, target } = a[0]!;
    const down = target.clone().setY(target.y - PRESS);
    return hand.miss(wristMatrix(to).invert(), finger, down) > MISSED;
  };
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i], stops[i + 1]];
    const crossing = passes(a!.notes, b!.notes, s);
    if (!crossing && !(a!.inRun && b!.inRun && stretch(a!.notes, b!.notes, b!.wrist))) continue;
    const held = stops.slice(Math.max(0, i - 4), i).flatMap((o) => o.notes);
    if (held.some((n) => n.end > b!.t + HELD)) continue;
    const both = [...a!.notes, ...b!.notes];
    const aims = both.map((n) => ({ finger: n.finger, at: n.target, weight: 1 }));
    let pivot = placeWrist(hand, aims, centre);
    for (const yaw of [0.35, -0.35, 0.15, -0.15]) {
      if (pivot.miss <= MISSED) break;
      const x = (a!.wrist.x + b!.wrist.x) / 2;
      const tried = placeWrist(hand, aims, centre, null, { x, yaw, z: 0.075 });
      if (tried.miss < pivot.miss) pivot = tried;
    }
    if (pivot.miss > MISSED) continue;
    const open = b!.wrist;
    b!.wrist = pivot.wrist;
    b!.tied = true;
    b!.passed = crossing;
    const next = stops[i + 2];
    // Straight on when the next note is another one like this
    if (
      next &&
      (passes(b!.notes, next.notes, s) || (next.inRun && stretch(b!.notes, next.notes, next.wrist)))
    )
      continue;
    b!.opened = open;
    const t = b!.t + Math.min(0.35, (next ? next.t - b!.t : Infinity) * 0.6);
    stops.splice(i + 2, 0, newStop(t, open, [], b!.inRun));
    i++;
  }

  // ── A leap with hardly any time gets a little from both ends ──────────────
  stops.forEach((a, i) => {
    const b = stops[i + 1];
    if (!b) return;
    const distance = Math.hypot(b.wrist.x - a.wrist.x, b.wrist.z - a.wrist.z);
    const short = distance / HURRY - (b.t - a.t);
    if (distance < 0.1 || short <= 0) return;
    const sooner = Math.min(BORROW, short / 2, (a.t - (stops[i - 1]?.t ?? -9)) * 0.25);
    const later = Math.min(BORROW, short / 2, ((stops[i + 2]?.t ?? Infinity) - b.t) * 0.25);
    a.t -= sooner;
    b.t += later;
    for (const n of a.notes) n.down = a.t;
    for (const n of b.notes) n.down = b.t;
  });
  for (const stop of stops) stop.arrive = stop.t;

  // ── The way from stop to stop, arriving just before the chord sounds ──────
  stops.forEach((a, i) => {
    const b = stops[i + 1];
    if (!b) return;
    const gap = b.t - a.t;
    a.distance = Math.hypot(b.wrist.x - a.wrist.x, b.wrist.z - a.wrist.z);
    if (b.tied || a.opened) {
      a.near = true;
      a.leave = b.tied
        ? Math.max(a.arrive + 0.01, b.t - Math.min(gap * 0.75, 0.4))
        : a.t + Math.min(0.03, gap * 0.15);
      b.arrive = Math.max(b.t - (b.tied ? 0.01 : 0), a.leave + 0.01);
      let last = a.wrist;
      a.via = [];
      for (let left = WAY; left > 1; left--)
        a.via.push((last = holding(hand, between(last, b.wrist, 1 / left), a.notes)));
      return;
    }
    a.near = a.distance < (a.inRun || tied(a.notes, b.notes) ? NEAR_TIED : NEAR);
    // A long leap sets off sooner, so it doesn't look rushed
    const travel = a.near
      ? Math.min(gap * 0.8, 0.34 + a.distance * 1.2)
      : Math.min(gap * 0.85, 0.34 + a.distance * 1.3);
    b.arrive = b.t - (a.near ? -0.05 : Math.min(0.04, gap * 0.1));
    // ... but only once the keys here are really down
    a.leave = Math.max(
      b.arrive - travel,
      a.arrive + 0.01,
      a.near ? 0 : a.t + Math.min(0.07, gap * 0.4)
    );
    b.arrive = Math.max(b.arrive, a.leave + 0.01);
  });

  // ── When each key comes up ────────────────────────────────────────────────
  stops.forEach((a, i) => {
    for (const n of a.notes) {
      let up = n.end;
      for (let j = i + 1; j < stops.length && stops[j]!.t < n.end + 0.3; j++) {
        const b = stops[j]!;
        if (!b.notes.length) continue;
        // The key is played again, or the finger is needed elsewhere
        if (b.notes.some((o) => o.midi === n.midi || o.finger === n.finger))
          up = Math.min(up, b.t - Math.min(0.16, (b.t - n.down) * 0.4));
        if (!stops[j - 1]!.near) {
          up = Math.min(up, stops[j - 1]!.leave + 0.02);
          break;
        }
        if (Math.abs(b.wrist.x - (a.opened ?? a.wrist).x) > 0.05) {
          up = Math.min(up, b.t);
          break;
        }
      }
      n.up = Math.max(n.down + 0.08, up);
    }
  });
  stops.forEach((b, i) => {
    if (!b.passed) return;
    for (const n of b.notes) {
      const before = stops.slice(Math.max(0, i - 8), i).flatMap((o) => o.notes);
      const free = Math.max(-9, ...before.filter((o) => o.finger === n.finger).map((o) => o.up));
      n.pass = Math.min(b.t - 0.1, Math.max(b.t - 0.42, free + 0.03));
    }
  });
  return stops;
}
