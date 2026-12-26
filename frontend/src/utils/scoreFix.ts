/**
 * Corrects a note on the score, usually one a photo or a PDF was misread to:
 * its pitch, its accidental, its length, or no note at all.
 *
 * The MusicXML is changed where the note is written, and the notes that are
 * played (falling notes, sound, keyboard) follow: what a correction changed in
 * the score is found by comparing it before and after, then done to the same
 * notes of the playback, every time a repeat plays them. The bar always adds
 * up: a shorter note leaves a rest, a longer one takes from what follows.
 */
import {
  midiToPitch,
  type MusicDocument,
  type NoteEvent,
  type ScoreSnapshot,
} from "@bach-to-basics/shared";
import {
  STEPS,
  TICKS,
  barStarts,
  child,
  has,
  heardNotes,
  midiOf,
  playOrder,
  readScore,
  tagNotes,
  untagNotes,
  type HeardNote,
  type Pitch,
  type Score,
  type ScoreItem,
  type ScoreNote,
  type Step,
} from "./scoreXml";
import { docTickToSeconds, matchSheetNotes } from "./sheetEditing";

export type NoteFix =
  | { kind: "step"; by: 1 | -1 }
  | { kind: "alter"; alter: -1 | 0 | 1 }
  | { kind: "length"; ticks: number }
  | { kind: "delete" };

/** The lengths on offer, in ticks */
export const NOTE_VALUES = [
  { name: "whole", ticks: 4 * TICKS },
  { name: "half", ticks: 2 * TICKS },
  { name: "quarter", ticks: TICKS },
  { name: "eighth", ticks: TICKS / 2 },
  { name: "16th", ticks: TICKS / 4 },
] as const;
/** Every value a rest can have */
const VALUES = [
  ...NOTE_VALUES,
  { name: "32nd", ticks: TICKS / 8 },
  { name: "64th", ticks: TICKS / 16 },
  { name: "128th", ticks: TICKS / 32 },
];

/** The lowest and highest key of a piano */
const LOWEST = 21;
const HIGHEST = 108;

/** "quarter", dotted: how a length is written, if it's a single note */
export function writtenValue(ticks: number): { ticks: number; name: string; dot: boolean } | null {
  for (const v of VALUES) {
    if (Math.abs(v.ticks - ticks) < 0.5) return { ...v, dot: false };
    if (Math.abs(v.ticks * 1.5 - ticks) < 0.5) return { ...v, dot: true };
  }
  return null;
}

const SIGNS: Record<number, string> = { [-2]: "𝄫", [-1]: "♭", 0: "", 1: "♯", 2: "𝄪" };
/** "F♯4", as written */
export const pitchLabel = (p: Pitch) => `${p.step}${SIGNS[p.alter] ?? ""}${p.octave}`;

// ── Reading ──────────────────────────────────────────────────────────────────

const SHARP_ORDER: Step[] = ["F", "C", "G", "D", "A", "E", "B"];
function keyAlter(fifths: number, step: Step): number {
  const i = SHARP_ORDER.indexOf(step);
  if (fifths > 0) return i < fifths ? 1 : 0;
  return 6 - i < -fifths ? -1 : 0;
}

const barOf = (score: Score, n: ScoreNote) => score.parts[n.part][n.bar];

/** What a note without an accidental would be there: the key, or one earlier in the bar */
function alterInForce(score: Score, at: ScoreNote, step: Step, octave: number): number {
  const bar = barOf(score, at);
  let alter = keyAlter(bar.fifths[at.staff] ?? bar.fifths[0] ?? 0, step);
  let when = -1;
  for (const { note: n } of bar.items) {
    if (!n?.pitch || n.staff !== at.staff || n.tieStop) continue;
    if (n.pitch.step !== step || n.pitch.octave !== octave) continue;
    if (n.offset < at.offset && n.offset >= when) {
      alter = n.pitch.alter;
      when = n.offset;
    }
  }
  return alter;
}

/** The notes struck together in one voice */
function chordOf(score: Score, n: ScoreNote): ScoreNote[] {
  const notes = barOf(score, n).items.flatMap((i) => i.note ?? []);
  let first = notes.indexOf(n);
  while (first > 0 && notes[first].chord) first--;
  let end = first + 1;
  while (end < notes.length && notes[end].chord) end++;
  return notes.slice(first, end);
}

/** All the notes of a tie, from any of them */
function tieOf(score: Score, n: ScoreNote): ScoreNote[] {
  const ids = heardNotes(score).find((h) => h.ids.includes(n.id))?.ids ?? [n.id];
  return ids.map((id) => score.byId.get(id)!);
}

/** What comes after a note in its voice: up to the end of the bar, or where another voice starts */
function following(score: Score, n: ScoreNote) {
  const bar = barOf(score, n);
  const chord = chordOf(score, n);
  const last = bar.items.findIndex((i) => i.note === chord[chord.length - 1]);
  const items: ScoreItem[] = [];
  let end = n.offset + n.duration;
  let backup: ScoreItem | null = null;
  for (const item of bar.items.slice(last + 1)) {
    if (item.kind === "backup" || (item.note && item.note.voice !== n.voice)) {
      backup = item.kind === "backup" ? item : null;
      break;
    }
    items.push(item);
    end += item.duration;
  }
  /** Time its voice leaves empty at the end of the bar (often a dot that wasn't read) */
  const slack = Math.max(0, bar.length - end);
  return { items, backup, slack: slack < 1 ? 0 : slack };
}

const fixedLength = (n: ScoreNote) => n.tieStart || n.tieStop || n.tuplet || n.grace;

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

// ── Writing ──────────────────────────────────────────────────────────────────

type Edits = { from: number; to: number; text: string }[];
const apply = (xml: string, edits: Edits) =>
  [...edits]
    .sort((a, b) => b.from - a.from || b.to - a.to)
    .reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), xml);

const remove = (text: string, tag: string) =>
  text.replace(new RegExp(`\\s*<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g"), "");

/** Put `el` after the last of `tags` in a note */
function insertAfter(text: string, tags: string[], el: string): string {
  let at = -1;
  for (const tag of tags)
    for (const m of text.matchAll(
      new RegExp(`<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g")
    ))
      at = Math.max(at, m.index + m[0].length);
  return at < 0 ? text : text.slice(0, at) + el + text.slice(at);
}

/** <duration> has whole numbers: a note too short for the file's units needs finer ones */
class TooFine extends Error {}
function units(ticks: number, divisions: number): number {
  const n = (ticks * divisions) / TICKS;
  if (Math.abs(n - Math.round(n)) > 1e-6) throw new TooFine();
  return Math.round(n);
}
const refine = (xml: string) =>
  xml.replace(
    /<(divisions|duration)>\s*(\d+(?:\.\d+)?)\s*<\/\1>/g,
    (_, tag: string, n: string) => `<${tag}>${Number(n) * 2}</${tag}>`
  );

function withPitch(text: string, p: Pitch): string {
  const alter = p.alter ? `<alter>${p.alter}</alter>` : "";
  return remove(text, "accidental").replace(
    /<pitch(?=[\s>])[^>]*>[\s\S]*?<\/pitch>/,
    `<pitch><step>${p.step}</step>${alter}<octave>${p.octave}</octave></pitch>`
  );
}

function withLength(text: string, ticks: number, divisions: number): string {
  const value = writtenValue(ticks);
  if (!value) throw new Error("not a single note");
  const bare = remove(remove(text, "type"), "dot").replace(
    /<duration>[^<]*<\/duration>/,
    `<duration>${units(ticks, divisions)}</duration>`
  );
  const type = `<type>${value.name}</type>${value.dot ? "<dot/>" : ""}`;
  return insertAfter(bare, ["duration", "tie", "instrument", "footnote", "level", "voice"], type);
}

const part = (text: string, tag: string) =>
  text
    .match(new RegExp(`<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g"))
    ?.join("") ?? "";

/** The same moment without a note */
function asRest(n: ScoreNote): string {
  const open = /^<note[^>]*>/.exec(n.text)![0];
  const keep = ["duration", "voice", "type", "dot", "time-modification", "staff"];
  const tuplet = part(n.text, "tuplet");
  return `${open}<rest/>${keep.map((t) => part(n.text, t)).join("")}${
    tuplet && `<notations>${tuplet}</notations>`
  }</note>`;
}

/** Rests that fill `ticks`, the shortest first, so they end on the beat */
function rests(ticks: number, like: ScoreNote, divisions: number): string {
  let out = "";
  let left = ticks;
  for (const v of VALUES)
    while (left >= v.ticks - 0.5) {
      out =
        `<note><rest/><duration>${units(v.ticks, divisions)}</duration>` +
        `${part(like.text, "voice")}<type>${v.name}</type>${part(like.text, "staff")}</note>${out}`;
      left -= v.ticks;
    }
  if (left > 0.5) throw new Error("no such rest");
  return out;
}

/** The other end of each slur on a note that goes away */
function looseSlurs(score: Score, gone: ScoreNote[]): Edits {
  const texts = new Map<ScoreNote, string>();
  const ids = new Set(gone.map((n) => n.id));
  for (const n of gone)
    for (const [slur] of n.text.matchAll(/<slur\b[^>]*>/g)) {
      const type = /type="(start|stop)"/.exec(slur)?.[1];
      if (!type) continue;
      const number = /number="(\d+)"/.exec(slur)?.[1] ?? "1";
      const other = type === "start" ? "stop" : "start";
      const inPart = score.notes.filter((o) => o.part === n.part);
      const at = inPart.indexOf(n);
      const ahead = type === "start" ? inPart.slice(at + 1) : inPart.slice(0, at).reverse();
      const matches = (s: string) =>
        s.includes(`type="${other}"`) && (/number="(\d+)"/.exec(s)?.[1] ?? "1") === number;
      const end = ahead.find((o) =>
        [...o.text.matchAll(/<slur\b[^>]*>/g)].some(([s]) => matches(s))
      );
      if (!end || ids.has(end.id)) continue;
      const text = (texts.get(end) ?? end.text).replace(
        /\s*<slur\b[^>]*?(?:\/>|>[^<]*<\/slur>)/g,
        (s) => (matches(s) ? "" : s)
      );
      texts.set(end, text.replace(/\s*<notations>\s*<\/notations>/, ""));
    }
  return [...texts].map(([n, text]) => ({ from: n.from, to: n.to, text }));
}

/** Beams joined to these notes no longer fit: without them, each program draws its own */
function unbeam(xml: string, ids: Set<number>): string {
  const score = readScore(xml);
  const joined = new Set(score.notes.filter((n) => ids.has(n.id) && has(n.text, "beam")));
  const runs = new Map<string, ScoreNote[]>();
  for (const n of score.notes) {
    const beam = /<beam\b[^>]*>\s*(\w+)/.exec(n.text)?.[1];
    if (!beam) continue;
    const key = `${n.part}:${n.voice}`;
    const run = beam === "begin" ? [] : (runs.get(key) ?? []);
    run.push(n);
    runs.set(key, run);
    if (beam === "end" && run.some((r) => ids.has(r.id))) for (const r of run) joined.add(r);
  }
  return apply(
    xml,
    [...joined].map((n) => ({ from: n.from, to: n.to, text: remove(n.text, "beam") }))
  );
}

const ACCIDENTALS: Record<number, string> = {
  [-2]: "flat-flat",
  [-1]: "flat",
  0: "natural",
  1: "sharp",
  2: "double-sharp",
};

/** The accidentals each of these bars needs, now that a note in it changed */
function respell(xml: string, ids: Set<number>, places: Set<string>): string {
  const score = readScore(xml);
  const edits: Edits = [];
  const bars = new Set(
    [...ids].flatMap((id) => score.byId.get(id) ?? []).map((n) => barOf(score, n))
  );
  for (const bar of bars)
    for (const { note: n } of bar.items) {
      if (!n?.pitch || n.tieStop || n.grace) continue;
      if (!places.has(`${n.staff}:${n.pitch.step}${n.pitch.octave}`)) continue;
      const needed = n.pitch.alter !== alterInForce(score, n, n.pitch.step, n.pitch.octave);
      const written = child(n.text, "accidental") !== null;
      if (needed === written || (written && !ids.has(n.id))) continue; // (a reminder can stay)
      const bare = remove(n.text, "accidental");
      const sign = ACCIDENTALS[n.pitch.alter];
      const text =
        needed && sign
          ? insertAfter(
              bare,
              ["duration", "tie", "voice", "type", "dot"],
              `<accidental>${sign}</accidental>`
            )
          : bare;
      edits.push({ from: n.from, to: n.to, text });
    }
  return apply(xml, edits);
}

function setPitch(score: Score, note: ScoreNote, to: Pitch): string {
  const tie = tieOf(score, note);
  const ids = new Set(tie.map((n) => n.id));
  const from = note.pitch!;
  const places = new Set(
    tie.flatMap((n) => [
      `${n.staff}:${from.step}${from.octave}`,
      `${n.staff}:${to.step}${to.octave}`,
    ])
  );
  const xml = apply(
    score.xml,
    tie.map((n) => ({ from: n.from, to: n.to, text: withPitch(n.text, to) }))
  );
  return respell(xml, ids, places);
}

/** A note out of its chord: the next one takes its place at the head, if it was there */
function outOfChord(chord: ScoreNote[], n: ScoreNote): Edits {
  const edits: Edits = [{ from: n.from, to: n.to, text: "" }];
  if (n.chord) return edits;
  const heir = chord[1];
  let text = remove(heir.text, "chord");
  if (!has(text, "beam"))
    text = insertAfter(text, ["type", "dot", "stem", "staff"], part(n.text, "beam"));
  const marks = part(n.text, "slur") + part(n.text, "tuplet");
  if (marks)
    text = has(text, "notations")
      ? text.replace(/<notations[^>]*>/, (o) => o + marks)
      : text.replace("</note>", `<notations>${marks}</notations></note>`);
  edits.push({ from: heir.from, to: heir.to, text });
  return edits;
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
  const { divisions } = barOf(score, note);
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
    edits[edits.length - 1].text += rests(-need, note, divisions);
  } else {
    const { items, backup, slack } = following(score, note);
    // The rest of the voice moves along into the time it leaves empty...
    const pushed = Math.min(slack, need);
    need -= pushed;
    if (pushed && backup) {
      const text = backup.text.replace(
        /<duration>[^<]*<\/duration>/,
        `<duration>${units(backup.duration + pushed, divisions)}</duration>`
      );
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
        const text = `<forward><duration>${units(left, divisions)}</duration></forward>`;
        edits.push({ from: item.from, to: item.to, text });
        continue;
      }
      const whole = n.pitch !== null && writtenValue(left) !== null;
      chordOf(score, n).forEach((c, i) => {
        touched.add(c.id);
        if (whole)
          return edits.push({ from: c.from, to: c.to, text: withLength(c.text, left, divisions) });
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
    const at = n.pitch.octave * 7 + STEPS.indexOf(n.pitch.step) + fix.by;
    const step = STEPS[((at % 7) + 7) % 7];
    const octave = Math.floor(at / 7);
    to = { step, octave, alter: alterInForce(score, tieOf(score, n)[0], step, octave) };
  } else return null;
  const midi = midiOf(to);
  const same = to.alter === n.pitch.alter && fix.kind === "alter";
  if (same || midi < LOWEST || midi > HIGHEST) return null;
  // Not onto another note of its chord
  const taken = chordOf(score, n).some((c) => c !== n && c.pitch && midiOf(c.pitch) === midi);
  return taken && fix.kind === "alter" ? null : to;
}

/** The score with a note fixed (notes still numbered), or null if it can't be */
function fixXml(tagged: string, id: number, fix: NoteFix): string | null {
  for (let xml = tagged, tries = 0; tries < 8; tries++) {
    const score = readScore(xml);
    const note = score.byId.get(id);
    if (!note?.pitch || note.grace) return null;
    try {
      if (fix.kind === "delete") return deleteNote(score, note);
      if (fix.kind === "length") {
        if (Math.abs(fix.ticks - note.duration) < 0.5) return null;
        return fix.ticks <= longest(score, note) + 0.5 ? setLength(score, note, fix.ticks) : null;
      }
      const to = fixedPitch(score, note, fix);
      return to && setPitch(score, note, to);
    } catch (err) {
      if (!(err instanceof TooFine)) return null;
      xml = refine(xml);
    }
  }
  return null;
}

// ── What's played ────────────────────────────────────────────────────────────

type Playback = Pick<MusicDocument, "notes" | "ppq" | "tempoMap">;

/** Each heard note's playback notes: one for every time it's played */
function playedBy(score: Score, heard: HeardNote[], doc: Playback): Map<number, NoteEvent[]> {
  const straight = Array.from(
    { length: Math.max(0, ...score.parts.map((p) => p.length)) },
    (_, i) => i
  );
  const repeated = playOrder(score.xml);
  const byBar = new Map<number, HeardNote[]>();
  for (const h of heard) {
    const list = byBar.get(h.bar);
    if (list) list.push(h);
    else byBar.set(h.bar, [h]);
  }
  let best = new Map<number, NoteEvent[]>();
  let bestCount = -1;
  // The playback may leave the repeats out: whichever fits it better
  for (const order of [repeated, straight]) {
    const starts = barStarts(score, order);
    const refs = order.flatMap((bar, i) =>
      (byBar.get(bar) ?? []).map((h) => ({
        id: h.id,
        midi: h.midi,
        start: Math.round(starts[i] + h.offset),
        bar: i,
      }))
    );
    const found = matchSheetNotes(refs, doc.notes, doc.ppq);
    // In unison, each note of the score has its own in the playback, if it's there
    const taken = new Set<NoteEvent>();
    const played = new Map<number, NoteEvent[]>();
    let count = 0;
    for (const r of refs) {
      const first = found.get(`${r.midi}@${r.start}`);
      if (!first) continue;
      const event = !taken.has(first)
        ? first
        : doc.notes.find(
            (n) =>
              !taken.has(n) &&
              n.midi === r.midi &&
              Math.abs(n.startTick - first.startTick) <= doc.ppq / 16
          );
      if (!event) continue;
      taken.add(event);
      count++;
      const list = played.get(r.id);
      if (list) list.push(event);
      else played.set(r.id, [event]);
    }
    if (count > bestCount) {
      best = played;
      bestCount = count;
    }
  }
  return best;
}

function replay(before: Score, after: Score, doc: Playback): NoteEvent[] | null {
  if (!doc.notes.length) return doc.notes; // only the sheet so far
  const was = heardNotes(before);
  const is = new Map(heardNotes(after).map((h) => [h.id, h]));
  const changed = was.filter((h) => {
    const now = is.get(h.id);
    return (
      !now ||
      now.midi !== h.midi ||
      Math.abs(now.offset - h.offset) > 0.5 ||
      Math.abs(now.duration - h.duration) > 0.5
    );
  });
  const played = playedBy(before, was, doc);
  if (changed.length && !changed.some((h) => played.has(h.id))) return null;
  const next = new Map<NoteEvent, NoteEvent | null>();
  const toTicks = (t: number) => Math.round((t * doc.ppq) / TICKS);
  for (const h of changed) {
    const now = is.get(h.id);
    for (const e of played.get(h.id) ?? []) {
      if (!now) {
        next.set(e, null);
        continue;
      }
      const startTick = Math.max(0, e.startTick + toTicks(now.offset - h.offset));
      const durationTick = Math.max(1, e.durationTick + toTicks(now.duration - h.duration));
      const moved = startTick !== e.startTick;
      const sameEnd = !moved && durationTick === e.durationTick;
      const seconds = (tick: number) => docTickToSeconds(tick, doc.tempoMap, doc.ppq);
      next.set(e, {
        ...e,
        midi: now.midi,
        pitch: midiToPitch(now.midi),
        startTick,
        durationTick,
        startSeconds: moved ? seconds(startTick) : e.startSeconds,
        endSeconds: sameEnd ? e.endSeconds : seconds(startTick + durationTick),
      });
    }
  }
  return doc.notes
    .flatMap((n) => {
      const fixed = next.get(n);
      return fixed === undefined ? [n] : fixed ? [fixed] : [];
    })
    .sort((a, b) => a.startSeconds - b.startSeconds);
}

// ── The document ─────────────────────────────────────────────────────────────

const lengthOf = (notes: NoteEvent[], otherwise: number) =>
  notes.length ? notes.reduce((end, n) => Math.max(end, n.endSeconds), 0) : otherwise;

export const snapshotScore = (doc: MusicDocument): ScoreSnapshot => ({
  musicXml: doc.musicXml!,
  notes: doc.notes,
  totalDuration: doc.totalDuration,
});

/**
 * The document with note number `id` of its score fixed, and that note's
 * number now (null once deleted). Null: the fix can't be made.
 */
export function fixNote(
  doc: MusicDocument,
  id: number,
  fix: NoteFix
): { doc: MusicDocument; id: number | null } | null {
  if (!doc.musicXml) return null;
  const tagged = tagNotes(doc.musicXml);
  const xml = fixXml(tagged, id, fix);
  if (!xml) return null;
  const after = readScore(xml);
  const notes = replay(readScore(tagged), after, doc);
  if (!notes) return null;
  const at = after.notes.findIndex((n) => n.id === id && n.pitch);
  return {
    doc: {
      ...doc,
      musicXml: untagNotes(xml),
      notes,
      totalDuration: lengthOf(notes, doc.totalDuration),
      scoreSnapshot: doc.scoreSnapshot ?? snapshotScore(doc),
    },
    id: at < 0 ? null : at,
  };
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
    totalDuration: score.totalDuration,
    // Back to the score as imported: nothing left to restore
    scoreSnapshot: original?.musicXml === score.musicXml ? undefined : original,
  };
}

/** A notehead on the sheet, by where it is: part, staff and bar from 0, ticks into the bar */
export interface SheetPlace {
  part: number;
  staff: number;
  bar: number;
  offset: number;
  midi: number;
}

/** The number of the score's note each notehead is, or null where it can't be told */
export function notesOnSheet(score: Score, places: (SheetPlace | undefined)[]): (number | null)[] {
  const key = (p: { part: number; staff: number; bar: number; midi: number }) =>
    `${p.part}:${p.staff}:${p.bar}:${p.midi}`;
  const written = new Map<string, ScoreNote[]>();
  for (const n of score.notes) {
    if (!n.pitch || n.grace) continue;
    const k = key({ ...n, midi: midiOf(n.pitch) });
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
    taken.add(n);
    return n.id;
  });
}
