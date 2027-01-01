/**
 * Trills, mordents and turns written in the score, played out.
 *
 * Only the sound: the note stays one note for the sheet, the falling notes,
 * Wait mode, Test Mode and Fix. The other keys it takes light up as they sound,
 * and the player isn't marked down for playing them.
 *
 * They start on the written note, except turns (and trills, when set to start
 * from above), and take the notes of the key or those the bar has already
 * altered, unless a sign says otherwise.
 */
import type { MusicDocument, OrnamentNote } from "@bach-to-basics/shared";
import { howPlayed } from "./scoreReplay";
import {
  STEPS,
  TICKS,
  heardNotes,
  midiOf,
  readScore,
  type Score,
  type ScoreNote,
} from "./scoreXml";

export type OrnamentKind =
  "trill" | "mordent" | "inverted-mordent" | "turn" | "inverted-turn" | "delayed-turn";

/** Seconds each quick note takes, or less where the written one is short */
const QUICK = 0.09;
const TRILL = 0.1;
/** Written shorter than this, a note has no room for an ornament */
const SHORTEST = 0.12;
/** A playback note this much shorter than written is already played out */
const PLAYED_OUT = 0.6;

const TAGS: [RegExp, OrnamentKind][] = [
  [/<(?:trill-mark|shake)(?=[\s/>])/, "trill"],
  [/<inverted-mordent(?=[\s/>])/, "inverted-mordent"],
  [/<mordent(?=[\s/>])/, "mordent"],
  [/<delayed-(?:inverted-)?turn(?=[\s/>])/, "delayed-turn"],
  [/<inverted-turn(?=[\s/>])/, "inverted-turn"],
  [/<turn(?=[\s/>])/, "turn"],
];

/** The notes of an ornament on `midi`, `seconds` long, between its neighbours */
export function ornamentNotes(
  kind: OrnamentKind,
  midi: number,
  { upper, lower }: { upper: number; lower: number },
  seconds: number,
  trillFromAbove = false
): OrnamentNote[] {
  if (seconds < SHORTEST) return [];
  const every = (pitches: number[], step: number, from = 0) =>
    pitches.map((p, i) => ({ midi: p, at: from + i * step }));
  if (kind === "trill" && trillFromAbove) {
    // An even number of notes, to end on the written one: four, given room
    const pairs = Math.max(seconds < 2 * SHORTEST ? 1 : 2, Math.floor(seconds / TRILL / 2));
    return every(
      Array.from({ length: 2 * pairs }, (_, i) => (i % 2 ? midi : upper)),
      seconds / (2 * pairs)
    );
  }
  if (kind === "trill") {
    // An odd number of notes, to end on the written one
    const pairs = Math.max(1, Math.floor((seconds / TRILL - 1) / 2));
    const count = 2 * pairs + 1;
    return every(
      Array.from({ length: count }, (_, i) => (i % 2 ? upper : midi)),
      seconds / count
    );
  }
  if (kind === "mordent" || kind === "inverted-mordent")
    return every([midi, kind === "mordent" ? lower : upper, midi], Math.min(QUICK, seconds / 3));
  if (kind === "delayed-turn") {
    const step = Math.min(QUICK, seconds / 5);
    return [{ midi, at: 0 }, ...every([upper, midi, lower, midi], step, seconds - 4 * step)];
  }
  const turn = kind === "turn" ? [upper, midi, lower, midi] : [lower, midi, upper, midi];
  return every(turn, Math.min(QUICK, seconds / 4));
}

const ALTERS: Record<string, number> = {
  sharp: 1,
  flat: -1,
  natural: 0,
  "double-sharp": 2,
  "sharp-sharp": 2,
  "flat-flat": -2,
};

/** The sharp (1) or flat (-1) a key signature gives a letter */
function keyAlter(step: string, fifths: number): number {
  const order = "FCGDAEB";
  if (fifths > 0) return order.indexOf(step) < fifths ? 1 : 0;
  return 6 - order.indexOf(step) < -fifths ? -1 : 0;
}

/** The note a step above (1) or below (-1), as the bar would have it read */
function neighbour(score: Score, note: ScoreNote, by: 1 | -1, sign: number | undefined): number {
  const pitch = note.pitch!;
  const at = STEPS.indexOf(pitch.step) + by;
  const step = STEPS[(at + 7) % 7]!;
  const octave = pitch.octave + (at > 6 ? 1 : at < 0 ? -1 : 0);
  const { fifths } = score.parts[note.part]![note.bar]!;
  const before = score.notes.filter(
    (n) =>
      n.part === note.part &&
      n.bar === note.bar &&
      n.staff === note.staff &&
      n.offset <= note.offset &&
      n.pitch?.step === step &&
      n.pitch.octave === octave &&
      !n.tieStop // what a tie brings from the last bar ends with it
  );
  const last = before.sort((a, b) => a.offset - b.offset).at(-1);
  const alter = sign ?? last?.pitch!.alter ?? keyAlter(step, fifths[note.staff] ?? fifths[0] ?? 0);
  return midiOf({ step, alter, octave });
}

/** What the ornament over a note is, and the signs written with it */
function signOf(text: string) {
  const ornaments = /<ornaments\b[^>]*>([\s\S]*?)<\/ornaments>/.exec(text)?.[1];
  if (!ornaments) return null;
  const kind = TAGS.find(([tag]) => tag.test(ornaments))?.[1];
  if (!kind) return null;
  const signs: { above?: number; below?: number } = {};
  for (const [, attributes, name] of ornaments.matchAll(
    /<accidental-mark\b([^>]*)>\s*([\w-]+)\s*</g
  )) {
    const below = /placement="below"/.test(attributes!) || kind === "mordent";
    if (name! in ALTERS) signs[below ? "below" : "above"] = ALTERS[name!];
  }
  return { kind, signs };
}

/** The ornaments of a piece: what each playback note that has one plays, by its id */
export function ornamentsOf(
  doc: Pick<MusicDocument, "musicXml" | "notes" | "ppq" | "tempoMap" | "timeSignatures">,
  trillFromAbove = false
): Map<string, OrnamentNote[]> {
  const out = new Map<string, OrnamentNote[]>();
  if (!doc.musicXml || !doc.notes.length || !/<ornaments\b/.test(doc.musicXml)) return out;
  const score = readScore(doc.musicXml);
  const heard = heardNotes(score);
  const played = howPlayed(score, heard, doc);
  const withId = new Map(heard.map((h) => [h.id, h]));
  for (const written of score.notes) {
    const sign = written.pitch && !written.grace && signOf(written.text);
    if (!sign) continue;
    // Over a chord, it's for the note at the top
    const note = score.notes
      .filter(
        (n) =>
          n.pitch &&
          !n.grace &&
          n.part === written.part &&
          n.bar === written.bar &&
          n.staff === written.staff &&
          n.voice === written.voice &&
          n.offset === written.offset
      )
      .reduce((a, b) => (midiOf(b.pitch!) > midiOf(a.pitch!) ? b : a));
    const h = withId.get(note.id);
    if (!h) continue; // tied to the note before, which is still sounding
    const around = {
      upper: neighbour(score, note, 1, sign.signs.above),
      lower: neighbour(score, note, -1, sign.signs.below),
    };
    for (const event of played.notes.get(h.id)?.values() ?? []) {
      if (event.durationTick < (h.duration * doc.ppq * PLAYED_OUT) / TICKS) continue;
      const notes = ornamentNotes(
        sign.kind,
        event.midi,
        around,
        event.endSeconds - event.startSeconds,
        trillFromAbove
      );
      if (notes.length) out.set(event.id, notes);
    }
  }
  return out;
}
