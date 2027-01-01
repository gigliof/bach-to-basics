/** Finger numbers for a whole song: the ones the 3D hands would play it with. */
import type { NoteEvent } from "@bach-to-basics/shared";
import { assignFingers, assignHands, nearestOthers, withoutDoubles } from "./assign";
import { TOGETHER, chordsOf, type HandNote } from "./chords";
import type { Side } from "./kinematics";

interface Placed {
  start: number;
  side: Side;
  finger: HandNote["finger"];
}

/**
 * `notes` with a finger on each. Fingers they already have are kept, and the
 * others fit around them. A note the other hand has to play (a chord too wide
 * for one, say) gets that hand's finger, and says so in `fingerHand`.
 */
export function fingerSong(notes: NoteEvent[]): NoteEvent[] {
  const all = notes
    .map((n): HandNote => ({
      midi: n.midi,
      start: n.startSeconds,
      end: n.endSeconds,
      hand: n.hand,
      finger: n.finger,
    }))
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  const played = withoutDoubles(all);
  if (!played.length) return notes;
  const sides = assignHands(played);
  const placed = new Map<number, Placed[]>(played.map((n) => [n.midi, []]));
  for (const side of ["left", "right"] as const) {
    const chords = chordsOf(played.filter((_, i) => sides[i] === side));
    const others = played.filter((_, i) => sides[i] !== side);
    const fingers = assignFingers(
      chords,
      side,
      nearestOthers(chords, others, side === "right" ? 1 : -1)
    );
    chords.forEach((c, i) =>
      c.notes.forEach((n, j) =>
        placed.get(n.midi)!.push({ start: n.start, side, finger: fingers[i]![j]! })
      )
    );
  }
  return notes.map((n) => {
    const { fingerHand: _, ...note } = n;
    if (n.finger) return note;
    // A key both hands play has one finger, for both notes
    const near = (p: Placed) => Math.abs(p.start - n.startSeconds);
    const own = placed
      .get(n.midi)
      ?.filter((p) => near(p) <= TOGETHER)
      .reduce<Placed | null>((best, p) => (best && near(best) <= near(p) ? best : p), null);
    if (!own?.finger) return note;
    const moved = n.hand !== own.side;
    return { ...note, finger: own.finger, ...(moved && { fingerHand: own.side }) };
  });
}
