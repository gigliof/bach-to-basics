// Web Worker: parses MIDI ArrayBuffer --> NoteEvent[] + metadata
// Uses @tonejs/midi for parsing (synchronous, no nested worker issues).

import { Midi } from "@tonejs/midi";
import type {
  NoteEvent,
  TempoEvent,
  TimeSignatureEvent,
  MusicDocument,
  KeySignature,
  SustainRange,
} from "@bach-to-basics/shared";
import { midiToPitch } from "@bach-to-basics/shared";
import { assignHandsToTracks } from "../utils/handAssignment";
import { heardScore } from "../utils/heardScore";
import { withSheet } from "../utils/midiScore";
import { minorTonicFromMajorName } from "../utils/keyNames";

/** Several times the longest piano pieces; far more would freeze the app */
const MAX_NOTES = 100_000;

interface Request {
  buffer: ArrayBuffer;
  id: string;
  title: string;
  /**
   * What to write its sheet music from: a MIDI "file", or a "recording"
   * transcribed from audio (only the notes' times count, the rest is found
   * here). Without it there's none: the music comes from a score.
   */
  sheet?: "file" | "recording";
}

self.onmessage = (e: MessageEvent<Request>) => {
  const { buffer, id, sheet } = e.data;
  // L5 - strip control characters that could corrupt downstream metadata
  const title = e.data.title.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 200);

  try {
    const midi = new Midi(buffer);
    const count = midi.tracks.reduce((sum, t) => sum + t.notes.length, 0);
    if (count > MAX_NOTES) throw new Error("This file has too many notes to practise.");
    const ppq = midi.header.ppq;

    // ── Tempo map ────────────────────────────────────────────────────────────
    const tempoMap: TempoEvent[] = midi.header.tempos.map((t) => ({
      tick: t.ticks,
      bpm: t.bpm,
    }));
    if (tempoMap.length === 0) tempoMap.push({ tick: 0, bpm: 120 });

    // ── Time signatures ──────────────────────────────────────────────────────
    const timeSignatures: TimeSignatureEvent[] = midi.header.timeSignatures.map((ts) => ({
      tick: ts.ticks,
      numerator: ts.timeSignature[0]!,
      denominator: ts.timeSignature[1]!,
    }));
    if (timeSignatures.length === 0) timeSignatures.push({ tick: 0, numerator: 4, denominator: 4 });

    // ── Key signature ────────────────────────────────────────────────────────
    // @tonejs/midi exposes header.keySignatures as { ticks, key, scale }[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawKeySigs: any[] = (midi.header as any).keySignatures ?? [];
    let keySignature: KeySignature | null = null;
    if (rawKeySigs.length > 0) {
      const first = rawKeySigs[0];
      // L5 - sanitize key field: allow only valid key-signature characters
      const rawKey = String(first.key ?? "C");
      const safeKey = rawKey.replace(/[^A-Ga-g#b]/g, "").slice(0, 3) || "C";
      const minor = first.scale === "minor";
      keySignature = {
        // A minor key comes named after its relative major: D minor as "F"
        key: minor ? minorTonicFromMajorName(safeKey) : safeKey,
        scale: minor ? "minor" : "major",
      };
    }

    // ── Note events ──────────────────────────────────────────────────────────
    const notes: NoteEvent[] = [];
    let idCounter = 0;

    // Hand per track, ignoring note-less tracks (e.g. a leading tempo track)
    const trackHands = assignHandsToTracks(midi.tracks.map((t) => t.notes.map((n) => n.midi)));

    for (let trackIdx = 0; trackIdx < midi.tracks.length; trackIdx++) {
      const track = midi.tracks[trackIdx]!;
      const hand = trackHands[trackIdx]!;

      for (const note of track.notes) {
        if (note.midi > 127) continue; // only in a damaged file
        notes.push({
          id: `n${idCounter++}`,
          midi: note.midi,
          pitch: midiToPitch(note.midi),
          startTick: note.ticks,
          durationTick: note.durationTicks,
          startSeconds: note.time, // @tonejs/midi computes this
          endSeconds: note.time + note.duration,
          hand,
          finger: null,
          velocity: Math.round(note.velocity * 127),
          channel: 0,
        });
      }
    }

    notes.sort((a, b) => a.startSeconds - b.startSeconds);

    const totalDuration = notes.reduce((end, n) => Math.max(end, n.endSeconds), 0);
    if (!Number.isFinite(totalDuration)) throw new Error("Bad MIDI file: it has no time");

    // ── Sustain pedal (CC64) to sustain ranges ───────────────────────────────
    // @tonejs/midi normalises CC values to 0-1; ≥0.5 means pedal is depressed.
    const sustainRanges: SustainRange[] = [];
    const allCC64: { time: number; value: number }[] = [];
    for (const track of midi.tracks) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cc64: any[] = (track.controlChanges as any)[64] ?? [];
      for (const cc of cc64) {
        allCC64.push({ time: cc.time as number, value: cc.value as number });
      }
    }
    allCC64.sort((a, b) => a.time - b.time);

    let sustainStart: number | null = null;
    for (const cc of allCC64) {
      const isOn = cc.value >= 0.5;
      if (isOn && sustainStart === null) {
        sustainStart = cc.time;
      } else if (!isOn && sustainStart !== null) {
        sustainRanges.push({ startSeconds: sustainStart, endSeconds: cc.time });
        sustainStart = null;
      }
    }
    if (sustainStart !== null) {
      sustainRanges.push({ startSeconds: sustainStart, endSeconds: totalDuration });
    }

    const doc: MusicDocument = {
      id,
      title,
      sourceType: "midi",
      musicXml: null,
      midiBuffer: buffer,
      notes,
      tempoMap,
      timeSignatures,
      totalDuration,
      ppq,
      keySignature,
      youtubeId: null,
      youtubeSyncOffset: 0,
      fingeringVersion: "none",
      sustainRanges,
    };

    const withMusic =
      sheet === "recording" ? writeDown(doc) : sheet === "file" ? fromFile(doc) : null;
    self.postMessage({ ok: true, doc: withMusic ?? doc });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};

function fromFile(doc: MusicDocument): MusicDocument | null {
  try {
    return withSheet(doc);
  } catch (err) {
    console.warn(err);
    return null;
  }
}

function writeDown({ id, title, notes }: MusicDocument): MusicDocument | null {
  try {
    return heardScore(
      id,
      title,
      notes.map((n) => ({
        midi: n.midi,
        start: n.startSeconds,
        end: n.endSeconds,
        velocity: n.velocity,
      }))
    );
  } catch (err) {
    console.warn(err);
    return null;
  }
}
