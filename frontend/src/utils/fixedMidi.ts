/**
 * The song's MIDI file with the notes fixed on the sheet (utils/scoreFix.ts).
 * The file imported is kept as it was; the fixes are made on a copy to export,
 * so its tempo, pedal and dynamics stay.
 */
import { Midi } from "@tonejs/midi";
import type { MusicDocument } from "@bach-to-basics/shared";
import { keySignatureFifths, withKeySignatures } from "./easier";

/** Null: no notes fixed, the file is right as it is */
export function midiAsFixed(
  doc: Pick<
    MusicDocument,
    "midiBuffer" | "notes" | "scoreSnapshot" | "tempoMap" | "timeSignatures" | "keySignature"
  >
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
  // How far each moment moved: with its bar, when the time signature changed
  const was = doc.scoreSnapshot;
  // Written twice or half as long (scoreBars.ts): the tempo says by how much
  const scale =
    (doc.tempoMap[0]?.bpm ?? 120) / (was.tempoMap?.[0]?.bpm ?? doc.tempoMap[0]?.bpm ?? 120);
  const retimed =
    scale !== 1 || JSON.stringify(was.timeSignatures) !== JSON.stringify(doc.timeSignatures);
  const moves = was.notes
    .flatMap((n) => {
      const to = now.get(n.id)?.startTick;
      return to === undefined ? [] : [{ tick: n.startTick, by: to - n.startTick * scale }];
    })
    .sort((a, b) => a.tick - b.tick);
  const move = (tick: number) => {
    if (!retimed) return tick;
    let lo = 0;
    let hi = moves.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (moves[mid]!.tick > tick) hi = mid;
      else lo = mid + 1;
    }
    return Math.max(0, Math.round(tick * scale) + (moves[lo - 1]?.by ?? 0));
  };

  const trackOf = new Map<string, number>();
  midi.tracks.forEach((track, t) => {
    track.notes = track.notes.filter((n) => {
      const id = imported.get(key(n.midi, n.ticks))?.shift();
      if (id === undefined) {
        n.ticks = move(n.ticks);
        return true;
      }
      trackOf.set(id, t);
      const fixed = now.get(id);
      if (!fixed) return false;
      n.midi = fixed.midi;
      n.ticks = fixed.startTick;
      n.durationTicks = fixed.durationTick;
      return true;
    });
    if (!retimed) return;
    for (const changes of Object.values(track.controlChanges))
      for (const c of changes) c.ticks = move(c.ticks);
    for (const bend of track.pitchBends) bend.ticks = move(bend.ticks);
  });

  // The notes added go with those of the same hand
  const known = new Set(was.notes.map((n) => n.id));
  for (const n of doc.notes) {
    if (known.has(n.id)) continue;
    const like = doc.notes.find((o) => o.hand === n.hand && trackOf.has(o.id));
    const track = midi.tracks[like ? trackOf.get(like.id)! : 0] ?? midi.addTrack();
    track.addNote({
      midi: n.midi,
      ticks: n.startTick,
      durationTicks: n.durationTick,
      velocity: n.velocity / 127,
    });
  }

  const { header } = midi;
  if (retimed) {
    header.timeSignatures = doc.timeSignatures.map((t) => ({
      ticks: t.tick,
      timeSignature: [t.numerator, t.denominator],
    }));
    if (scale !== 1 && !header.tempos.length) header.tempos.push({ ticks: 0, bpm: 120 });
    for (const t of header.tempos) {
      t.ticks = move(t.ticks);
      t.bpm *= scale;
    }
  }
  const signatures = header.keySignatures.map((k) => ({
    // (the reader names a minor key after its major one)
    fifths: keySignatureFifths(k.key, "major"),
    minor: k.scale === "minor",
  }));
  const written = doc.keySignature;
  if (written && JSON.stringify(written) !== JSON.stringify(was.keySignature)) {
    if (!header.keySignatures.length)
      header.keySignatures.push({ ticks: 0, key: "C", scale: written.scale });
    signatures[0] = {
      fifths: keySignatureFifths(written.key, written.scale),
      minor: written.scale === "minor",
    };
  }
  if (retimed) for (const k of header.keySignatures) k.ticks = move(k.ticks);
  return withKeySignatures(midi.toArray(), signatures);
}
