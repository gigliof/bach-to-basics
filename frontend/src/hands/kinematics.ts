/**
 * The skeleton of a hand and its inverse kinematics: given where the wrist is
 * and where each fingertip should be, how every joint turns. No rendering
 * here, so the planner can use it in a worker.
 *
 * The skeleton comes from the WebXR "generic-hand" model (see NOTICE), with
 * the wrist at the origin, the fingers toward -z and the back of the hand up.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import skeleton from "./skeleton.json";
import { clamp } from "./geometry";

export type Side = "left" | "right";
export type FingerNumber = 1 | 2 | 3 | 4 | 5;
export type PerFinger<T> = Record<FingerNumber, T>;
export const FINGERS: readonly FingerNumber[] = [1, 2, 3, 4, 5];

export const JOINT_NAMES: PerFinger<string> = {
  1: "thumb",
  2: "index-finger",
  3: "middle-finger",
  4: "ring-finger",
  5: "pinky-finger",
};
/** The model is a small hand: a little larger, it reaches an octave comfortably */
const SIZE = 1.08;
/** From the fingertip joint (inside the finger) to the surface of its pad */
export const PAD = 0.0075 * SIZE;

const UP = new Vector3(0, 1, 0);

/** Rotation by `q` around the point `p` */
function about(p: Vector3, q: Quaternion): Matrix4 {
  const m = new Matrix4().makeRotationFromQuaternion(q);
  const moved = p.clone().applyQuaternion(q);
  return m.setPosition(p.x - moved.x, p.y - moved.y, p.z - moved.z);
}

const flex = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, -angle);

/** Where `fn`, which only decreases, reaches `want` */
function bisect(fn: (x: number) => number, lo: number, hi: number, want: number): number {
  if (fn(lo) <= want) return lo;
  if (fn(hi) >= want) return hi;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (fn(mid) > want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Turns of a finger's joints in hand space, and how far the tip stays from its goal */
interface FingerPose {
  joints: [Matrix4, Matrix4, Matrix4];
  miss: number;
}

interface Reach {
  /** Where the finger starts */
  from: Vector3;
  length: number;
  /** Its direction at rest */
  dir: Vector3;
}

export interface Hand {
  side: Side;
  /** Joint name -> its place at rest, relative to the wrist */
  rest: Map<string, Matrix4>;
  restTips: PerFinger<Vector3>;
  reach: PerFinger<Reach>;
  /** How far each fingertip stays from its goal (metres) */
  misses(root: Matrix4, tips: PerFinger<Vector3>): PerFinger<number>;
  /** The same for one finger, given the inverse of the wrist's matrix */
  miss(rootInverse: Matrix4, finger: FingerNumber, tip: Vector3): number;
  /** World matrix of every joint */
  pose(root: Matrix4, tips: PerFinger<Vector3>): Map<string, Matrix4>;
}

export function perFinger<T>(make: (finger: FingerNumber) => T): PerFinger<T> {
  return { 1: make(1), 2: make(2), 3: make(3), 4: make(4), 5: make(5) };
}

export function createHand(side: Side): Hand {
  const rest = new Map(
    Object.entries(skeleton[side]).map(([name, m]) => [
      name,
      new Matrix4().makeScale(SIZE, SIZE, SIZE).multiply(new Matrix4().fromArray(m)),
    ])
  );
  const at = (name: string) => new Vector3().setFromMatrixPosition(rest.get(name)!);

  const joints = perFinger((f) => {
    const parts =
      f === 1
        ? ["metacarpal", "phalanx-proximal", "phalanx-distal", "tip"]
        : ["phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"];
    return parts.map((p) => at(`${JOINT_NAMES[f]}-${p}`));
  });
  /** The axis each long finger bends around */
  const hinge = perFinger((f) => {
    const q = joints[f];
    return new Vector3().crossVectors(q[3]!.clone().sub(q[0]!).setY(0).normalize(), UP).normalize();
  });
  const axisOf = (name: string) =>
    new Vector3().setFromMatrixColumn(rest.get(name)!, 0).normalize();
  const thumbAxes = [axisOf("thumb-phalanx-proximal"), axisOf("thumb-phalanx-distal")] as const;

  /** A long finger: bends at two joints, then swings up/down and sideways at the knuckle */
  function solveFinger(f: FingerNumber, goal: Vector3): FingerPose {
    const q = joints[f];
    const axis = hinge[f];
    const bent = (a: number) => {
      const first = about(q[1]!, flex(axis, a));
      const second = first.clone().multiply(about(q[2]!, flex(axis, a * 0.62)));
      return { first, second, tip: q[3]!.clone().applyMatrix4(second) };
    };
    const flat = (v: Vector3) => Math.hypot(v.x, v.z);
    const heading = (v: Vector3) => Math.atan2(-v.x, -v.z);
    const aim = goal.clone();
    let result: FingerPose | null = null;
    // The joint limits and the sideways swing disturb each other a little:
    // aim again by what was missed
    for (let i = 0; i < 4; i++) {
      const toGoal = aim.clone().sub(q[0]!);
      const a = bisect((x) => bent(x).tip.distanceTo(q[0]!), 0.08, 1.75, toGoal.length());
      const { first, second, tip } = bent(a);
      const v = tip.sub(q[0]!);
      const pitch = clamp(
        Math.atan2(v.y, flat(v)) - Math.atan2(toGoal.y, flat(toGoal)),
        -0.55,
        1.35
      );
      const swung = v.clone().applyQuaternion(flex(axis, pitch));
      const turn = heading(toGoal) - heading(swung);
      const yaw = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -0.5, 0.5);
      const knuckle = about(
        q[0]!,
        new Quaternion().setFromAxisAngle(UP, yaw).multiply(flex(axis, pitch))
      );
      const last = knuckle.clone().multiply(second);
      const end = q[3]!.clone().applyMatrix4(last);
      result = {
        joints: [knuckle, knuckle.clone().multiply(first), last],
        miss: end.distanceTo(goal),
      };
      if (result.miss < 1e-4) break;
      aim.add(goal).sub(end);
    }
    return result!;
  }

  const bentThumb = (a: number) => {
    const q = joints[1];
    const first = about(q[1]!, flex(thumbAxes[0], a * 0.45));
    const second = first.clone().multiply(about(q[2]!, flex(thumbAxes[1], a)));
    return { first, second, tip: q[3]!.clone().applyMatrix4(second) };
  };
  const thumbLength = (a: number) => bentThumb(a).tip.distanceTo(joints[1][0]!);
  /**
   * The bend at which the thumb is longest. Bent further back it gets shorter
   * again: starting from there, it would jump from one bend to the other.
   */
  const longest = Array.from({ length: 156 }, (_, i) => i / 100 - 0.25).reduce((a, b) =>
    thumbLength(b) > thumbLength(a) ? b : a
  );

  function solveThumb(goal: Vector3): FingerPose {
    const q = joints[1];
    const toGoal = goal.clone().sub(q[0]!);
    const { first, second, tip } = bentThumb(bisect(thumbLength, longest, 1.3, toGoal.length()));
    const base = about(
      q[0]!,
      new Quaternion().setFromUnitVectors(tip.sub(q[0]!).normalize(), toGoal.normalize())
    );
    const last = base.clone().multiply(second);
    return {
      joints: [base, base.clone().multiply(first), last],
      miss: q[3]!.clone().applyMatrix4(last).distanceTo(goal),
    };
  }

  const solve = (inverse: Matrix4, f: FingerNumber, tip: Vector3) => {
    const goal = tip.clone().applyMatrix4(inverse);
    return f === 1 ? solveThumb(goal) : solveFinger(f, goal);
  };

  return {
    side,
    rest,
    restTips: perFinger((f) => joints[f][3]!.clone()),
    reach: perFinger((f) => {
      const q = joints[f];
      return {
        from: q[0]!.clone(),
        length: q[0]!.distanceTo(q[1]!) + q[1]!.distanceTo(q[2]!) + q[2]!.distanceTo(q[3]!),
        dir: q[3]!.clone().sub(q[0]!).normalize(),
      };
    }),
    miss: (inverse, f, tip) => solve(inverse, f, tip).miss,
    misses(root, tips) {
      const inverse = root.clone().invert();
      return perFinger((f) => solve(inverse, f, tips[f]).miss);
    },
    pose(root, tips) {
      const inverse = root.clone().invert();
      const still = new Matrix4();
      const turns = new Map<string, Matrix4>();
      for (const f of FINGERS) {
        const [a, b, c] = solve(inverse, f, tips[f]).joints;
        const name = JOINT_NAMES[f];
        if (f === 1) {
          turns.set("thumb-metacarpal", a);
          turns.set("thumb-phalanx-proximal", b);
        } else {
          turns.set(`${name}-phalanx-proximal`, a);
          turns.set(`${name}-phalanx-intermediate`, b);
        }
        turns.set(`${name}-phalanx-distal`, c);
        turns.set(`${name}-tip`, c);
      }
      const world = new Map<string, Matrix4>();
      for (const [name, m] of rest)
        world.set(
          name,
          root
            .clone()
            .multiply(turns.get(name) ?? still)
            .multiply(m)
        );
      return world;
    },
  };
}
