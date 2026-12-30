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

/** An octave, a twelfth, two octaves and so on up: the overtones of a key */
const OVERTONES = [12, 19, 24, 28, 31, 36];

/**
 * How much each thing says that a note heard wasn't played. Fitted to half of 25
 * studies turned into sound and heard again, plain and as in a room, and checked
 * on the other half: 9 in 100 of the notes kept there weren't played, instead of
 * 15, with as many of the others found.
 */
const DOUBT = {
  any: 0.61,
  /** For each 32 of its velocity (1-127), and of what it has over the notes around */
  velocity: -1.65,
  louder: -2.5,
  /** The key was still sounding: it may only go on */
  again: -1.28,
  /** For each 32 it's louder than before, and each doubling of how long it had sounded */
  againLouder: -1.65,
  againAfter: -1.41,
  /** One of its overtones is struck with it, which stirs its string */
  stirred: 1.24,
  againStirred: 1.35,
};
/** With more doubt than this it's left out: a note missed is worse than one too many */
const TOO_MUCH = 0.5;
/** Seconds: still sounding, struck together, and around it */
const STILL = 0.06;
const TOGETHER = 0.035;
const AROUND = 1;

/**
 * Without the notes nobody played. A key still sounding often seems to be struck
 * again when another is: it only goes on. The others are mostly soft overtones.
 */
export function withoutGhosts(notes: HeardNote[]): HeardNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const kept: HeardNote[] = [];
  /** Each key's last note, with what only seemed to be struck again */
  const lastOf = new Map<number, HeardNote>();
  let first = 0;
  sorted.forEach((n, i) => {
    while (n.start - sorted[first].start >= AROUND) first++;
    let sum = 0;
    let count = 0;
    let stirred = false;
    for (let j = first; j < sorted.length && sorted[j].start - n.start < AROUND; j++) {
      const m = sorted[j];
      if (j === i) continue;
      sum += m.velocity;
      count++;
      if (Math.abs(m.start - n.start) < TOGETHER && OVERTONES.includes(m.midi - n.midi))
        stirred = true;
    }
    const last = lastOf.get(n.midi);
    let doubt = DOUBT.any + (n.velocity / 32) * DOUBT.velocity;
    if (count) doubt += ((n.velocity - sum / count) / 32) * DOUBT.louder;
    if (stirred) doubt += DOUBT.stirred;
    const again = last && n.start - last.end < STILL;
    if (again) {
      doubt += DOUBT.again + ((n.velocity - last.velocity) / 32) * DOUBT.againLouder;
      doubt += Math.log2(Math.max(0.05, last.end - last.start)) * DOUBT.againAfter;
      if (stirred) doubt += DOUBT.againStirred;
    }
    if (doubt > TOO_MUCH) {
      if (again) last.end = Math.max(last.end, n.end);
      return;
    }
    const own = { ...n };
    lastOf.set(n.midi, own);
    kept.push(own);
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
