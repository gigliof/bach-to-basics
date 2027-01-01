/**
 * Corrects the score, usually where a photo or a PDF was misread: a note's
 * pitch, accidental or length, a note too many or missing (scoreAdd.ts), or the
 * time or key signature (scoreSigns.ts), or the bar lines (scoreBars.ts).
 *
 * The MusicXML is changed where it's written, and the notes that are played
 * (falling notes, sound, keyboard) follow (scoreReplay.ts). The bar always adds
 * up: a shorter note leaves a rest, a longer one takes from what follows.
 */
import type { KeySignature, MusicDocument, NoteEvent, ScoreSnapshot } from "@bach-to-basics/shared";
import { keyName } from "./keyNames";
import { fillRest, placeNote, toOtherHand, toggleTie, toggleTriplet, type Spot } from "./scoreAdd";
import {
  canMoveBars,
  canScale,
  marksWithMusic,
  moveBars,
  recount,
  scalePlayback,
  scaleValues,
} from "./scoreBars";
import { replay } from "./scoreReplay";
import { setKey, setTime } from "./scoreSigns";
import {
  Refused,
  TooFine,
  alterInForce,
  apply,
  asRest,
  atHeight,
  barOf,
  chordOf,
  fixedLength,
  following,
  height,
  looseSlurs,
  outOfChord,
  placeOf,
  refine,
  remove,
  respell,
  rests,
  tieOf,
  unbeam,
  withDuration,
  withLength,
  withPitch,
  writtenValue,
  type Edits,
} from "./scoreWrite";
import {
  NOTE_ID,
  TICKS,
  has,
  midiOf,
  readScore,
  tagNotes,
  untagNotes,
  type Pitch,
  type Score,
  type ScoreNote,
} from "./scoreXml";

export type NoteFix =
  | { kind: "step"; by: 1 | -1 }
  | { kind: "alter"; alter: -1 | 0 | 1 }
  | { kind: "length"; ticks: number }
  | { kind: "delete" }
  /** Tied to the next note, or no longer */
  | { kind: "tie" }
  /** This note and the next two in the time of two, or no longer */
  | { kind: "triplet" }
  /** On the other staff */
  | { kind: "hand" }
  /** A rest: a note in its place */
  | { kind: "fill" };
/** What can be done to the score without choosing a note; `from`: a bar, or null for all of them */
export type ScoreFix =
  | NoteFix
  | { kind: "place"; spot: Spot; ticks: number }
  | { kind: "time"; from: number | null; beats: number; type: number }
  | { kind: "key"; from: number | null; fifths: number }
  /** The bar lines, a beat later (1) or earlier (-1) */
  | { kind: "bars"; from: number | null; by: 1 | -1 }
  /** Every note written this many times as long, to sound the same */
  | { kind: "values"; by: 2 | 0.5 };

export { NOTE_VALUES, writtenValue } from "./scoreWrite";

/** The lowest and highest key of a piano */
const LOWEST = 21;
const HIGHEST = 108;

const SIGNS: Record<number, string> = { [-2]: "𝄫", [-1]: "♭", 0: "", 1: "♯", 2: "𝄪" };
/** "F♯4", as written */
export const pitchLabel = (p: Pitch) => `${p.step}${SIGNS[p.alter] ?? ""}${p.octave}`;

/** The longest a note can be made, in ticks; 0: its length can't change */
export function longest(score: Score, n: ScoreNote): number {
  if (chordOf(score, n).some(fixedLength)) return 0;
  const { items, slack } = following(score, n);
  let room = n.duration + slack;
  for (const i of items) {
    if (i.note && fixedLength(i.note)) break;
    room += i.duration;
  }
  return room;
}

/** Whether making a note that long would write over another of the notes chosen with it */
function writesOver(score: Score, n: ScoreNote, ticks: number, chosen: Set<number>): boolean {
  const { items, slack } = following(score, n);
  let need = ticks - n.duration - slack;
  for (const i of items) {
    if (need < 0.5) return false;
    if (i.note && chosen.has(i.note.id)) return true;
    need -= i.duration;
  }
  return false;
}

const canLast = (score: Score, n: ScoreNote, ticks: number, chosen: Set<number>) =>
  ticks <= longest(score, n) + 0.5 && !writesOver(score, n, ticks, chosen);

/** Whether any of the notes chosen can be made that long */
export function anyCanLast(score: Score, notes: ScoreNote[], ticks: number): boolean {
  const chosen = new Set(notes.map((n) => n.id));
  return notes.some((n) => Math.abs(n.duration - ticks) > 0.5 && canLast(score, n, ticks, chosen));
}

function setPitch(score: Score, note: ScoreNote, to: Pitch): string {
  const tie = tieOf(score, note);
  const ids = new Set(tie.map((n) => n.id));
  const from = note.pitch!;
  const places = new Set(tie.flatMap((n) => [placeOf(n.staff, from), placeOf(n.staff, to)]));
  const xml = apply(
    score.xml,
    tie.map((n) => ({ from: n.from, to: n.to, text: withPitch(n.text, to) }))
  );
  return respell(xml, ids, places);
}

function deleteNote(score: Score, note: ScoreNote): string {
  const alone: ScoreNote[] = [];
  const edits: Edits = [];
  for (const n of tieOf(score, note)) {
    const chord = chordOf(score, n);
    if (chord.length > 1) edits.push(...outOfChord(chord, n));
    else {
      alone.push(n);
      edits.push({ from: n.from, to: n.to, text: asRest(n) });
    }
  }
  const xml = apply(score.xml, [...edits, ...looseSlurs(score, alone)]);
  return unbeam(xml, new Set(alone.map((n) => n.id)));
}

function setLength(score: Score, note: ScoreNote, ticks: number): string {
  const { divisions } = barOf(score, note)!;
  const chord = chordOf(score, note);
  const touched = new Set(chord.map((n) => n.id));
  const gone: ScoreNote[] = [];
  const edits: Edits = chord.map((n) => ({
    from: n.from,
    to: n.to,
    text: withLength(n.text, ticks, divisions),
  }));
  let need = ticks - note.duration;
  if (need < 0) {
    edits[edits.length - 1]!.text += rests(-need, note, divisions);
  } else {
    const { items, backup, slack } = following(score, note);
    // The rest of the voice moves along into the time it leaves empty...
    const pushed = Math.min(slack, need);
    need -= pushed;
    if (pushed && backup) {
      const text = withDuration(backup.text, backup.duration + pushed, divisions);
      edits.push({ from: backup.from, to: backup.to, text });
    }
    // ...and after that, the note takes from what follows
    for (const item of items) {
      if (need < 0.5) break;
      const n = item.note;
      if (n?.chord) continue; // goes with the head of its chord
      const left = item.duration - need;
      if (left < 0.5) {
        for (const c of n ? chordOf(score, n) : []) {
          edits.push({ from: c.from, to: c.to, text: "" });
          if (c.pitch) gone.push(c);
        }
        if (!n) edits.push({ from: item.from, to: item.to, text: "" });
        need = Math.max(0, need - item.duration);
        continue;
      }
      need = 0;
      if (!n) {
        const text = withDuration(item.text, left, divisions);
        edits.push({ from: item.from, to: item.to, text });
        continue;
      }
      const whole = n.pitch !== null && writtenValue(left) !== null;
      chordOf(score, n).forEach((c, i) => {
        touched.add(c.id);
        if (whole) {
          edits.push({ from: c.from, to: c.to, text: withLength(c.text, left, divisions) });
          return;
        }
        edits.push({ from: c.from, to: c.to, text: i ? "" : rests(left, n, divisions) });
        if (c.pitch) gone.push(c);
      });
    }
    if (need > 0.5) throw new Error("no room");
  }
  const loose = looseSlurs(score, gone);
  for (const l of loose) {
    // The slur's other end may be on a note that changes too
    const same = edits.find((e) => e.from === l.from);
    if (!same) edits.push(l);
    else if (same.text) same.text = remove(same.text, "slur");
  }
  // Beams first: it needs the notes that are about to go
  const ids = new Set([...touched, ...gone.map((n) => n.id)]);
  if (!score.notes.some((n) => ids.has(n.id) && has(n.text, "beam")))
    return apply(score.xml, edits);
  const plain = readScore(unbeam(score.xml, ids));
  return setLength(plain, plain.byId.get(note.id)!, ticks);
}

/** The pitch a fix gives a note, or null: off the piano, or no change */
export function fixedPitch(score: Score, n: ScoreNote, fix: NoteFix): Pitch | null {
  if (!n.pitch || n.grace) return null;
  let to: Pitch;
  if (fix.kind === "alter") to = { ...n.pitch, alter: fix.alter };
  else if (fix.kind === "step") {
    const { step, octave } = atHeight(height(n.pitch) + fix.by);
    to = { step, octave, alter: alterInForce(score, tieOf(score, n)[0]!, step, octave) };
  } else return null;
  const midi = midiOf(to);
  const same = to.alter === n.pitch.alter && fix.kind === "alter";
  if (same || midi < LOWEST || midi > HIGHEST) return null;
  // Not onto another note of its chord
  const taken = chordOf(score, n).some((c) => c !== n && c.pitch && midiOf(c.pitch) === midi);
  return taken && fix.kind === "alter" ? null : to;
}

/** The score fixed (notes still numbered) and the number of the note it's about */
type Written = { xml: string; id: number | null };

function writeFix(score: Score, id: number | null, fix: ScoreFix): Written | null {
  if (fix.kind === "time") return { xml: setTime(score, fix.from, fix.beats, fix.type), id: null };
  if (fix.kind === "key") return { xml: setKey(score, fix.from, fix.fifths), id: null };
  if (fix.kind === "bars") {
    if (!canMoveBars(score)) throw new Refused("The bar lines of a score with repeats stay.");
    return { xml: moveBars(score, fix.from, fix.by), id: null };
  }
  if (fix.kind === "values") {
    if (!canScale(score, fix.by)) throw new Refused("The notes of this score can't be rewritten.");
    return { xml: scaleValues(score, fix.by), id: null };
  }
  if (fix.kind === "place") {
    const midi = midiOf({ ...atHeight(fix.spot.height), alter: 0 });
    if (midi <= LOWEST || midi >= HIGHEST) return null;
    return placeNote(score, fix.spot, fix.ticks);
  }
  const note = id === null ? undefined : score.byId.get(id);
  if (!note || note.grace) return null;
  if (fix.kind === "fill") return note.pitch ? null : fillRest(score, note);
  if (!note.pitch) return null;
  const same = (xml: string | null) => (xml === null ? null : { xml, id });
  switch (fix.kind) {
    case "delete":
      return same(deleteNote(score, note));
    case "tie":
      return same(toggleTie(score, note));
    case "triplet":
      return same(toggleTriplet(score, note));
    case "hand":
      return same(toOtherHand(score, note));
    case "length":
      if (Math.abs(fix.ticks - note.duration) < 0.5) return null;
      if (fix.ticks > longest(score, note) + 0.5) return null;
      return same(setLength(score, note, fix.ticks));
    default: {
      const to = fixedPitch(score, note, fix);
      return same(to && setPitch(score, note, to));
    }
  }
}

function fixXml(tagged: string, id: number | null, fix: ScoreFix): Written | { why: string } {
  for (let xml = tagged, tries = 0; tries < 8; tries++) {
    try {
      return writeFix(readScore(xml), id, fix) ?? { why: CANT };
    } catch (err) {
      if (err instanceof Refused) return { why: err.message };
      if (!(err instanceof TooFine)) return { why: CANT };
      xml = refine(xml, err.by);
    }
  }
  return { why: CANT };
}
const CANT = "This note can't be changed like that.";

// ── The document ─────────────────────────────────────────────────────────────

const lengthOf = (notes: NoteEvent[], otherwise: number) =>
  notes.length ? notes.reduce((end, n) => Math.max(end, n.endSeconds), 0) : otherwise;

export const snapshotScore = (doc: MusicDocument): ScoreSnapshot => ({
  musicXml: doc.musicXml!,
  notes: doc.notes,
  totalDuration: doc.totalDuration,
  tempoMap: doc.tempoMap,
  timeSignatures: doc.timeSignatures,
  keySignature: doc.keySignature,
});

/** What the app says the key is, after another one was written at the start */
function keyOf(doc: MusicDocument, fix: ScoreFix): KeySignature | null {
  if (fix.kind !== "key" || fix.from) return doc.keySignature;
  const scale = doc.keySignature?.scale ?? "major";
  return { key: keyName(fix.fifths, scale), scale };
}

/** The document with its score written anew, notes still numbered; null if it can't be played */
function finish(
  doc: MusicDocument,
  tagged: string,
  xml: string,
  fix: ScoreFix
): { doc: MusicDocument; after: Score } | null {
  const before = readScore(tagged);
  const after = readScore(xml);
  const retimed = new Set(
    fix.kind === "time"
      ? after.parts.flatMap((bars, p) =>
          bars.filter((b, i) => {
            const was = before.parts[p]![i]!.time;
            return !b.partial && (b.time.beats !== was.beats || b.time.type !== was.type);
          })
        )
      : []
  );
  const playback =
    fix.kind === "bars"
      ? { ...doc, timeSignatures: recount(before, after, doc) }
      : fix.kind === "values"
        ? {
            ...doc,
            ...scalePlayback(doc, fix.by),
            timeSignatures: recount(before, after, doc, fix.by),
          }
        : replay(before, after, doc, (b) => retimed.has(b));
  if (!playback) return null;
  const musicXml = untagNotes(xml);
  return {
    after,
    doc: {
      ...doc,
      ...playback,
      musicXml,
      annotations: marksWithMusic(doc, { musicXml, notes: playback.notes }),
      keySignature: keyOf(doc, fix),
      totalDuration: lengthOf(playback.notes, doc.totalDuration),
      scoreSnapshot: doc.scoreSnapshot ?? snapshotScore(doc),
    },
  };
}

/** The number of a note once the numbers are gone, or null: it isn't there any more */
const numberNow = (after: Score, id: number | null) => {
  const at = after.notes.findIndex((n) => n.id === id && n.pitch);
  return at < 0 ? null : at;
};

/**
 * The document with its score fixed: note number `id` of it, unless the fix isn't
 * about one. With it, that note's number now (null once it's gone), or else why
 * the fix can't be made.
 */
export function fixScore(
  doc: MusicDocument,
  id: number | null,
  fix: ScoreFix
): { doc: MusicDocument; id: number | null } | { why: string } {
  if (!doc.musicXml) return { why: CANT };
  const tagged = tagNotes(doc.musicXml);
  const written = fixXml(tagged, id, fix);
  if ("why" in written) return written;
  const done = finish(doc, tagged, written.xml, fix);
  return done ? { doc: done.doc, id: numberNow(done.after, written.id) } : { why: CANT };
}

/** Numbers the notes a fix wrote without one, so the next fix can tell them apart */
function numberNew(xml: string): string {
  let next = Math.max(-1, ...[...xml.matchAll(NUMBERED)].map((m) => Number(m[1]))) + 1;
  return xml.replace(UNNUMBERED, () => `<note ${NOTE_ID}="${next++}"`);
}
const NUMBERED = new RegExp(`<note\\b[^>]* ${NOTE_ID}="(\\d+)"`, "g");
const UNNUMBERED = new RegExp(`<note(?=[\\s>])(?![^>]*${NOTE_ID})`, "g");

/** Already as the fix would leave it */
const isSo = (n: ScoreNote, fix: NoteFix) =>
  (fix.kind === "length" && Math.abs(fix.ticks - n.duration) < 0.5) ||
  (fix.kind === "alter" && fix.alter === n.pitch?.alter);

/**
 * The document with several notes fixed the same way, one after the other: those
 * numbered `only`, of the ones chosen. With it, the numbers the chosen ones have
 * now, and how many couldn't be changed; or else why none could.
 */
export function fixNotes(
  doc: MusicDocument,
  chosen: number[],
  fix: NoteFix,
  only = chosen
): { doc: MusicDocument; ids: number[]; left: number } | { why: string } {
  if (!doc.musicXml) return { why: CANT };
  const tagged = tagNotes(doc.musicXml);
  const all = new Set(chosen);
  const wanted = new Set(only);
  let score = readScore(tagged);
  // A tie is one note: whichever of its notes are chosen, it changes once
  const alone = fix.kind === "length" || fix.kind === "tie" || fix.kind === "triplet";
  const seen = new Set<number>();
  const todo = score.notes.filter((n) => {
    if (!wanted.has(n.id) || seen.has(n.id)) return false;
    if (!alone && n.pitch) tieOf(score, n).forEach((t) => seen.add(t.id));
    return true;
  });
  let why = CANT;
  let left = 0;
  let changed = 0;
  for (const { id } of todo) {
    const note = score.byId.get(id);
    if (!note || isSo(note, fix)) continue;
    const written =
      fix.kind === "length" && !canLast(score, note, fix.ticks, all)
        ? { why: CANT }
        : fixXml(score.xml, id, fix);
    if ("why" in written) {
      why = written.why;
      left++;
      continue;
    }
    changed++;
    score = readScore(numberNew(written.xml));
  }
  if (!changed) return { why: todo.length > 1 ? "These notes can't be changed like that." : why };
  const done = finish(doc, tagged, score.xml, fix);
  if (!done) return { why: CANT };
  const ids = chosen.flatMap((id) => numberNow(done.after, id) ?? []);
  return { doc: done.doc, ids, left };
}

/** Put the score back as it was at some point, with the fingers the notes have now */
export function withScore(doc: MusicDocument, score: ScoreSnapshot): MusicDocument {
  const fingers = new Map(doc.notes.map((n) => [n.id, n]));
  const notes = score.notes.map((n) => {
    const now = fingers.get(n.id);
    return now ? { ...n, finger: now.finger, fingerHand: now.fingerHand } : n;
  });
  const original = doc.scoreSnapshot;
  return {
    ...doc,
    musicXml: score.musicXml,
    notes,
    annotations: marksWithMusic(doc, score),
    totalDuration: score.totalDuration,
    tempoMap: score.tempoMap ?? doc.tempoMap,
    timeSignatures: score.timeSignatures ?? doc.timeSignatures,
    keySignature: score.keySignature === undefined ? doc.keySignature : score.keySignature,
    // Back to the score as imported: nothing left to restore
    scoreSnapshot: original?.musicXml === score.musicXml ? undefined : original,
  };
}

/** A notehead (or a rest) on the sheet, by where it is: part, staff and bar from 0, ticks into the bar */
export interface SheetPlace {
  part: number;
  staff: number;
  bar: number;
  offset: number;
  /** null: a rest */
  midi: number | null;
}

/** The number of the score's note each notehead is, or null where it can't be told */
export function notesOnSheet(score: Score, places: (SheetPlace | undefined)[]): (number | null)[] {
  const key = (p: Omit<SheetPlace, "offset">) => `${p.part}:${p.staff}:${p.bar}:${p.midi}`;
  const written = new Map<string, ScoreNote[]>();
  for (const n of score.notes) {
    if (n.grace) continue;
    const k = key({ ...n, midi: n.pitch && midiOf(n.pitch) });
    const list = written.get(k);
    if (list) list.push(n);
    else written.set(k, [n]);
  }
  const taken = new Set<ScoreNote>();
  return places.map((p) => {
    const near =
      p && written.get(key(p))?.filter((n) => Math.abs(n.offset - p.offset) < TICKS / 16);
    if (!near?.length) return null;
    const n = near.find((c) => !taken.has(c)) ?? near[0];
    taken.add(n!);
    return n!.id;
  });
}
