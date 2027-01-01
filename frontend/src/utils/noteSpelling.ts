/**
 * Whether each black key is called by its sharp or its flat, from the key of
 * the piece: B♭ in F major, A♯ in B major. Without a key, or in C major, the
 * "Use flats" setting decides.
 */
import type { KeySignature } from "@bach-to-basics/shared";
import { transposeKeyName } from "./sheetTranspose";

const BLACK = [1, 3, 6, 8, 10];
const ALL_FLATS = BLACK.reduce((mask, pc) => mask | (1 << pc), 0);

/** Sharps (positive) or flats (negative) of a major key */
function fifthsOf(tonic: string): number | null {
  if (!tonic) return null;
  const natural = "FCGDAEB".indexOf(tonic[0]!.toUpperCase());
  if (natural < 0) return null;
  const alter = /[#♯]/.test(tonic) ? 7 : /^.[b♭]/.test(tonic) ? -7 : 0;
  return natural - 1 + alter;
}

/**
 * The pitch classes called by their flat, one bit each. `semitones` is the
 * Transpose setting: the key that counts is the one that sounds.
 */
export function flatPitches(
  key: KeySignature | null | undefined,
  semitones: number,
  useFlats: boolean
): number {
  const preferred = useFlats ? ALL_FLATS : 0;
  if (!key) return preferred;
  const tonic = fifthsOf(transposeKeyName(key.key, key.scale, semitones, useFlats));
  if (tonic === null) return preferred;
  const minor = key.scale === "minor";
  const signature = minor ? tonic - 3 : tonic;
  if (signature === 0 && !minor) return preferred;
  if (signature > 0) return 0;
  if (!minor) return ALL_FLATS;
  // Minor keys raise notes on the way to the tonic and the dominant: C♯ in D minor
  let mask = 0;
  for (const pc of BLACK) {
    // Its place as a sharp on the circle of fifths, F♯ being 6
    const sharp = 6 + (((((pc - 6) * 7) % 12) + 12) % 12);
    if (sharp > tonic + 6) mask |= 1 << pc;
  }
  return mask;
}

export const isFlat = (flats: number, midi: number) => ((flats >> (midi % 12)) & 1) === 1;
