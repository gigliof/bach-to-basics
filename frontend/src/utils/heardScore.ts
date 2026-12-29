/**
 * A recording as sheet music. All a recording gives is when each key went down
 * and up; here the notes get their beats and bars (heardRhythm.ts), their hands
 * and their written lengths, and become a score like any other.
 *
 * The sheet has the tidy rhythm; the notes keep the player's own timing, and
 * the tempo map follows the player beat by beat, so the two stay together.
 */
import type { MusicDocument, NoteEvent, TempoEvent } from "@bach-to-basics/shared";
import { assignHands } from "../hands/assign";
import { abcToMusicXml } from "./abc";
import { buildEasierMidi } from "./easier";
import { hearRhythm, keyOf, type HeardNote, type HeardRhythm } from "./heardRhythm";
import { playScore } from "./scoreDocument";
import {
  placeNotes,
  QUARTER,
  toAbc,
  type Bar,
  type Beat,
  type Grid,
  type Hand,
  type Placed,
} from "./writtenScore";

/** An octave, a twelfth and two octaves up: the loudest overtones of a key */
const OVERTONES = [12, 19, 24];

/**
 * Without the notes nobody played. A key's overtones are often taken for soft
 * notes that start with it. And a key still sounding seems to be struck again
 * when one of its overtones is played as a note: it only goes on.
 */
export function withoutGhosts(notes: HeardNote[]): HeardNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start).map((n) => ({ ...n }));
  const near = (i: number, before: number, after: number) => {
    const out: HeardNote[] = [];
    for (let j = i - 1; j >= 0 && sorted[i].start - sorted[j].start < before; j--)
      out.push(sorted[j]);
    for (let j = i + 1; j < sorted.length && sorted[j].start - sorted[i].start < after; j++)
      out.push(sorted[j]);
    return out;
  };
  const kept: HeardNote[] = [];
  const lastOf = new Map<number, HeardNote>();
  sorted.forEach((n, i) => {
    const under = (m: HeardNote) => OVERTONES.includes(n.midi - m.midi);
    if (near(i, 0.12, 0.03).some((m) => under(m) && n.velocity < m.velocity * 0.6)) return;
    const last = lastOf.get(n.midi);
    if (last && n.start - last.end < 0.06) {
      // Struck with the same higher key the time before too: an octave that's played
      const again = (m: HeardNote) =>
        sorted.some((o) => o.midi === m.midi && Math.abs(o.start - last.start) < 0.05);
      const stirred = near(i, 0.035, 0.035).some(
        (m) => OVERTONES.includes(m.midi - n.midi) && n.velocity < m.velocity && !again(m)
      );
      if (stirred) {
        last.end = Math.max(last.end, n.end);
        return;
      }
    }
    lastOf.set(n.midi, n);
    kept.push(n);
  });
  return kept;
}

/** The notes on the beats heard, and the bars these make */
function place(
  notes: HeardNote[],
  { beats: times, compound, perBar, pickup }: HeardRhythm
): { notes: Placed[]; grid: Grid; beat: number } {
  const beat = compound ? QUARTER * 1.5 : QUARTER;
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
  const sides = assignHands(sorted.map((n) => ({ ...n, hand: n.hand ?? "unknown", finger: null })));
  const beats = times
    .slice(0, -1)
    .map((from, i): Beat => ({ from, to: times[i + 1], tick: i * beat, length: beat, compound }));
  const { notes: placed, triplets } = placeNotes(
    sorted,
    new Map(sorted.map((n, i) => [n, sides[i] as Hand])),
    beats
  );
  const metre = compound ? `${perBar * 3}/8` : `${perBar}/4`;
  const last = Math.max(...placed.map((n) => n.tick));
  const bars: Bar[] = pickup ? [{ from: 0, to: pickup * beat, beat, compound, metre }] : [];
  for (let from = pickup * beat; !bars.length || from <= last; from += perBar * beat)
    bars.push({ from, to: from + perBar * beat, beat, compound, metre });
  return { notes: placed, grid: { bars, triplets }, beat };
}

// ── All of it ─────────────────────────────────────────────────────────────────

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * null: no beat could be heard in it. `played`: every note is known to have been
 * played (a MIDI file), so none is taken for an overtone.
 */
export function heardScore(
  id: string,
  title: string,
  all: HeardNote[],
  played = false
): MusicDocument | null {
  const heard = played ? all : withoutGhosts(all);
  const rhythm = hearRhythm(heard);
  if (!rhythm) return null;
  const { notes, grid, beat } = place(heard, rhythm);
  const { fifths, key } = keyOf(heard);
  const { beats } = rhythm;
  const quarters = beat / QUARTER;
  const usual = median(beats.slice(1).map((b, i) => b - beats[i]));
  const abc = toAbc({
    title,
    notes,
    grid,
    fifths,
    minor: key.scale === "minor",
    bpm: Math.round(60 / usual),
  });
  const xml = abcToMusicXml(abc)?.xml;
  if (!xml) return null;
  const doc = playScore(id, title, xml);
  if (!doc.notes.length) return null;

  const tempoMap: TempoEvent[] = beats.slice(0, -1).map((b, i) => ({
    tick: i * beat,
    bpm: (60 * quarters) / (beats[i + 1] - b),
  }));
  const struck = new Map(notes.map((n) => [`${n.tick}:${n.midi}`, n.heard]));
  const zero = beats[0];
  const performed: NoteEvent[] = doc.notes.map((n) => {
    const from = struck.get(`${n.startTick}:${n.midi}`);
    if (!from) return n;
    const startSeconds = Math.max(0, from.start - zero);
    return {
      ...n,
      velocity: from.velocity,
      startSeconds,
      endSeconds: Math.max(startSeconds + 0.05, from.end - zero),
    };
  });
  const timing = { ...doc, tempoMap, keySignature: key };
  const midi = buildEasierMidi(
    timing,
    performed.map((n) => ({
      midi: n.midi,
      tick: n.startTick,
      durationTick: n.durationTick,
      velocity: n.velocity,
      hand: n.hand as Hand,
    })),
    title
  );
  return {
    ...timing,
    midiBuffer: midi.slice().buffer as ArrayBuffer,
    notes: performed.sort((a, b) => a.startSeconds - b.startSeconds || a.midi - b.midi),
    totalDuration: performed.reduce((end, n) => Math.max(end, n.endSeconds), 0),
  };
}
