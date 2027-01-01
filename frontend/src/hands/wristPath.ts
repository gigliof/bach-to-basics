/** The way of the wrist between the places where it rests */
import { bump, clamp, smooth } from "./geometry";
import { type Hand } from "./kinematics";
import { after, type Stop } from "./stops";
import { PRESS, WRIST_KEYS, between, wristMatrix, type Wrist } from "./wrist";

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
  for (let i = after(stops, t - SETTLE); i < stops.length && stops[i]!.t < t + 0.26; i++) {
    const { t: at, notes, ease } = stops[i]!;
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

/** The wrist at any moment, on its way from stop to stop */
export function wristPath(hand: Hand, stops: Stop[], end: number): (t: number) => Wrist {
  const s = hand.side === "right" ? 1 : -1;
  const dt = 1 / 60;
  const t0 = stops[0]!.t - 2;
  const count = Math.ceil((end + 3 - t0) / dt);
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
      while (i + 1 < stops.length && t >= stops[i]!.leave) i++;
      const b = stops[i]!;
      const a = stops[i - 1];
      const w = { ...b.wrist };
      if (a && t < b.arrive) {
        // Leaps use an even curve: the gentler start of smooth() needs a higher top speed
        const x = clamp((t - a.leave) / (b.arrive - a.leave), 0, 1);
        const u = a.near ? smooth(x) : x * x * (3 - 2 * x);
        const way = [a.wrist, ...(a.via ?? []), b.wrist];
        const at = Math.min(way.length - 2, Math.floor(u * (way.length - 1)));
        Object.assign(w, between(way[at]!, way[at + 1]!, u * (way.length - 1) - at));
        w.y += Math.min(0.03, a.distance * 0.16) * Math.sin(Math.PI * u) * (a.near ? 0.3 : 1);
      }
      if (b.t <= t || !a) {
        // Nothing to play for a while: relax toward the player
        const next = b.t > t ? b : stops[i + 1];
        const done = b.t <= t ? lastUp[i] : -9;
        const idle =
          smooth((t - done! - 0.5) / 0.8) * (next ? smooth((next.t - 0.5 - t) / 0.6) : 1);
        w.z += 0.03 * idle;
        w.y -= 0.004 * idle;
        w.pitch -= 0.06 * idle;
      }
      WRIST_KEYS.forEach((key, j) => (raw[j]![k] = w[key]));
    }
    // Smoothed, so fast passages don't shake the hand
    const R = 5;
    const bell = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-(((k - R) / 2.6) ** 2) / 2));
    const sum = bell.reduce((a, b) => a + b);
    raw.forEach((values, j) => {
      for (let k = 0; k < count; k++) {
        let v = 0;
        for (let r = -R; r <= R; r++) v += values[clamp(k + r, 0, count - 1)]! * bell[r + R]!;
        path[j]![k] = v / sum;
      }
    });
  }
  const pathAt = (t: number): Wrist => {
    const x = clamp((t - t0) / dt, 0, count - 1.001);
    const k = Math.floor(x);
    const at = (j: number) => path[j]![k]! + (path[j]![k + 1]! - path[j]![k]!) * (x - k);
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
            j < stops.length && stops[j]!.t < t + 0.26;
            j++
          )
            stops[j]!.ease = round < 2 ? stops[j]!.ease / 2 : 0;
          break;
        }
      }
    });
    if (fine) break;
  }
  return wristAt;
}
