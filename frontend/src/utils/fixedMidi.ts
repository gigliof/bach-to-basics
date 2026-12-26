/**
 * The song's MIDI file with the notes fixed on the sheet (utils/scoreFix.ts).
 * The file imported is kept as it was; the fixes are made on a copy to export,
 * so its tempo, pedal and dynamics stay.
 */
import { Midi } from "@tonejs/midi";
import type { MusicDocument } from "@bach-to-basics/shared";

/** Null: no notes fixed, the file is right as it is */
export function midiAsFixed(
  doc: Pick<MusicDocument, "midiBuffer" | "notes" | "scoreSnapshot">
): Uint8Array | null {
  if (!doc.midiBuffer || !doc.scoreSnapshot) return null;
  const midi = new Midi(doc.midiBuffer);
  const now = new Map(doc.notes.map((n) => [n.id, n]));
  // Each note of the file is one of those the song was imported with
  const key = (midi: number, tick: number) => `${midi}@${tick}`;
  const imported = new Map<string, string[]>();
  for (const n of doc.scoreSnapshot.notes) {
    const k = key(n.midi, n.startTick);
    const ids = imported.get(k);
    if (ids) ids.push(n.id);
    else imported.set(k, [n.id]);
  }
  for (const track of midi.tracks)
    track.notes = track.notes.filter((n) => {
      const id = imported.get(key(n.midi, n.ticks))?.shift();
      if (id === undefined) return true;
      const fixed = now.get(id);
      if (!fixed) return false;
      n.midi = fixed.midi;
      n.ticks = fixed.startTick;
      n.durationTicks = fixed.durationTick;
      return true;
    });
  return midi.toArray();
}
