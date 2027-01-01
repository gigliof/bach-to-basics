/**
 * The sustain pedal written in a MIDI file, applied to playback.
 *
 * A key let go while the pedal is down keeps sounding until the pedal comes
 * up, as on a piano. Playing the same key again stops the old sound first
 * (the string is struck again), so sustained repeats don't pile up.
 *
 * Only the sound changes: the keys and falling notes still let go when the
 * note ends (the "Sustained note ghost" overlay shows the held sound).
 */
import type { NoteEvent, SustainRange } from "@bach-to-basics/shared";

/** A release this close after the pedal goes down still counts as pedalled (seconds) */
const PEDAL_SLACK = 0.005;

/**
 * When each pedalled note's sound should stop, in document seconds. Only
 * notes the pedal lengthens are listed; every other note stops at its end.
 */
export function pedalReleaseTimes(
  notes: NoteEvent[],
  ranges: SustainRange[] | undefined
): Map<string, number> {
  const out = new Map<string, number>();
  if (!ranges?.length || !notes.length) return out;
  const sorted = [...ranges].sort((a, b) => a.startSeconds - b.startSeconds);

  // The pedal range holding time t: the last one starting at or before it
  const rangeAt = (t: number): SustainRange | null => {
    let lo = 0;
    let hi = sorted.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid]!.startSeconds <= t + PEDAL_SLACK) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const r = found >= 0 ? sorted[found] : null;
    return r && t < r.endSeconds ? r : null;
  };

  // The next start of each pitch, to cut a sustained note when its key is struck again
  const byPitch = new Map<number, NoteEvent[]>();
  for (const n of notes) {
    const list = byPitch.get(n.midi);
    if (list) list.push(n);
    else byPitch.set(n.midi, [n]);
  }
  for (const list of byPitch.values()) {
    list.sort((a, b) => a.startSeconds - b.startSeconds);
    for (let i = 0; i < list.length; i++) {
      const n = list[i]!;
      const range = rangeAt(n.endSeconds);
      if (!range) continue;
      let next = Infinity;
      for (let j = i + 1; j < list.length; j++)
        if (list[j]!.startSeconds > n.startSeconds) {
          next = list[j]!.startSeconds;
          break;
        }
      const release = Math.min(range.endSeconds, next);
      if (release > n.endSeconds) out.set(n.id, release);
    }
  }
  return out;
}
