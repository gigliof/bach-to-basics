/**
 * A MIDI file as sheet music, without the server. A file made from a score has
 * its beats, bars and lengths in it: they only have to be written down. One
 * played freely, whose bars mean nothing, is followed by ear like a recording.
 */
import type { KeySignature, MusicDocument, TimeSignatureEvent } from "@bach-to-basics/shared";
import { assignHands } from "../hands/assign";
import { abcToMusicXml } from "./abc";
import { keyOf, type HeardNote } from "./heardRhythm";
import { heardScore } from "./heardScore";
import { fifthsOf } from "./keyNames";
import { placeNotes, QUARTER, toAbc, type Bar, type Beat, type Hand } from "./writtenScore";

/** More bars than this aren't a piece to read */
const MOST_BARS = 3000;

const near = (at: number, places: number[], within: number) =>
  places.some((p) => Math.abs(p - at) <= within);

/** Eighths, triplets, 16ths, 32nds and triplets of 16ths of a quarter note */
const PLACES = [0, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 5 / 6, 7 / 8, 1];

/** The notes keep to the file's beats: written there, or played to its click */
export function keepsToBeats(quarters: number[]): boolean {
  if (!quarters.length) return false;
  const share = (places: number[], within: number) =>
    quarters.filter((q) => near(q - Math.floor(q), places, within)).length / quarters.length;
  return share(PLACES, 0.02) >= 0.8 || share([0, 1 / 2, 1], 0.08) >= 0.6;
}

const inThrees = ({ numerator, denominator }: TimeSignatureEvent) =>
  denominator >= 8 && numerator % 3 === 0;

/** The bars up to `end`, in ticks of the page; null if a metre can't be written */
function barsOf(metres: TimeSignatureEvent[], ppq: number, end: number): Bar[] | null {
  const bars: Bar[] = [];
  const at = (m: TimeSignatureEvent) => (m.tick * QUARTER) / ppq;
  for (let i = 0, from = 0; from < end || !bars.length;) {
    while (metres[i + 1] && at(metres[i + 1]!) <= from + 1) i++;
    const { numerator, denominator } = metres[i]!;
    if (numerator < 1 || ![1, 2, 4, 8, 16].includes(denominator)) return null;
    const compound = inThrees(metres[i]!);
    const unit = (QUARTER * 4) / denominator;
    const beat = compound ? unit * 3 : Math.min(unit, QUARTER);
    let to = from + numerator * unit;
    let metre = `${numerator}/${denominator}`;
    // Cut short by the next metre: a bar of its own length
    const change = metres[i + 1] ? at(metres[i + 1]!) : Infinity;
    if (change < to - 1) {
      const type = [4, 8, 16].find((t) => (change - from) % ((QUARTER * 4) / t) === 0);
      if (type) {
        to = change;
        metre = `${((to - from) * type) / (QUARTER * 4)}/${type}`;
        const short = Math.min(beat, (QUARTER * 4) / type);
        bars.push({ from, to, beat: short, compound: false, metre });
        from = to;
        continue;
      }
    }
    bars.push({ from, to, beat, compound, metre });
    if (bars.length > MOST_BARS) return null;
    from = to;
  }
  return bars;
}

/**
 * How much of its length a note sounds: files made from a score often let go
 * a little early. Told by the notes that last until about the next one.
 */
function gateOf(notes: { start: number; end: number; hand: Hand }[]): number {
  const shares: number[] = [];
  for (const hand of ["right", "left"]) {
    const mine = notes.filter((n) => n.hand === hand);
    const starts = [...new Set(mine.map((n) => n.start))];
    const after = new Map(starts.map((t, i) => [t, starts[i + 1]]));
    for (const n of mine) {
      const share = (n.end - n.start) / (after.get(n.start)! - n.start);
      if (share > 0.76 && share <= 1.001) shares.push(share);
    }
  }
  if (shares.length < notes.length * 0.1) return 1;
  shares.sort((a, b) => a - b);
  return shares[Math.floor(shares.length / 2)]!;
}

/** The file's key, unless it's the C major of a file that doesn't say */
function keyFor(doc: MusicDocument, notes: HeardNote[]): { fifths: number; key: KeySignature } {
  const heard = keyOf(notes);
  const { keySignature } = doc;
  if (!keySignature) return heard;
  const fifths = fifthsOf(keySignature);
  const outside = (f: number) => {
    const scale = new Set([0, 2, 4, 5, 7, 9, 11].map((step) => (step + f * 7 + 84) % 12));
    return notes.filter((n) => !scale.has(n.midi % 12)).length / notes.length;
  };
  if (fifths === 0 && outside(0) > 0.15 && outside(heard.fifths) < outside(0) / 2) return heard;
  return { fifths, key: keySignature };
}

/** The sheet music (MusicXML) of a MIDI file as its own beats and bars have it */
export function sheetOf(doc: MusicDocument, composer: string | null = null): string | null {
  const page = QUARTER / doc.ppq;
  const hands = assignHands(
    doc.notes.map((n) => ({
      midi: n.midi,
      start: n.startSeconds,
      end: n.endSeconds,
      hand: n.hand,
      finger: null,
    }))
  );
  // As if every quarter note took a second: only the places count here
  const notes = doc.notes
    .map((n, i) => ({
      midi: n.midi,
      start: n.startTick / doc.ppq,
      end: (n.startTick + Math.max(1, n.durationTick)) / doc.ppq,
      velocity: n.velocity,
      hand: hands[i]!,
    }))
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  // A key struck again while it's held: the first one ends there
  const strikes = new Map<number, (typeof notes)[number]>();
  for (const n of notes) {
    const before = strikes.get(n.midi);
    if (before && before.start < n.start) before.end = Math.min(before.end, n.start);
    strikes.set(n.midi, n);
  }
  const last = doc.notes.reduce((end, n) => Math.max(end, n.startTick + 0.9 * n.durationTick), 0);
  const bars = barsOf(doc.timeSignatures, doc.ppq, last * page);
  if (!bars) return null;
  const beats = bars.flatMap(({ from, to, beat, compound }) =>
    Array.from({ length: Math.round((to - from) / beat) }, (_, i): Beat => {
      const tick = from + i * beat;
      return {
        from: tick / QUARTER,
        to: (tick + beat) / QUARTER,
        tick,
        length: beat,
        compound,
      };
    })
  );
  const { notes: placed, triplets } = placeNotes(
    notes,
    new Map(notes.map((n) => [n, n.hand])),
    beats
  );
  const { fifths, key } = keyFor(doc, notes);
  const abc = toAbc({
    title: doc.title,
    composer,
    notes: placed.filter((n) => n.tick < bars[bars.length - 1]!.to),
    grid: { bars, triplets, gate: gateOf(notes) },
    fifths,
    minor: key.scale === "minor",
    bpm: Math.round(((doc.tempoMap[0]?.bpm ?? 120) * QUARTER) / bars[0]!.beat),
  });
  return abcToMusicXml(abc)?.xml ?? null;
}

/**
 * A MIDI file just opened, with its sheet music; without, if it can't be written
 * here. One played freely gets new beats too, the player's.
 */
export function withSheet(doc: MusicDocument): MusicDocument {
  if (!doc.notes.length) return doc;
  if (keepsToBeats(doc.notes.map((n) => n.startTick / doc.ppq)))
    return { ...doc, musicXml: sheetOf(doc) };

  const heard = heardScore(
    doc.id,
    doc.title,
    doc.notes.map((n) => ({
      midi: n.midi,
      start: n.startSeconds,
      end: n.endSeconds,
      velocity: n.velocity,
      hand: n.hand === "unknown" ? undefined : n.hand,
    })),
    true
  );
  if (!heard) return { ...doc, musicXml: sheetOf(doc) };
  // Its clock starts at the first beat
  const moved = heard.notes[0]!.startSeconds - doc.notes[0]!.startSeconds;
  return {
    ...heard,
    sourceType: "midi",
    sustainRanges: doc.sustainRanges?.map((r) => ({
      startSeconds: Math.max(0, r.startSeconds + moved),
      endSeconds: Math.max(0, r.endSeconds + moved),
    })),
  };
}
