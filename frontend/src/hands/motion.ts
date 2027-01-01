/** How one hand moves over a song: its wrist and its fingers at any moment */
import { Matrix4, Vector3 } from "three";
import { type HandNote } from "./chords";
import { fingertips } from "./fingertips";
import { type Hand, type PerFinger } from "./kinematics";
import { planStops, type PlayedNote } from "./stops";
import { PRESS, wristMatrix, type Wrist } from "./wrist";
import { wristPath } from "./wristPath";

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

/** `centre`: the middle of the music, in metres. `notes` sorted by start, not empty. */
export function planMotion(
  hand: Hand,
  notes: HandNote[],
  centre: number,
  others: HandNote[] = []
): HandMotion {
  const stops = planStops(hand, notes, centre, others);
  const wristAt = wristPath(hand, stops, Math.max(...notes.map((n) => n.end)));
  const all = stops.flatMap((stop) => stop.notes);
  const fingersAt = fingertips(hand, all);

  const motion: HandMotion = {
    notes: all,
    shift: () => 0,
    at(t) {
      const wrist = wristAt(t);
      wrist.x += motion.shift(t);
      const root = wristMatrix(wrist);
      return { wrist, root, ...fingersAt(t, root) };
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
