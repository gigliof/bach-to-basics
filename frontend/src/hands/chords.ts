/** The notes as the hands see them, and those played together */
import type { FingerNumber, Side } from "./kinematics";

/** A note as the hands see it: times in song seconds */
export interface HandNote {
  midi: number;
  start: number;
  end: number;
  /** The song's own hand and finger, if it has them */
  hand: Side | "unknown";
  finger: FingerNumber | null;
}

/** Notes starting within this time are one chord */
export const TOGETHER = 0.04;
export interface Chord<N extends HandNote = HandNote> {
  t: number;
  /** Lowest first */
  notes: N[];
}

/** `notes` must be sorted by start */
export function chordsOf<N extends HandNote>(notes: N[]): Chord<N>[] {
  const chords: Chord<N>[] = [];
  for (const n of notes) {
    const last = chords[chords.length - 1];
    if (last && n.start - last.t <= TOGETHER) last.notes.push(n);
    else chords.push({ t: n.start, notes: [n] });
  }
  for (const c of chords) c.notes.sort((a, b) => a.midi - b.midi);
  return chords;
}
