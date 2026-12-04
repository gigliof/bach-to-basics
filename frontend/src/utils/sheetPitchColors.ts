/**
 * Colours each notehead (and its sharp / flat) on the sheet by pitch.
 *
 * alphaTab is loaded lazily, so its module is passed in rather than imported.
 * The colours go on the score model; call api.render() afterwards when the
 * score is already on screen.
 */
import type * as AlphaTab from "@coderline/alphatab";
import { sheetNoteColor, type SheetSurface } from "./pitchColors";

type AlphaTabModule = typeof AlphaTab;
type Score = AlphaTab.model.Score;
type Note = AlphaTab.model.Note;

function forEachNote(score: Score, fn: (note: Note) => void) {
  for (const track of score.tracks)
    for (const staff of track.staves) {
      if (staff.isPercussion) continue;
      for (const bar of staff.bars)
        for (const voice of bar.voices) for (const beat of voice.beats) beat.notes.forEach(fn);
    }
}

/**
 * Colour every note for this surface, or take the colours off (null).
 * Only the notehead and accidental are touched: stems, beams and the rest of
 * the notation stay black, as in MuseScore's coloured notes.
 */
export function applySheetPitchColors(
  at: AlphaTabModule,
  score: Score,
  surface: SheetSurface | null,
  /** Semitones the sheet is drawn transposed by: notes take the colour of the pitch shown */
  transpose = 0
): void {
  const { NoteStyle, NoteSubElement, Color } = at.model;
  const parts = [
    NoteSubElement.StandardNotationNoteHead,
    NoteSubElement.StandardNotationAccidentals,
  ];
  const cache = new Map<number, AlphaTab.model.Color>();
  forEachNote(score, (note) => {
    if (!surface) {
      for (const p of parts) note.style?.colors.delete(p);
      return;
    }
    const midi = note.realValue + transpose;
    let color = cache.get(midi);
    if (!color) {
      const n = parseInt(sheetNoteColor(midi, surface).slice(1), 16);
      color = new Color((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, 255);
      cache.set(midi, color);
    }
    if (!note.style) note.style = new NoteStyle();
    for (const p of parts) note.style.colors.set(p, color);
  });
}
