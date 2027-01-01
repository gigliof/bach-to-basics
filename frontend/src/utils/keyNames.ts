import type { KeySignature } from "@bach-to-basics/shared";

/**
 * A MIDI key signature says how many sharps or flats, and major or minor.
 * @tonejs/midi names it after the major key with those sharps or flats even
 * when it's minor (D minor comes as "F", minor). This gives the minor key's
 * own tonic.
 */
const MAJOR = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
const MINOR = ["Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#"];

export function minorTonicFromMajorName(majorName: string): string {
  const i = MAJOR.indexOf(majorName);
  return i < 0 ? majorName : MINOR[i]!;
}

/** The key with this many sharps (> 0) or flats (< 0) */
export const keyName = (fifths: number, scale: "major" | "minor"): string =>
  (scale === "minor" ? MINOR : MAJOR)[fifths + 7] ?? "C";

/** Its sharps (> 0) or flats (< 0) */
export function fifthsOf({ key, scale }: KeySignature): number {
  const i = (scale === "minor" ? MINOR : MAJOR).indexOf(key);
  return i < 0 ? 0 : i - 7;
}
