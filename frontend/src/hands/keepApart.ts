/** Keeps the two hands out of each other's way */
import { clamp, smooth } from "./geometry";
import { FINGERS } from "./kinematics";
import type { HandMotion } from "./motion";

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
        free[i] = Math.min(free[i]!, smooth(away / 0.32));
      }
    }
    return free;
  };
  const free = [freedom(left), freedom(right)];
  const aside = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) {
    const sum = free[0]![i]! + free[1]![i]!;
    if (sum < 0.05) continue;
    const a = left.at(i * dt).tips;
    const b = right.at(i * dt).tips;
    const gap = Math.min(...FINGERS.map((f) => b[f].x)) - Math.max(...FINGERS.map((f) => a[f].x));
    const need = Math.max(0, 0.026 - gap);
    aside[0]![i] = (need * free[0]![i]!) / sum;
    aside[1]![i] = (need * free[1]![i]!) / sum;
  }
  /** Moves aside early and slowly, and only while the hand is free */
  const settle = (values: Float32Array, allowed: Float32Array) => {
    const R = 12;
    const held = values.map((_, i) => {
      let most = 0;
      for (let j = Math.max(0, i - R); j <= Math.min(count - 1, i + R); j++)
        most = Math.max(most, values[j]!);
      return most;
    });
    const out = held.map((_, i) => {
      let sum = 0;
      let weights = 0;
      for (let j = -R; j <= R; j++) {
        const w = 1 + Math.cos((Math.PI * j) / (R + 1));
        sum += held[clamp(i + j, 0, count - 1)]! * w;
        weights += w;
      }
      return (sum / weights) * allowed[i]!;
    });
    return (t: number) => {
      const x = clamp(t / dt, 0, count - 1.001);
      const i = Math.floor(x);
      return out[i]! + (out[i + 1]! - out[i]!) * (x - i);
    };
  };
  const l = settle(aside[0]!, free[0]!);
  left.shift = (t) => -l(t);
  right.shift = settle(aside[1]!, free[1]!);
}
