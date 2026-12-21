/** Plans what both hands do over a whole song, ready to be drawn at any moment. */
import { Vector3 } from "three";
import { assignHands, type HandNote } from "./assign";
import { clamp, keyX } from "./geometry";
import {
  FINGERS,
  createHand,
  perFinger,
  type FingerNumber,
  type Hand,
  type PerFinger,
  type Side,
} from "./kinematics";
import { WRIST_KEYS, keepApart, planMotion, type HandMotion, type Wrist } from "./motion";

export const SIDES: readonly Side[] = ["left", "right"];

/** Frames per second the plan is stored at; in between it's interpolated */
const FPS = 60;
/** Wrist (6), five fingertips (3 each), how far each finger presses (5) */
const STRIDE = 26;
/** Seconds between two points of the hands' extent */
const VIEW_STEP = 0.1;

export interface PlannedNote {
  midi: number;
  /** The song's own hand for it: its colour */
  hand: HandNote["hand"];
  finger: FingerNumber;
  /** When its key goes down and comes up */
  down: number;
  up: number;
}

/** Plain data, so a worker can hand it over */
export interface HandsPlan {
  hands: Record<Side, { frames: Float32Array; notes: PlannedNote[] } | null>;
  /** Middle and width (metres) of what the hands reach, every VIEW_STEP seconds */
  middle: Float32Array;
  width: Float32Array;
}

export interface HandFrame {
  wrist: Wrist;
  tips: PerFinger<Vector3>;
  press: PerFinger<number>;
}

const models: Partial<Record<Side, Hand>> = {};
const model = (side: Side) => (models[side] ??= createHand(side));

/** Motion of each hand that has notes, before it's stored as frames */
export function planMotions(input: HandNote[]): Record<Side, HandMotion | null> {
  const notes = withoutDoubles([...input].sort((a, b) => a.start - b.start || a.midi - b.midi));
  const result: Record<Side, HandMotion | null> = { left: null, right: null };
  if (!notes.length) return result;
  const sides = assignHands(notes);
  const pitches = notes.map((n) => n.midi);
  const lowest = pitches.reduce((a, b) => Math.min(a, b));
  const highest = pitches.reduce((a, b) => Math.max(a, b));
  const centre = (keyX(lowest) + keyX(highest)) / 2;
  for (const side of SIDES) {
    const own = notes.filter((_, i) => sides[i] === side);
    const others = notes.filter((_, i) => sides[i] !== side);
    if (own.length) result[side] = planMotion(model(side), own, centre, others);
  }
  if (result.left && result.right) keepApart(result.left, result.right, endOf(notes));
  return result;
}

/** A key both hands play at once only needs one finger: the longer note's */
function withoutDoubles(notes: HandNote[]): HandNote[] {
  const kept: HandNote[] = [];
  for (const n of notes) {
    let i = kept.length - 1;
    while (i >= 0 && n.start - kept[i].start <= 0.04 && kept[i].midi !== n.midi) i--;
    if (i < 0 || n.start - kept[i].start > 0.04) kept.push(n);
    else if (n.end > kept[i].end) kept[i] = { ...kept[i], end: n.end };
  }
  return kept;
}

const endOf = (notes: HandNote[]) => notes.reduce((end, n) => Math.max(end, n.end), 0);

export function planHands(notes: HandNote[]): HandsPlan {
  const motions = planMotions(notes);
  const duration = endOf(notes) + 2;
  const count = Math.ceil(duration * FPS) + 2;
  const hands: HandsPlan["hands"] = { left: null, right: null };
  const views = Math.ceil(duration / VIEW_STEP) + 2;
  const low = new Float32Array(views).fill(Infinity);
  const high = new Float32Array(views).fill(-Infinity);

  for (const side of SIDES) {
    const motion = motions[side];
    if (!motion) continue;
    const frames = new Float32Array(count * STRIDE);
    for (let i = 0; i < count; i++) {
      const { wrist, tips, press } = motion.at(i / FPS);
      const o = i * STRIDE;
      WRIST_KEYS.forEach((k, j) => (frames[o + j] = wrist[k]));
      const view = Math.min(views - 1, Math.round(i / FPS / VIEW_STEP));
      for (const f of FINGERS) {
        tips[f].toArray(frames, o + 6 + (f - 1) * 3);
        frames[o + 20 + f] = press[f];
        low[view] = Math.min(low[view], tips[f].x);
        high[view] = Math.max(high[view], tips[f].x);
      }
    }
    hands[side] = {
      frames,
      notes: motion.notes.map(({ midi, hand, finger, down, up }) => ({
        midi,
        hand,
        finger,
        down,
        up,
      })),
    };
  }
  return { hands, ...followed(low, high) };
}

/** What to look at: everything the hands reach within about two seconds, moving slowly */
function followed(low: Float32Array, high: Float32Array) {
  const last = low.length - 1;
  const middle = new Float32Array(low.length);
  const width = new Float32Array(low.length);
  for (let i = 0; i <= last; i++) {
    let a = Infinity;
    let b = -Infinity;
    for (let j = Math.max(0, i - 18); j <= Math.min(last, i + 18); j++) {
      a = Math.min(a, low[j]);
      b = Math.max(b, high[j]);
    }
    if (a > b) a = b = keyX(60);
    middle[i] = (a + b) / 2;
    width[i] = b - a;
  }
  for (const values of [middle, width]) {
    for (let round = 0; round < 3; round++) {
      const before = values.slice();
      for (let i = 0; i <= last; i++) {
        let sum = 0;
        for (let j = -8; j <= 8; j++) sum += before[clamp(i + j, 0, last)];
        values[i] = sum / 17;
      }
    }
  }
  return { middle, width };
}

function between(values: Float32Array, at: number): number {
  const x = clamp(at, 0, values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(x));
  return values[i] + (values[i + 1] - values[i]) * (x - i);
}

/** Middle and width of what the hands reach around `t`, in metres */
export function viewAt(plan: HandsPlan, t: number): { middle: number; width: number } {
  const x = t / VIEW_STEP;
  return { middle: between(plan.middle, x), width: between(plan.width, x) };
}

export function frameAt(plan: HandsPlan, side: Side, t: number): HandFrame | null {
  const frames = plan.hands[side]?.frames;
  if (!frames) return null;
  const last = frames.length / STRIDE - 1;
  const x = clamp(t * FPS, 0, last);
  const i = Math.min(last - 1, Math.floor(x));
  const o = i * STRIDE;
  const get = (j: number) => frames[o + j] + (frames[o + STRIDE + j] - frames[o + j]) * (x - i);
  return {
    wrist: { x: get(0), z: get(1), y: get(2), yaw: get(3), roll: get(4), pitch: get(5) },
    tips: perFinger((f) => {
      const j = 6 + (f - 1) * 3;
      return new Vector3(get(j), get(j + 1), get(j + 2));
    }),
    press: perFinger((f) => get(20 + f)),
  };
}
