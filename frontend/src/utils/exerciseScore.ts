/**
 * Turns the notes of an exercise into an ordinary MusicDocument (notes,
 * MusicXML and MIDI, all made here, without the server), so the sheet, the
 * falling notes, the hands, Wait mode and Test Mode treat it like any other
 * piece.
 */
import type { Finger, KeySignature, MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { midiToPitch } from "@bach-to-basics/shared";
import { buildEasierMidi } from "./easier";
import type { Mode, Pitch } from "./musicTheory";

const PPQ = 480;
const EIGHTH = PPQ / 2;
/** Quarter notes a minute at 100%: the Speed control changes it */
export const EXERCISE_BPM = 60;

/** One written note; without a finger where the player is to find it */
export interface ExerciseNote extends Pitch {
  finger: Finger | null;
}

/** A note, a chord (low to high) or a rest (no notes), so many eighths long */
export interface ScoreEvent {
  length: number;
  notes: ExerciseNote[];
}

export interface ScorePart {
  hand: "right" | "left";
  /** They fill whole bars, and none goes over a bar line */
  events: ScoreEvent[];
}

export interface ExerciseScore {
  id: string;
  title: string;
  /** null: in no key (a chromatic scale) */
  key: { tonic: string; mode: Mode; fifths: number } | null;
  numerator: number;
  denominator: 4 | 8;
  parts: ScorePart[];
  /** Change the clef where a hand goes far from its usual staff */
  movingClefs?: boolean;
}

const TYPES: Record<number, string> = {
  1: "<type>eighth</type>",
  2: "<type>quarter</type>",
  3: "<type>quarter</type><dot/>",
  4: "<type>half</type>",
  6: "<type>half</type><dot/>",
  8: "<type>whole</type>",
};

interface Placed extends ScoreEvent {
  /** Eighths from the start of the bar */
  at: number;
}

function toBars(events: ScoreEvent[], eighths: number): Placed[][] {
  const bars: Placed[][] = [];
  let at = 0;
  for (const e of events) {
    const bar = Math.floor(at / eighths);
    (bars[bar] ??= []).push({ ...e, at: at % eighths });
    at += e.length;
  }
  return bars;
}

/** The clef that keeps a bar near its staff: a long scale leaves the usual one */
function clefFor(hand: "right" | "left", bar: Placed[]): "G" | "F" {
  const pitches = bar.flatMap((e) => e.notes.map((n) => n.midi));
  const mean = pitches.reduce((sum, p) => sum + p, 0) / pitches.length;
  if (hand === "right") return mean < 55 ? "F" : "G";
  return mean > 65 ? "G" : "F";
}

/** The beam of each event of a bar: eighths of the same beat are joined */
function beams(bar: Placed[], group: number): string[] {
  const joins = (a: Placed | undefined, b: Placed | undefined) =>
    !!a &&
    !!b &&
    a.length === 1 &&
    b.length === 1 &&
    a.notes.length > 0 &&
    b.notes.length > 0 &&
    Math.floor(a.at / group) === Math.floor(b.at / group);
  return bar.map((e, i) => {
    const before = joins(bar[i - 1], e);
    const after = joins(e, bar[i + 1]);
    if (!before && !after) return "";
    return `<beam number="1">${before && after ? "continue" : before ? "end" : "begin"}</beam>`;
  });
}

function buildMusicXml(score: ExerciseScore): string {
  const { numerator, denominator, key, parts } = score;
  const eighths = (numerator * 8) / denominator;
  const compound = denominator === 8;
  const bars = parts.map((p) => toBars(p.events, eighths));

  // Spelt out: the sheet's title font has no good flat sign
  const title = score.title.replaceAll("♯", " sharp").replaceAll("♭", " flat");
  // The beat in 6/8 is a dotted quarter
  const beat = compound ? "<beat-unit-dot/>" : "";
  const beatsPerMinute = compound ? EXERCISE_BPM / 1.5 : EXERCISE_BPM;

  const eventXml = (e: Placed, p: number, beam: string) => {
    const rest = `<voice>${p * 4 + 1}</voice>${TYPES[e.length]}<staff>${p + 1}</staff>`;
    const duration = `<duration>${e.length}</duration>`;
    if (!e.notes.length) return `<note><rest/>${duration}${rest}</note>`;
    return e.notes
      .map(
        (n, i) =>
          `<note>${i > 0 ? "<chord/>" : ""}<pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ""}<octave>${n.octave}</octave></pitch>` +
          `${duration}${rest}${i === 0 ? beam : ""}` +
          (n.finger === null
            ? ""
            : `<notations><technical><fingering>${n.finger}</fingering></technical></notations>`) +
          `</note>`
      )
      .join("");
  };

  const clefs: Partial<Record<"right" | "left", "G" | "F">> = {};
  const measures = bars[0]!.map((_, b) => {
    const attributes: string[] = [];
    if (b === 0) {
      attributes.push(
        `<divisions>2</divisions><key><fifths>${key?.fifths ?? 0}</fifths><mode>${key?.mode ?? "major"}</mode></key>`,
        `<time><beats>${numerator}</beats><beat-type>${denominator}</beat-type></time>`,
        `<staves>${parts.length}</staves>`
      );
    }
    parts.forEach(({ hand }, p) => {
      const usual = hand === "right" ? "G" : "F";
      const clef = score.movingClefs ? clefFor(hand, bars[p]![b]!) : usual;
      if (clef !== clefs[hand])
        attributes.push(
          `<clef number="${p + 1}"><sign>${clef}</sign><line>${clef === "G" ? 2 : 4}</line></clef>`
        );
      clefs[hand] = clef;
    });
    let xml = attributes.length ? `<attributes>${attributes.join("")}</attributes>` : "";
    if (b === 0)
      xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${beat}<per-minute>${beatsPerMinute}</per-minute></metronome></direction-type><sound tempo="${EXERCISE_BPM}"/></direction>`;
    parts.forEach((_, p) => {
      if (p > 0) xml += `<backup><duration>${eighths}</duration></backup>`;
      const joined = beams(bars[p]![b]!, compound ? 3 : 2);
      bars[p]![b]!.forEach((e, i) => (xml += eventXml(e, p, joined[i]!)));
    });
    if (b === bars[0]!.length - 1)
      xml += `<barline location="right"><bar-style>light-heavy</bar-style></barline>`;
    return `<measure number="${b + 1}">${xml}</measure>`;
  });

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<score-partwise version="4.0"><work><work-title>${title}</work-title></work>` +
    `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>` +
    `<part id="P1">${measures.join("")}</part></score-partwise>`
  );
}

/** The exercise as a piece, ready to open */
export function buildScore(score: ExerciseScore): MusicDocument {
  const { numerator, denominator, key, parts, title } = score;
  const secondsPerTick = 60 / (EXERCISE_BPM * PPQ);

  const notes: NoteEvent[] = parts
    .flatMap(({ hand, events }) => {
      const played: NoteEvent[] = [];
      let tick = 0;
      for (const { length, notes: chord } of events) {
        const durationTick = length * EIGHTH;
        for (const n of chord)
          played.push({
            id: `${hand[0]}${played.length}`,
            midi: n.midi,
            pitch: midiToPitch(n.midi),
            startTick: tick,
            durationTick,
            startSeconds: tick * secondsPerTick,
            endSeconds: (tick + durationTick) * secondsPerTick,
            hand,
            finger: n.finger,
            velocity: 80,
            channel: 0,
          });
        tick += durationTick;
      }
      return played;
    })
    .sort((a, b) => a.startTick - b.startTick);

  const keySignature: KeySignature | null = key && { key: key.tonic, scale: key.mode };
  const timing = {
    ppq: PPQ,
    tempoMap: [{ tick: 0, bpm: EXERCISE_BPM }],
    timeSignatures: [{ tick: 0, numerator, denominator }],
    keySignature,
  };
  const midi = buildEasierMidi(
    { ...timing, notes },
    notes.map((n) => ({
      midi: n.midi,
      tick: n.startTick,
      durationTick: n.durationTick,
      velocity: n.velocity,
      hand: n.hand as "right" | "left",
    })),
    title
  );
  return {
    ...timing,
    id: score.id,
    title,
    sourceType: "musicxml",
    musicXml: buildMusicXml(score),
    midiBuffer: midi.slice().buffer,
    notes,
    totalDuration: Math.max(...notes.map((n) => n.endSeconds)),
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: "manual",
  };
}
