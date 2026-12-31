/**
 * How one hand moves over a song: where the wrist rests for each chord, the
 * way between those places, and when each finger goes down and lets go.
 */
import { isBlackKey } from "@bach-to-basics/shared";
import { Euler, Matrix4, Vector3 } from "three";
import { HELD, assignFingers, awkwardness, fingerSets, nearestOthers } from "./assign";
import { chordsOf, type HandNote } from "./chords";
import { BLACK_HEIGHT, DIP, KEY, clamp, keyCentre, keyX, smooth } from "./geometry";
import {
  FINGERS,
  PAD,
  perFinger,
  type FingerNumber,
  type Hand,
  type PerFinger,
} from "./kinematics";

/** Place and tilt of the wrist (metres, radians) */
export interface Wrist {
  x: number;
  z: number;
  y: number;
  yaw: number;
  roll: number;
  pitch: number;
}
export const WRIST_KEYS = ["x", "z", "y", "yaw", "roll", "pitch"] as const;
/** As far as a wrist turns while playing (radians) */
const LIMITS: Partial<Wrist> = { yaw: 0.5, roll: 0.32, pitch: 0.42 };
const STEP: Wrist = { x: 0.01, z: 0.01, y: 0.008, yaw: 0.08, roll: 0.06, pitch: 0.06 };

function between(a: Wrist, b: Wrist, u: number): Wrist {
  const w = { ...a };
  for (const k of WRIST_KEYS) w[k] += (b[k] - a[k]) * u;
  return w;
}

const euler = new Euler();
export function wristMatrix(w: Wrist, out = new Matrix4()): Matrix4 {
  euler.set(w.pitch, w.yaw, w.roll, "YXZ");
  return out.makeRotationFromEuler(euler).setPosition(w.x, w.y, w.z);
}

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
interface Stop {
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

/** Where along a white key each finger lands: the thumb and little finger nearer the edge */
const WHITE_Z: PerFinger<number> = { 1: -0.02, 2: -0.038, 3: -0.044, 4: -0.04, 5: -0.028 };
/** ... and the thumb on a black key when the others pass over it */
const THUMB_BLACK_Z = -0.056;
/** How far the fingertip follows the key, at the point where it lands */
const PRESS = DIP * 0.62;
/** A fingertip this far from its key looks like it isn't playing it */
const MISSED = 0.0025;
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

/** `amongBlack`: with black keys around, the hand plays further in */
function landing(midi: number, f: FingerNumber, amongBlack: boolean): Vector3 {
  const black = isBlackKey(midi);
  return new Vector3(
    keyX(midi),
    PAD + (black ? BLACK_HEIGHT : 0),
    black ? -0.064 - (f === 3 ? 0.006 : 0) : WHITE_Z[f] - (amongBlack ? 0.01 : 0)
  );
}

interface Aim {
  finger: FingerNumber;
  at: Vector3;
  /** 1 for a key it must press, less for one that only comes soon */
  weight: number;
}

/** Try small steps in every direction until nothing gets better */
function descend(w: Wrist, cost: (w: Wrist) => number, rounds: number, finest: number) {
  let best = cost(w);
  let scale = 1;
  for (let i = 0; i < rounds && scale > finest; i++) {
    let moved = false;
    for (const k of WRIST_KEYS) {
      for (const dir of [1, -1]) {
        const before = w[k];
        const value = before + dir * STEP[k] * scale;
        if (Math.abs(value) > (LIMITS[k] ?? Infinity)) continue;
        w[k] = value;
        const c = cost(w);
        if (c < best - 1e-5) {
          best = c;
          moved = true;
        } else w[k] = before;
      }
    }
    if (!moved) scale /= 2;
  }
}

/** Where the wrist goes so the fingers reach their keys comfortably */
function placeWrist(
  hand: Hand,
  aims: Aim[],
  centre: number,
  /** A key the other hand is on: the free fingers stay on this side of it */
  wall: number | null = null,
  start: Partial<Wrist> = {}
): { wrist: Wrist; miss: number } {
  const s = hand.side === "right" ? 1 : -1;
  const total = aims.reduce((sum, a) => sum + a.weight, 0);
  const x0 =
    aims.reduce((sum, a) => sum + (a.at.x - hand.restTips[a.finger].x) * a.weight, 0) / total;
  // Far from the middle of the piano, the arm comes in at an angle
  const yaw0 = clamp((x0 - centre) * -0.45 + s * 0.08, -0.26, 0.26);
  const v = new Vector3();
  const m = new Matrix4();
  const inverse = new Matrix4();
  const free = wall === null ? [] : FINGERS.filter((f) => !aims.some((a) => a.finger === f));
  const strain = (w: Wrist) => {
    inverse.copy(wristMatrix(w, m)).invert();
    let c =
      ((w.yaw - yaw0) / 0.2) ** 2 * 0.6 +
      (w.roll / 0.15) ** 2 * 0.4 +
      ((w.pitch - 0.14) / 0.12) ** 2 * 0.4 +
      ((w.y - 0.044) / 0.012) ** 2 * 0.4 +
      ((w.z - 0.092) / 0.03) ** 2 * 0.15;
    for (const { finger, at, weight } of aims) {
      const { from, length, dir } = hand.reach[finger];
      v.copy(at).applyMatrix4(inverse).sub(from);
      const stretched = v.length() / length;
      let own = ((stretched - (finger === 1 ? 0.95 : 0.88)) / 0.07) ** 2 * 0.5;
      if (stretched > 0.97) own += ((stretched - 0.97) / 0.01) ** 2 * 3;
      if (finger === 1) own += (v.angleTo(dir) / 0.35) ** 2 * 0.6;
      else {
        const aside = Math.atan2(v.x, -v.z) - Math.atan2(dir.x, -dir.z);
        own += (aside / 0.16) ** 2 * 0.5 + Math.max(0, Math.abs(aside) - 0.4) * 40;
      }
      c += own * weight;
    }
    for (const f of free) {
      const over = 0.016 - (v.copy(hand.restTips[f]).applyMatrix4(m).x - wall!) * s;
      if (over > 0) c += (over / 0.012) ** 2 * 0.8;
    }
    return c;
  };
  const wrist: Wrist = { x: x0, z: 0.092, y: 0.044, yaw: yaw0, roll: 0, pitch: 0.14, ...start };
  descend(wrist, strain, 60, 0.02);

  // Then check with the real joints, key down, and correct what's still off
  const pressed = aims
    .filter((a) => a.weight === 1)
    .map((a) => ({ finger: a.finger, at: a.at.clone().setY(a.at.y - PRESS) }));
  const off = (w: Wrist) => {
    inverse.copy(wristMatrix(w, m)).invert();
    return pressed.map((a) => hand.miss(inverse, a.finger, a.at));
  };
  const penalty = (w: Wrist) =>
    off(w).reduce((sum, miss) => sum + Math.max(0, miss - 0.001) ** 2, 0) * 1e6;
  if (penalty(wrist) > 2) descend(wrist, (w) => penalty(w) * 3 + strain(w) * 0.15, 40, 0.05);
  return { wrist, miss: Math.max(...off(wrist)) };
}

/** `wrist`, moved as little as it takes for these notes' fingers to stay on their keys */
function holding(hand: Hand, wrist: Wrist, notes: PlayedNote[]): Wrist {
  const w = { ...wrist };
  const m = new Matrix4();
  const goals = notes.map((n) => ({
    finger: n.finger,
    at: n.target.clone().setY(n.target.y - PRESS),
  }));
  const cost = () => {
    const inverse = wristMatrix(w, m).invert();
    const off = goals.reduce(
      (sum, g) => sum + Math.max(0, hand.miss(inverse, g.finger, g.at) - 0.0005) ** 2,
      0
    );
    return (
      off * 1e6 + WRIST_KEYS.reduce((sum, k) => sum + ((w[k] - wrist[k]) / STEP[k]) ** 2, 0) * 0.02
    );
  };
  descend(w, cost, 40, 0.05);
  return w;
}

/** Up and down again as `u` goes from 0 to 1 */
const bump = (u: number) => Math.sin(Math.PI * clamp(u, 0, 1));

/** How long the hand goes on turning after a note (seconds) */
const SETTLE = 0.75;

/**
 * The hand plays along with its fingers: it rises a little before each note,
 * goes into the key with it and leans to the finger that plays. Added to `w`.
 */
function gesture(w: Wrist, stops: Stop[], t: number, s: number) {
  let push = 0;
  let rise = 0;
  let lean = 0;
  for (let i = after(stops, t - SETTLE); i < stops.length && stops[i].t < t + 0.26; i++) {
    const { t: at, notes, ease } = stops[i];
    if (!notes.length || !ease) continue;
    const d = t - at;
    push = Math.max(push, ease * (d < 0 ? smooth((d + 0.09) / 0.09) : 1 - smooth(d / 0.32)));
    rise = Math.max(rise, ease * bump((d + 0.26) / 0.24));
    const side = notes.reduce((sum, n) => sum + n.finger - 3, 0) / notes.length;
    lean += ((ease * side * s) / 2) * (d < 0 ? smooth((d + 0.2) / 0.2) : 1 - smooth(d / SETTLE));
  }
  rise *= 1 - push;
  lean = clamp(lean, -1, 1);
  w.y += 0.005 * rise - 0.003 * push;
  w.z -= 0.003 * push;
  w.pitch += 0.05 * rise;
  w.x += 0.003 * lean;
  w.yaw -= 0.1 * lean;
  w.roll -= 0.07 * lean;
}

/** The first stop later than `t` */
function after(stops: Stop[], t: number): number {
  let lo = 0;
  let hi = stops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid].t > t) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** How far down a note's key is at `t` (0 to 1) */
export const keyTravel = (n: { down: number; up: number }, t: number) =>
  smooth((t - n.down + 0.045) / 0.065) * (1 - smooth((t - n.up + 0.02) / 0.1));

/** One hand at one moment */
export interface HandPose {
  wrist: Wrist;
  root: Matrix4;
  tips: PerFinger<Vector3>;
  /** How far down each finger is pressing (0 to 1) */
  press: PerFinger<number>;
}

export interface HandMotion {
  notes: PlayedNote[];
  /** Extra sideways shift of the hand, set when it makes room for the other */
  shift: (t: number) => number;
  at(t: number): HandPose;
}

/** Two single notes, the first held until the second, more or less, by another finger */
function tied(a: PlayedNote[], b: PlayedNote[]): boolean {
  if (a.length !== 1 || b.length !== 1) return false;
  const [n, m] = [a[0], b[0]];
  return n.finger !== m.finger && n.end >= m.start - Math.max(0.06, (m.start - n.start) * 0.3);
}

/** Whether one goes to the other by passing the thumb under, or a finger over the thumb */
function passes(a: PlayedNote[], b: PlayedNote[], s: number): boolean {
  if (!tied(a, b)) return false;
  const [n, m] = [a[0], b[0]];
  return (n.finger === 1 || m.finger === 1) && (m.midi - n.midi) * s * (m.finger - n.finger) < 0;
}

/** `centre`: the middle of the music, in metres. `notes` sorted by start, not empty. */
export function planMotion(
  hand: Hand,
  notes: HandNote[],
  centre: number,
  others: HandNote[] = []
): HandMotion {
  const s = hand.side === "right" ? 1 : -1;
  const chords = chordsOf(notes);
  const neighbours = nearestOthers(chords, others, s);
  const fingers = assignFingers(chords, hand.side, neighbours);
  /** Where the free fingers of a chord have to stop, in metres */
  const wallOf = (i: number) => (neighbours[i] === null ? null : neighbours[i] * KEY);

  // ── Which finger lands where, chord by chord ──────────────────────────────
  const played: PlayedNote[][] = chords.map((c, i) => {
    const near = chords.slice(Math.max(0, i - 6), i + 7).filter((o) => Math.abs(o.t - c.t) < 0.45);
    const amongBlack = near.some((o) => o.notes.some((n) => isBlackKey(n.midi)));
    return c.notes.flatMap((n, j) => {
      const f = fingers[i][j];
      if (!f) return [];
      const target = landing(n.midi, f, amongBlack);
      return [{ ...n, finger: f, target, down: n.start, up: n.end }];
    });
  });

  /** Chords near a passing of the thumb: there the hand keeps its position between passes */
  const inRun = played.map(() => false);
  played.forEach((now, i) => {
    if (i > 0 && passes(played[i - 1], now, s)) inRun.fill(true, Math.max(0, i - 4), i + 4);
  });
  // On a black key, the thumb stays near its end, so the others fit behind it
  played.forEach((now, i) => {
    if (inRun[i] && now.length === 1 && now[0].finger === 1 && isBlackKey(now[0].midi))
      now[0].target.z = THUMB_BLACK_Z;
  });

  /** Where the hand would sit for a note, in white keys */
  const seat = (n: PlayedNote) => keyCentre(n.midi) * s - n.finger;
  const aimsFor = (i: number, now: PlayedNote[]): Aim[] => {
    const aims: Aim[] = now.map((n) => ({ finger: n.finger, at: n.target, weight: 1 }));
    const here = now.reduce((sum, n) => sum + seat(n), 0) / now.length;
    // Keys still held from before, if this hand can keep them
    for (let j = i - 1; j >= Math.max(0, i - 4); j--)
      for (const n of played[j])
        if (
          n.end > chords[i].t + HELD &&
          !aims.some((a) => a.finger === n.finger) &&
          now.every((o) => Math.abs(keyCentre(o.midi) - keyCentre(n.midi)) < 7) &&
          now.every((o) => (keyCentre(o.midi) - keyCentre(n.midi)) * s * (o.finger - n.finger) > 0)
        )
          aims.push({ finger: n.finger, at: n.target, weight: 0.9 });
    // Free fingers get ready for the keys that come soon or were just played
    const around: PlayedNote[][] = [];
    const soon = (j: number) =>
      Math.abs(chords[j].t - chords[i].t) < (inRun[i] && Math.abs(j - i) <= 3 ? 2.5 : 0.45);
    for (let j = i - 1; j >= 0 && soon(j); j--) around.push(played[j]);
    for (let j = i + 1; j < chords.length && soon(j); j++) around.push(played[j]);
    const away = (p: PlayedNote[]) => Math.abs(p[0].start - chords[i].t);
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
    let best = placeWrist(hand, aimsFor(i, now), centre, wallOf(i));
    if (best.miss > MISSED) {
      // These fingers can't all get there: maybe others can, without contortion
      const inOrder = s > 0 ? now : [...now].reverse();
      const at = inOrder.map((n) => keyCentre(n.midi) * s);
      const sets = fingerSets(inOrder.length)
        .map((set) => ({ set, awkward: awkwardness(at, set) }))
        .filter((o) => o.awkward < 8)
        .sort((a, b) => a.awkward - b.awkward);
      for (const { set } of sets) {
        const other = inOrder.map((n, j) => ({
          ...n,
          finger: set[j],
          target: landing(n.midi, set[j], n.target.z !== WHITE_Z[n.finger]),
        }));
        const tried = placeWrist(hand, aimsFor(i, other), centre, wallOf(i));
        if (tried.miss < best.miss - 0.001) {
          best = tried;
          now = s > 0 ? other : other.reverse();
        }
        if (best.miss <= MISSED) break;
      }
      played[i] = now;
    }
    if (best.miss <= MISSED || now.length < 2) {
      addStop(c.t, best.wrist, now, inRun[i]);
      return;
    }
    // Wider than the hand: rolled from the bottom note up, as pianists do. The
    // hand turns over the notes in the middle, and the first ones let go.
    const before = c.t - (chords[i - 1]?.t ?? -9);
    const after = (chords[i + 1]?.t ?? Infinity) - c.t;
    const spread = Math.min(ROLL, before * 0.35, after * 0.35);
    const low = now.length > 2 ? now.slice(0, -1) : now.slice(0, 1);
    const top = now.slice(-1);
    const pivot = now.length > 2 ? now.slice(1) : top;
    addStop(c.t - spread * 0.4, placeWrist(hand, aimsFor(i, low), centre, wallOf(i)).wrist, low);
    addStop(c.t + spread * 0.6, placeWrist(hand, aimsFor(i, pivot), centre, wallOf(i)).wrist, top);
  });

  // ── Passing the thumb: the hand turns over the key it holds ───────────────
  // The same for a wide step of an arpeggio, where it opens to hold both keys
  const stretch = (a: PlayedNote[], b: PlayedNote[], to: Wrist) => {
    if (!tied(a, b)) return false;
    const [{ finger, target }] = a;
    const down = target.clone().setY(target.y - PRESS);
    return hand.miss(wristMatrix(to).invert(), finger, down) > MISSED;
  };
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i], stops[i + 1]];
    const crossing = passes(a.notes, b.notes, s);
    if (!crossing && !(a.inRun && b.inRun && stretch(a.notes, b.notes, b.wrist))) continue;
    const held = stops.slice(Math.max(0, i - 4), i).flatMap((o) => o.notes);
    if (held.some((n) => n.end > b.t + HELD)) continue;
    const both = [...a.notes, ...b.notes];
    const aims = both.map((n) => ({ finger: n.finger, at: n.target, weight: 1 }));
    let pivot = placeWrist(hand, aims, centre);
    for (const yaw of [0.35, -0.35, 0.15, -0.15]) {
      if (pivot.miss <= MISSED) break;
      const x = (a.wrist.x + b.wrist.x) / 2;
      const tried = placeWrist(hand, aims, centre, null, { x, yaw, z: 0.075 });
      if (tried.miss < pivot.miss) pivot = tried;
    }
    if (pivot.miss > MISSED) continue;
    const open = b.wrist;
    b.wrist = pivot.wrist;
    b.tied = true;
    b.passed = crossing;
    const next = stops[i + 2];
    // Straight on when the next note is another one like this
    if (
      next &&
      (passes(b.notes, next.notes, s) || (next.inRun && stretch(b.notes, next.notes, next.wrist)))
    )
      continue;
    b.opened = open;
    const t = b.t + Math.min(0.35, (next ? next.t - b.t : Infinity) * 0.6);
    stops.splice(i + 2, 0, newStop(t, open, [], b.inRun));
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
    a.near = a.distance < (a.inRun ? 0.1 : NEAR);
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
      for (let j = i + 1; j < stops.length && stops[j].t < n.end + 0.3; j++) {
        const b = stops[j];
        if (!b.notes.length) continue;
        // The key is played again, or the finger is needed elsewhere
        if (b.notes.some((o) => o.midi === n.midi || o.finger === n.finger))
          up = Math.min(up, b.t - Math.min(0.16, (b.t - n.down) * 0.4));
        if (!stops[j - 1].near) {
          up = Math.min(up, stops[j - 1].leave + 0.02);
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

  // ── The wrist's path ──────────────────────────────────────────────────────
  const dt = 1 / 60;
  const t0 = stops[0].t - 2;
  const count = Math.ceil((Math.max(...notes.map((n) => n.end)) + 3 - t0) / dt);
  const path = WRIST_KEYS.map(() => new Float32Array(count));
  {
    const raw = WRIST_KEYS.map(() => new Float32Array(count));
    /** When the last key pressed up to each stop comes up */
    const lastUp: number[] = [];
    for (const stop of stops)
      lastUp.push(Math.max(lastUp[lastUp.length - 1] ?? -9, ...stop.notes.map((n) => n.up)));
    let i = 0;
    for (let k = 0; k < count; k++) {
      const t = t0 + k * dt;
      while (i + 1 < stops.length && t >= stops[i].leave) i++;
      const b = stops[i];
      const a = stops[i - 1];
      const w = { ...b.wrist };
      if (a && t < b.arrive) {
        // Leaps use an even curve: the gentler start of smooth() needs a higher top speed
        const x = clamp((t - a.leave) / (b.arrive - a.leave), 0, 1);
        const u = a.near ? smooth(x) : x * x * (3 - 2 * x);
        const way = [a.wrist, ...(a.via ?? []), b.wrist];
        const at = Math.min(way.length - 2, Math.floor(u * (way.length - 1)));
        Object.assign(w, between(way[at], way[at + 1], u * (way.length - 1) - at));
        w.y += Math.min(0.03, a.distance * 0.16) * Math.sin(Math.PI * u) * (a.near ? 0.3 : 1);
      }
      if (b.t <= t || !a) {
        // Nothing to play for a while: relax toward the player
        const next = b.t > t ? b : stops[i + 1];
        const done = b.t <= t ? lastUp[i] : -9;
        const idle = smooth((t - done - 0.5) / 0.8) * (next ? smooth((next.t - 0.5 - t) / 0.6) : 1);
        w.z += 0.03 * idle;
        w.y -= 0.004 * idle;
        w.pitch -= 0.06 * idle;
      }
      WRIST_KEYS.forEach((key, j) => (raw[j][k] = w[key]));
    }
    // Smoothed, so fast passages don't shake the hand
    const R = 5;
    const bell = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-(((k - R) / 2.6) ** 2) / 2));
    const sum = bell.reduce((a, b) => a + b);
    raw.forEach((values, j) => {
      for (let k = 0; k < count; k++) {
        let v = 0;
        for (let r = -R; r <= R; r++) v += values[clamp(k + r, 0, count - 1)] * bell[r + R];
        path[j][k] = v / sum;
      }
    });
  }
  const pathAt = (t: number): Wrist => {
    const x = clamp((t - t0) / dt, 0, count - 1.001);
    const k = Math.floor(x);
    const at = (j: number) => path[j][k] + (path[j][k + 1] - path[j][k]) * (x - k);
    return { x: at(0), z: at(1), y: at(2), yaw: at(3), roll: at(4), pitch: at(5) };
  };
  const wristAt = (t: number): Wrist => {
    const w = pathAt(t);
    gesture(w, stops, t, s);
    return w;
  };
  // Less of a gesture where it would take a finger off its key
  for (let round = 0; round < 4; round++) {
    let fine = true;
    stops.forEach((stop, i) => {
      for (const n of stop.notes) {
        const at = n.target.clone().setY(n.target.y - PRESS);
        const miss = (w: Wrist) => hand.miss(wristMatrix(w).invert(), n.finger, at);
        for (let t = n.down + 0.01; t < Math.min(n.up, n.down + 0.8); t += 0.04) {
          const missed = miss(wristAt(t));
          if (missed < 0.001 || missed < miss(pathAt(t)) + 0.0003) continue;
          fine = false;
          for (
            let j = Math.min(i, after(stops, t - SETTLE));
            j < stops.length && stops[j].t < t + 0.26;
            j++
          )
            stops[j].ease = round < 2 ? stops[j].ease / 2 : 0;
          break;
        }
      }
    });
    if (fine) break;
  }

  // ── The fingers ───────────────────────────────────────────────────────────
  const all = stops.flatMap((stop) => stop.notes);
  const byFinger = perFinger((f) => all.filter((n) => n.finger === f));
  const longest = perFinger((f) => Math.max(0, ...byFinger[f].map((n) => n.up - n.down)));
  /** Fingertips of a hand at rest over five white keys, relative to the wrist */
  const relaxed = (() => {
    const five = [60, 62, 64, 65, 67];
    if (s < 0) five.reverse();
    const at = perFinger((f) => landing(five[f - 1], f, false));
    const aims = FINGERS.map((f) => ({ finger: f, at: at[f], weight: 1 }));
    const inverse = wristMatrix(placeWrist(hand, aims, keyX(64)).wrist).invert();
    return perFinger((f) => {
      // The long fingers stretched out, apart and off the keys
      const tip = at[f].setY(PAD + (f === 1 ? 0.012 : 0.02));
      if (f !== 1) tip.z -= 0.022;
      tip.x += (f - 3) * s * 0.0045;
      return tip.applyMatrix4(inverse);
    });
  })();

  const fingerAt = (f: FingerNumber, t: number, root: Matrix4) => {
    const free = relaxed[f].clone().applyMatrix4(root);
    free.y = Math.max(free.y, PAD + (free.z < -0.052 ? BLACK_HEIGHT : 0) + 0.005);
    const own = byFinger[f];
    // The last of this finger's notes that matters at `t`, then back in time
    let lo = 0;
    let hi = own.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (own[mid].down - t > 0.5) hi = mid;
      else lo = mid + 1;
    }
    const now: { n: PlayedNote; down: number; before: number }[] = [];
    for (let i = lo - 1; i >= 0 && t - own[i].down < longest[f] + 0.4; i--)
      if (t - own[i].up <= 0.4)
        now.push({ n: own[i], down: keyTravel(own[i], t), before: own[i - 1]?.up ?? -9 });
    const press = Math.max(0, ...now.map((o) => o.down));
    let sum = 0;
    let lift = 0;
    let raise = 0;
    const tip = new Vector3();
    for (const { n, down, before } of now) {
      const passing = n.pass !== undefined && t < n.down + 0.06;
      const coming = passing
        ? smooth((t - n.pass!) / (n.down - 0.04 - n.pass!))
        : smooth((t - n.down + 0.3) / 0.22);
      const wanted = coming * (1 - smooth((t - n.up) / 0.15));
      const far = Math.hypot(n.target.x - free.x, n.target.z - free.z);
      // While it presses one key, the finger doesn't head for another
      const within = passing ? 1 : 1 - smooth((far - 0.022) / 0.03);
      const ready = wanted * within * (1 - (press - down));
      // A finger that passes over the thumb clears it
      if (passing && f !== 1) lift = 0.014 * Math.sin(Math.PI * coming);
      // It lifts before it strikes, if there's time, and again when it lets go
      const ahead = bump((t - n.down + 0.3) / 0.27) ** 2 * smooth((n.down - before) / 0.35);
      const letGo = bump((t - n.up) / 0.28) ** 2 * 0.55;
      raise = Math.max(raise, Math.max(ahead, letGo) * (1 - press));
      const pull = Math.max(ready, down);
      sum += pull;
      tip.x += n.target.x * pull;
      tip.y += (n.target.y + 0.011 * (1 - down) - PRESS * down) * pull;
      tip.z += n.target.z * pull;
    }
    tip.multiplyScalar(1 / Math.max(1, sum)).addScaledVector(free, 1 - Math.min(1, sum));
    // (seen from above, a raised finger is one drawn back)
    tip.y += lift + (f === 1 ? 0.009 : 0.018) * raise;
    tip.z += (f === 1 ? 0.003 : 0.009) * raise;
    return { tip, press };
  };

  /**
   * No fingertip further than its finger reaches, and a free one stays curved
   * instead of pointing at a key it can't get to yet.
   */
  const curl = (f: FingerNumber, tip: Vector3, press: number, root: Matrix4) => {
    const { from, length } = hand.reach[f];
    const base = from.clone().applyMatrix4(root);
    const v = tip.clone().sub(base);
    const most = length * (f === 1 ? 1 : 0.93 + 0.07 * Math.min(1, press / 0.4));
    if (v.length() > most) tip.copy(base).addScaledVector(v, most / v.length());
  };

  const motion: HandMotion = {
    notes: all,
    shift: () => 0,
    at(t) {
      const wrist = wristAt(t);
      wrist.x += motion.shift(t);
      const root = wristMatrix(wrist);
      const state = perFinger((f) => fingerAt(f, t, root));
      const tips = perFinger((f) => state[f].tip);
      const press = perFinger((f) => state[f].press);
      for (const f of FINGERS) curl(f, tips[f], press[f], root);
      // Free fingers keep clear of their neighbours
      for (let i = 0; i < 5; i++) {
        for (const a of [2, 3, 4] as const) {
          const b = (a + 1) as FingerNumber;
          const over = 0.0165 - (tips[b].x - tips[a].x) * s;
          if (over <= 0) continue;
          const freeA = 1 - press[a] + 1e-3;
          const freeB = 1 - press[b] + 1e-3;
          const move = (over * Math.min(1, freeA + freeB)) / (freeA + freeB);
          tips[a].x -= s * move * freeA;
          tips[b].x += s * move * freeB;
        }
      }
      for (const f of FINGERS) curl(f, tips[f], press[f], root);
      return { wrist, root, tips, press };
    },
  };

  // A finger the hand is already leaving behind lets go before it would slide off
  const kept = new Set(stops.flatMap((o) => (o.via ? o.notes : [])));
  for (const n of all) {
    // The hand moves on purpose over a key it keeps: a little more is fine there
    const most = kept.has(n) ? 0.0045 : 0.003;
    for (let t = n.down + 0.1; t < n.up; t += 0.025) {
      const inverse = wristMatrix(wristAt(t)).invert();
      if (hand.miss(inverse, n.finger, n.target.clone().setY(n.target.y - PRESS)) > most) {
        n.up = Math.max(n.down + 0.1, t - 0.05);
        break;
      }
    }
  }
  return motion;
}

/** A hand with nothing to press moves aside when the other one needs its place */
export function keepApart(left: HandMotion, right: HandMotion, duration: number) {
  const dt = 1 / 30;
  const count = Math.ceil(duration / dt) + 2;
  /** 1 where the hand is free to move, 0 while it plays */
  const freedom = (motion: HandMotion) => {
    const free = new Float32Array(count).fill(1);
    for (const n of motion.notes) {
      const first = Math.max(0, Math.floor((n.down - 0.45) / dt));
      for (let i = first; i < count && i * dt <= n.up + 0.45; i++) {
        const away = Math.max(0, n.down - 0.08 - i * dt, i * dt - n.up - 0.05);
        free[i] = Math.min(free[i], smooth(away / 0.32));
      }
    }
    return free;
  };
  const free = [freedom(left), freedom(right)];
  const aside = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) {
    const sum = free[0][i] + free[1][i];
    if (sum < 0.05) continue;
    const a = left.at(i * dt).tips;
    const b = right.at(i * dt).tips;
    const gap = Math.min(...FINGERS.map((f) => b[f].x)) - Math.max(...FINGERS.map((f) => a[f].x));
    const need = Math.max(0, 0.026 - gap);
    aside[0][i] = (need * free[0][i]) / sum;
    aside[1][i] = (need * free[1][i]) / sum;
  }
  /** Moves aside early and slowly, and only while the hand is free */
  const settle = (values: Float32Array, allowed: Float32Array) => {
    const R = 12;
    const held = values.map((_, i) => {
      let most = 0;
      for (let j = Math.max(0, i - R); j <= Math.min(count - 1, i + R); j++)
        most = Math.max(most, values[j]);
      return most;
    });
    const out = held.map((_, i) => {
      let sum = 0;
      let weights = 0;
      for (let j = -R; j <= R; j++) {
        const w = 1 + Math.cos((Math.PI * j) / (R + 1));
        sum += held[clamp(i + j, 0, count - 1)] * w;
        weights += w;
      }
      return (sum / weights) * allowed[i];
    });
    return (t: number) => {
      const x = clamp(t / dt, 0, count - 1.001);
      const i = Math.floor(x);
      return out[i] + (out[i + 1] - out[i]) * (x - i);
    };
  };
  const l = settle(aside[0], free[0]);
  left.shift = (t) => -l(t);
  right.shift = settle(aside[1], free[1]);
}
