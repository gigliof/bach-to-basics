/**
 * Nearby keys that are easier to play a piece in: the ones with far fewer
 * notes on black keys. Its notes are counted, not the sharps or flats of its
 * key: a piece can change key on the way, or be full of accidentals.
 */
import type { KeySignature, NoteEvent } from "@bach-to-basics/shared";
import { isBlackKey } from "@bach-to-basics/shared";
import { keyLabel } from "./musicTheory";
import { transposeKeyName } from "./sheetTranspose";

/** As far as it may go, in semitones: it should still sound like the piece */
const FARTHEST = 3;
/** Of the black keys there were, at most this many are left in an easier key */
const LEFT = 2 / 3;
/** And in the nearer one, when there's another that's easier still */
const LEFT_NEARER = 1 / 2;
/** With fewer black keys than this, it's easy as it is */
const FEW = 0.1;
const LOWEST = 21;
const HIGHEST = 108;

type Pitch = Pick<NoteEvent, "midi">;

/** How many of the notes are on black keys, 0 to 1 */
export const blackShare = (notes: Pitch[], semitones: number) =>
  notes.length ? notes.filter((n) => isBlackKey(n.midi + semitones)).length / notes.length : 0;

/** The semitones to move it by: none, one or two ways, the nearer first */
export function easierKeys(notes: Pitch[]): number[] {
  const written = blackShare(notes, 0);
  if (written < FEW) return [];
  const range = notes.reduce(
    ([low, high], { midi }) => [Math.min(low!, midi), Math.max(high!, midi)],
    [HIGHEST, LOWEST]
  );
  const ways = Array.from({ length: 2 * FARTHEST + 1 }, (_, i) => i - FARTHEST)
    .filter((t) => t !== 0 && range[0]! + t >= LOWEST && range[1]! + t <= HIGHEST)
    .map((t) => ({ t, share: blackShare(notes, t) }))
    .filter(({ share }) => share <= written * LEFT)
    .sort((a, b) => a.share - b.share || Math.abs(a.t) - Math.abs(b.t));
  const [best] = ways;
  if (!best) return [];
  const nearer = ways.find(
    ({ t, share }) => Math.abs(t) < Math.abs(best.t) && share <= written * LEFT_NEARER
  );
  return nearer ? [nearer.t, best.t] : [best.t];
}

/** "2 semitones up" */
export const semitonesLabel = (t: number) =>
  `${Math.abs(t)} semitone${Math.abs(t) === 1 ? "" : "s"} ${t > 0 ? "up" : "down"}`;

/** "E♭ major"; for a song that doesn't say its key, how far it moves */
export function keyChoiceLabel(key: KeySignature | null, t: number, useFlats: boolean): string {
  if (!key) return t === 0 ? "As written" : `${Math.abs(t)} ${t > 0 ? "up" : "down"}`;
  return `${keyLabel(transposeKeyName(key.key, key.scale, t, useFlats))} ${key.scale}`;
}
