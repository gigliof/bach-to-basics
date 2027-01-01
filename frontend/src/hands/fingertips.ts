/** What the fingers do: reach for their keys, press them, and lift again */
import { Matrix4, Vector3 } from "three";
import { BLACK_HEIGHT, bump, keyX, smooth } from "./geometry";
import { FINGERS, PAD, perFinger, type FingerNumber, type Hand } from "./kinematics";
import { type PlayedNote } from "./stops";
import { PRESS, landing, placeWrist, wristMatrix } from "./wrist";

/** How far down a note's key is at `t` (0 to 1) */
export const keyTravel = (n: { down: number; up: number }, t: number) =>
  smooth((t - n.down + 0.045) / 0.065) * (1 - smooth((t - n.up + 0.02) / 0.1));

/** The fingertips at any moment, for a hand that's at `root`, and how far down each presses */
export function fingertips(hand: Hand, notes: PlayedNote[]) {
  const s = hand.side === "right" ? 1 : -1;
  const byFinger = perFinger((f) => notes.filter((n) => n.finger === f));
  const longest = perFinger((f) => Math.max(0, ...byFinger[f].map((n) => n.up - n.down)));
  /** Fingertips of a hand at rest over five white keys, relative to the wrist */
  const relaxed = (() => {
    const five = [60, 62, 64, 65, 67];
    if (s < 0) five.reverse();
    const at = perFinger((f) => landing(five[f - 1]!, f, false));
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
      if (own[mid]!.down - t > 0.5) hi = mid;
      else lo = mid + 1;
    }
    const now: { n: PlayedNote; down: number; before: number }[] = [];
    for (let i = lo - 1; i >= 0 && t - own[i]!.down < longest[f] + 0.4; i--)
      if (t - own[i]!.up <= 0.4)
        now.push({ n: own[i]!, down: keyTravel(own[i]!, t), before: own[i - 1]?.up ?? -9 });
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

  return (t: number, root: Matrix4) => {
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
    return { tips, press };
  };
}
