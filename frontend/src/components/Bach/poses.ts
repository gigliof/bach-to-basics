import type { TempoEvent } from "@bach-to-basics/shared";

/** What little Bach is doing. "ready": the baton is up, he waits for the player */
export type Pose =
  | "wave"
  | "walk"
  | "stand"
  | "asleep"
  | "think"
  | "listen"
  | "read"
  | "cheer"
  | "play"
  | "coffee"
  | "conduct"
  | "ready";

/** What he may be up to while no music plays */
export const SURPRISES: Pose[] = [
  "wave",
  "walk",
  "asleep",
  "think",
  "listen",
  "read",
  "cheer",
  "play",
  "coffee",
];
/** This many others come before he does the same again */
export const REST = 3;

/** Another surprise, none of the last ones in `recent` */
export function nextSurprise(recent: Pose[], random = Math.random): Pose {
  const resting = recent.slice(-REST);
  const fresh = SURPRISES.filter((p) => !resting.includes(p));
  return fresh[Math.floor(random() * fresh.length)]!;
}

/** Beats per minute at `seconds` into the piece, at its own speed */
export function tempoAt(seconds: number, tempoMap: TempoEvent[], ppq: number): number {
  let bpm = tempoMap[0]?.bpm ?? 120;
  let tick = 0;
  let left = seconds;
  for (const event of tempoMap) {
    left -= ((event.tick - tick) * 60) / (bpm * ppq);
    if (left < 0) break;
    bpm = event.bpm;
    tick = event.tick;
  }
  return bpm;
}
