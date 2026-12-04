/**
 * Shows the sheet music in the key it's played in when Transpose is on.
 *
 * Only the drawing changes: each staff gets a display offset (notes are drawn
 * that many semitones higher or lower) and each bar the matching key
 * signature. The notes' sounding pitch (`realValue`) is left alone, so the
 * overlays that match sheet notes to the song (fingering, hover, Pencil) keep
 * working. Calling it again with 0 restores the score as written.
 */
import type * as AlphaTab from "@coderline/alphatab";

type Score = AlphaTab.model.Score;
type Bar = AlphaTab.model.Bar;
type Note = AlphaTab.model.Note;

/**
 * The key signature (sharps > 0, flats < 0) moved by `semitones`, spelled with
 * the fewest accidentals. F♯ / G♭ major (six either way) follows `useFlats`.
 */
export function transposeKeySignature(
  keySignature: number,
  semitones: number,
  useFlats: boolean
): number {
  if (semitones % 12 === 0) return keySignature;
  // One semitone up is seven steps round the circle of fifths
  let k = (((keySignature + 7 * semitones) % 12) + 12) % 12; // 0..11 sharps
  if (k > 6) k -= 12; // 7..11 sharps read better as 5..1 flats
  if (k === 6 && useFlats) k = -6;
  return k;
}

/** What each bar and note held before the first transposition */
const writtenKey = new WeakMap<Bar, number>();
const writtenAccidental = new WeakMap<Note, number>();

export function applySheetTranspose(score: Score, semitones: number, useFlats: boolean): void {
  for (const track of score.tracks)
    for (const staff of track.staves) {
      if (staff.isPercussion) continue;
      staff.displayTranspositionPitch = semitones ? -semitones : 0;
      for (const bar of staff.bars) {
        if (!writtenKey.has(bar)) writtenKey.set(bar, bar.keySignature);
        bar.keySignature = transposeKeySignature(writtenKey.get(bar)!, semitones, useFlats);
        for (const voice of bar.voices)
          for (const beat of voice.beats)
            for (const note of beat.notes) {
              // An accidental written for the original key (e.g. a forced flat)
              // would be wrong in the new one: let the key decide the spelling.
              if (!writtenAccidental.has(note)) writtenAccidental.set(note, note.accidentalMode);
              note.accidentalMode = (
                semitones === 0 ? writtenAccidental.get(note)! : 0
              ) as Note["accidentalMode"];
            }
      }
    }
}

const PITCH_CLASS: Record<string, number> = {
  C: 0,
  "B#": 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  "E#": 5,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};
// The usual name of each key (the one with the fewest accidentals); index 6
// is F♯ / G♭ (major) or F♯ / E♭ (minor, as written in most scores)
const MAJOR = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

/** The key's root name moved by `semitones` ("E", -4 -> "C"), as in the status bar */
export function transposeKeyName(
  key: string,
  scale: "major" | "minor",
  semitones: number,
  useFlats: boolean
): string {
  const pc = PITCH_CLASS[key];
  if (pc === undefined || semitones % 12 === 0) return key;
  const next = (((pc + semitones) % 12) + 12) % 12;
  if (scale === "major" && next === 6 && useFlats) return "Gb";
  return (scale === "major" ? MAJOR : MINOR)[next];
}
