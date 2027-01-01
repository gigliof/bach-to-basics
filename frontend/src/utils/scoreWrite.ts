/**
 * What every correction to the score is written with (scoreFix, scoreAdd,
 * scoreSigns): finding a note's chord, tie and voice, and rewriting its
 * MusicXML so the bar still adds up and the accidentals are still right.
 */
import {
  NOTE_ID,
  STEPS,
  TICKS,
  barSpan,
  child,
  has,
  heardNotes,
  readScore,
  type Pitch,
  type Score,
  type ScoreBar,
  type ScoreItem,
  type ScoreNote,
  type Step,
} from "./scoreXml";

/** The lengths on offer, in ticks */
export const NOTE_VALUES = [
  { name: "whole", ticks: 4 * TICKS },
  { name: "half", ticks: 2 * TICKS },
  { name: "quarter", ticks: TICKS },
  { name: "eighth", ticks: TICKS / 2 },
  { name: "16th", ticks: TICKS / 4 },
] as const;
/** Every value a rest can have */
export const VALUES = [
  ...NOTE_VALUES,
  { name: "32nd", ticks: TICKS / 8 },
  { name: "64th", ticks: TICKS / 16 },
  { name: "128th", ticks: TICKS / 32 },
];

/** "quarter", dotted: how a length is written, if it's a single note */
export function writtenValue(ticks: number): { ticks: number; name: string; dot: boolean } | null {
  for (const v of VALUES) {
    if (Math.abs(v.ticks - ticks) < 0.5) return { ...v, dot: false };
    if (Math.abs(v.ticks * 1.5 - ticks) < 0.5) return { ...v, dot: true };
  }
  return null;
}

const SHARP_ORDER: Step[] = ["F", "C", "G", "D", "A", "E", "B"];
/** What the key makes of a note */
export function keyAlter(fifths: number, step: Step): number {
  const i = SHARP_ORDER.indexOf(step);
  if (fifths > 0) return i < fifths ? 1 : 0;
  return 6 - i < -fifths ? -1 : 0;
}

export const barOf = (score: Score, n: ScoreNote) => score.parts[n.part]![n.bar];

/** What a note without an accidental would be there: the key, or one earlier in the bar */
export function alterAt(bar: ScoreBar, staff: number, offset: number, step: Step, octave: number) {
  let alter = keyAlter(bar.fifths[staff] ?? bar.fifths[0] ?? 0, step);
  let when = -1;
  for (const { note: n } of bar.items) {
    if (!n?.pitch || n.staff !== staff || n.tieStop) continue;
    if (n.pitch.step !== step || n.pitch.octave !== octave) continue;
    if (n.offset < offset && n.offset >= when) {
      alter = n.pitch.alter;
      when = n.offset;
    }
  }
  return alter;
}
export const alterInForce = (score: Score, at: ScoreNote, step: Step, octave: number) =>
  alterAt(barOf(score, at)!, at.staff, at.offset, step, octave);

/** Lines and spaces up from C0, and back */
export const height = (p: Pick<Pitch, "step" | "octave">) => p.octave * 7 + STEPS.indexOf(p.step);
export const atHeight = (h: number): Pick<Pitch, "step" | "octave"> => ({
  step: STEPS[((h % 7) + 7) % 7]!,
  octave: Math.floor(h / 7),
});

/** The notes of a bar whose accidental is their own, or an earlier one's in the bar: not the key's */
export function heldBy(bar: ScoreBar): Set<ScoreNote> {
  const own = new Set<ScoreNote>();
  const since = new Map<string, number>();
  const notes = bar.items.flatMap((i) => (i.note?.pitch ? [i.note] : []));
  for (const n of notes.sort((a, b) => a.offset - b.offset)) {
    const place = placeOf(n.staff, n.pitch!);
    const inKey = keyAlter(bar.fifths[n.staff] ?? bar.fifths[0] ?? 0, n.pitch!.step);
    if (n.pitch!.alter !== inKey || child(n.text, "accidental") !== null || since.has(place)) {
      own.add(n);
      if (!n.tieStop) since.set(place, n.offset);
    }
  }
  return own;
}

/** The notes struck together in one voice */
export function chordOf(score: Score, n: ScoreNote): ScoreNote[] {
  const notes = barOf(score, n)!.items.flatMap((i) => i.note ?? []);
  let first = notes.indexOf(n);
  while (first > 0 && notes[first]!.chord) first--;
  let end = first + 1;
  while (end < notes.length && notes[end]!.chord) end++;
  return notes.slice(first, end);
}

/** All the notes of a tie, from any of them */
export function tieOf(score: Score, n: ScoreNote): ScoreNote[] {
  const ids = heardNotes(score).find((h) => h.ids.includes(n.id))?.ids ?? [n.id];
  return ids.map((id) => score.byId.get(id)!);
}

/** What a voice has from an item of the bar on, up to the end or to where another voice starts */
export function voiceFrom(bar: ScoreBar, index: number, voice: string, at: number) {
  const items: ScoreItem[] = [];
  let end = at;
  let backup: ScoreItem | null = null;
  for (const item of bar.items.slice(index)) {
    if (item.kind === "backup" || (item.note && item.note.voice !== voice)) {
      backup = item.kind === "backup" ? item : null;
      break;
    }
    items.push(item);
    end += item.duration;
  }
  /** Time its voice leaves empty at the end of the bar (often a dot that wasn't read) */
  const slack = Math.max(0, barSpan(bar) - end);
  return { items, backup, end, slack: slack < 1 ? 0 : slack };
}

/** The item after a note's chord */
export const indexAfter = (score: Score, n: ScoreNote) => {
  const chord = chordOf(score, n);
  return barOf(score, n)!.items.findIndex((i) => i.note === chord[chord.length - 1]) + 1;
};

/** What comes after a note in its voice */
export const following = (score: Score, n: ScoreNote) =>
  voiceFrom(barOf(score, n)!, indexAfter(score, n), n.voice, n.offset + n.duration);

export const fixedLength = (n: ScoreNote) => n.tieStart || n.tieStop || n.tuplet || n.grace;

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

export type Edits = { from: number; to: number; text: string }[];
export const apply = (xml: string, edits: Edits) =>
  [...edits]
    .sort((a, b) => b.from - a.from || b.to - a.to)
    .reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), xml);

export const remove = (text: string, tag: string) =>
  text.replace(new RegExp(`\\s*<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g"), "");

/** Put `el` after the last of `tags` in a note */
export function insertAfter(text: string, tags: string[], el: string): string {
  let at = -1;
  for (const tag of tags)
    for (const m of text.matchAll(
      new RegExp(`<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g")
    ))
      at = Math.max(at, m.index + m[0].length);
  return at < 0 ? text : text.slice(0, at) + el + text.slice(at);
}

/** Why a correction can't be made, to tell the user */
export class Refused extends Error {}

/** <duration> has whole numbers: a note too short for the file's units needs finer ones */
export class TooFine extends Error {
  /** How many times finer */
  readonly by: number;
  constructor(by: number) {
    super("too fine");
    this.by = by;
  }
}
export function units(ticks: number, divisions: number): number {
  const n = (ticks * divisions) / TICKS;
  const whole = (x: number) => Math.abs(x - Math.round(x)) < 1e-4;
  if (whole(n)) return Math.round(n);
  const by = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48].find((k) => whole(n * k));
  if (!by) throw new Error("no such length");
  throw new TooFine(by);
}
export const refine = (xml: string, by: number) =>
  xml.replace(
    /<(divisions|duration)>\s*(\d+(?:\.\d+)?)\s*<\/\1>/g,
    (_, tag: string, n: string) => `<${tag}>${Number(n) * by}</${tag}>`
  );

export const withDuration = (text: string, ticks: number, divisions: number) =>
  text.replace(/<duration>[^<]*<\/duration>/, `<duration>${units(ticks, divisions)}</duration>`);

const pitchText = (p: Pitch) =>
  `<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ""}<octave>${p.octave}</octave></pitch>`;

export function withPitch(text: string, p: Pitch): string {
  return remove(text, "accidental").replace(/<pitch(?=[\s>])[^>]*>[\s\S]*?<\/pitch>/, pitchText(p));
}

export function withLength(text: string, ticks: number, divisions: number): string {
  const value = writtenValue(ticks);
  if (!value) throw new Error("not a single note");
  const bare = withDuration(remove(remove(text, "type"), "dot"), ticks, divisions);
  const type = `<type>${value.name}</type>${value.dot ? "<dot/>" : ""}`;
  return insertAfter(bare, ["duration", "tie", "instrument", "footnote", "level", "voice"], type);
}

export const part = (text: string, tag: string) =>
  text
    .match(new RegExp(`<${tag}(?=[\\s/>])(?:[^>]*/>|[^>]*>[\\s\\S]*?</${tag}>)`, "g"))
    ?.join("") ?? "";

/** The same moment without a note */
export function asRest(n: ScoreNote): string {
  const open = /^<note[^>]*>/.exec(n.text)![0];
  const keep = ["duration", "voice", "type", "dot", "time-modification", "staff"];
  const tuplet = part(n.text, "tuplet");
  return `${open}<rest/>${keep.map((t) => part(n.text, t)).join("")}${
    tuplet && `<notations>${tuplet}</notations>`
  }</note>`;
}

/** Rests that fill `ticks`: the shortest first, so they end on the beat, or last, after one */
export function rests(
  ticks: number,
  like: ScoreNote,
  divisions: number,
  longestFirst = false
): string {
  let out = "";
  let left = ticks;
  for (const v of VALUES)
    while (left >= v.ticks - 0.5) {
      const rest =
        `<note><rest/><duration>${units(v.ticks, divisions)}</duration>` +
        `${part(like.text, "voice")}<type>${v.name}</type>${part(like.text, "staff")}</note>`;
      out = longestFirst ? out + rest : rest + out;
      left -= v.ticks;
    }
  if (left > 0.5) throw new Error("no such rest");
  return out;
}

/** The other end of each slur on a note that goes away */
export function looseSlurs(score: Score, gone: ScoreNote[]): Edits {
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
export function unbeam(xml: string, ids: Set<number>): string {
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

/**
 * The accidentals each of these bars needs, now that a note in it changed.
 * `places`: the lines and spaces to look at ("staff:step octave"), or all of them.
 */
export function respell(
  xml: string,
  ids: Set<number>,
  places: Set<string> | null,
  also: { part: number; bar: number }[] = []
): string {
  const score = readScore(xml);
  const edits: Edits = [];
  const bars = new Set([
    ...[...ids].flatMap((id) => score.byId.get(id) ?? []).map((n) => barOf(score, n)),
    ...also.map((b) => score.parts[b.part]![b.bar]),
  ]);
  for (const bar of bars)
    for (const { note: n } of bar!.items) {
      if (!n?.pitch || n.tieStop || n.grace) continue;
      if (places && !places.has(`${n.staff}:${n.pitch.step}${n.pitch.octave}`)) continue;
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

export const placeOf = (staff: number, p: Pitch) => `${staff}:${p.step}${p.octave}`;

/** A new note, in the voice and staff of another */
export function newNote(
  id: number,
  pitch: Pitch,
  ticks: number,
  divisions: number,
  { voice, staff, chord = false }: { voice: string; staff: string; chord?: boolean }
): string {
  const value = writtenValue(ticks);
  if (!value) throw new Error("not a single note");
  return (
    `<note ${NOTE_ID}="${id}">${chord ? "<chord/>" : ""}${pitchText(pitch)}` +
    `<duration>${units(ticks, divisions)}</duration>${voice}` +
    `<type>${value.name}</type>${value.dot ? "<dot/>" : ""}${staff}</note>`
  );
}

/** A note out of its chord: the next one takes its place at the head, if it was there */
export function outOfChord(chord: ScoreNote[], n: ScoreNote): Edits {
  const edits: Edits = [{ from: n.from, to: n.to, text: "" }];
  if (n.chord) return edits;
  const heir = chord[1]!;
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
