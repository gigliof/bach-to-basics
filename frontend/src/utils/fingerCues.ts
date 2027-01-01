import type { NoteEvent } from "@bach-to-basics/shared";

export type CueHand = "left" | "right" | "unknown";
export interface FingerCue {
  finger: number;
  hand: CueHand;
}

/** Longest note we look back for when finding notes still sounding (seconds). */
const MAX_LOOKBACK = 12;
/** How far ahead to look for a hand's next note (seconds). */
const LOOKAHEAD = 20;
const EPS = 1e-3;

/**
 * Which keys should show a finger badge at time `t` (seconds), keyed by the
 * (transposed) MIDI number:
 * - notes still sounding at `t`, and
 * - for each hand, the next note group (every note sharing the earliest start
 *   after `t`), so the player sees the finger before having to play it.
 * Only notes with a known finger get a badge; a hand whose next group has no
 * fingering simply shows nothing. Hands switched off in the app are skipped.
 *
 * `notes` must be sorted by startSeconds (as MusicDocument.notes are).
 */
export function computeFingerCues(
  notes: readonly NoteEvent[],
  t: number,
  opts: { transpose: number; activeHands: ReadonlySet<"left" | "right"> }
): Map<number, FingerCue> {
  const cues = new Map<number, FingerCue>();
  const handOf = (n: NoteEvent): CueHand =>
    n.hand === "left" || n.hand === "right" ? n.hand : "unknown";
  const shown = (n: NoteEvent) => {
    const h = handOf(n);
    return h === "unknown" || opts.activeHands.has(h);
  };
  const key = (n: NoteEvent) => Math.max(21, Math.min(108, n.midi + opts.transpose));
  const put = (n: NoteEvent) => {
    if (n.finger === null || n.finger === undefined || !shown(n)) return;
    const k = key(n);
    if (!cues.has(k)) cues.set(k, { finger: Number(n.finger), hand: n.fingerHand ?? handOf(n) });
  };

  // First note starting after t (binary search)
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid]!.startSeconds <= t + EPS) lo = mid + 1;
    else hi = mid;
  }

  // Notes still sounding at t (started at or before t, not yet ended)
  for (let i = lo - 1; i >= 0 && notes[i]!.startSeconds > t - MAX_LOOKBACK; i--) {
    if (notes[i]!.endSeconds > t + EPS) put(notes[i]!);
  }

  // The next group for each hand. Stop once both hands have their group (or
  // after LOOKAHEAD seconds, for single-hand pieces and long rests).
  const nextStart = new Map<CueHand, number>();
  for (let i = lo; i < notes.length; i++) {
    const n = notes[i]!;
    if (n.startSeconds > t + LOOKAHEAD) break;
    if (!shown(n)) continue;
    const h = handOf(n);
    const start = nextStart.get(h);
    if (start === undefined) nextStart.set(h, n.startSeconds);
    else if (n.startSeconds > start + EPS) {
      const l = nextStart.get("left");
      const r = nextStart.get("right");
      if (l !== undefined && r !== undefined && n.startSeconds > Math.max(l, r) + EPS) break;
      continue;
    }
    put(n);
  }
  return cues;
}

/** A compact signature of a cue set, to skip redraws when nothing changed. */
export function cueSignature(cues: Map<number, FingerCue>): string {
  return [...cues.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, c]) => `${k}:${c.finger}${c.hand[0]}`)
    .join(",");
}
