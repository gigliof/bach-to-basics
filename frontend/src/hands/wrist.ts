/** The wrist: where it rests so that the fingers reach their keys without contortion */
import { isBlackKey } from "@bach-to-basics/shared";
import { Euler, Matrix4, Vector3 } from "three";
import { BLACK_HEIGHT, DIP, clamp, keyX } from "./geometry";
import { FINGERS, PAD, type FingerNumber, type Hand, type PerFinger } from "./kinematics";
import { type PlayedNote } from "./stops";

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

export function between(a: Wrist, b: Wrist, u: number): Wrist {
  const w = { ...a };
  for (const k of WRIST_KEYS) w[k] += (b[k] - a[k]) * u;
  return w;
}

const euler = new Euler();
export function wristMatrix(w: Wrist, out = new Matrix4()): Matrix4 {
  euler.set(w.pitch, w.yaw, w.roll, "YXZ");
  return out.makeRotationFromEuler(euler).setPosition(w.x, w.y, w.z);
}

/** Where along a white key each finger lands: the thumb and little finger nearer the edge */
export const WHITE_Z: PerFinger<number> = { 1: -0.02, 2: -0.038, 3: -0.044, 4: -0.04, 5: -0.028 };
/** ... and the thumb on a black key when the others pass over it */
export const THUMB_BLACK_Z = -0.056;
/** How far the fingertip follows the key, at the point where it lands */
export const PRESS = DIP * 0.62;
/** A fingertip this far from its key looks like it isn't playing it */
export const MISSED = 0.0025;
/** `amongBlack`: with black keys around, the hand plays further in */
export function landing(midi: number, f: FingerNumber, amongBlack: boolean): Vector3 {
  const black = isBlackKey(midi);
  return new Vector3(
    keyX(midi),
    PAD + (black ? BLACK_HEIGHT : 0),
    black ? -0.064 - (f === 3 ? 0.006 : 0) : WHITE_Z[f] - (amongBlack ? 0.01 : 0)
  );
}

export interface Aim {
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
export function placeWrist(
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
export function holding(hand: Hand, wrist: Wrist, notes: PlayedNote[]): Wrist {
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
