/**
 * Puts notes on the score that weren't read: in place of a rest, in a chord, or
 * between two others, which then move along. Also joins notes in a tie or a
 * triplet, and gives a note to the other hand.
 */
import {
  TICKS,
  barStarts,
  child,
  has,
  midiOf,
  nominal,
  readScore,
  type Pitch,
  type Score,
  type ScoreBar,
  type ScoreItem,
  type ScoreNote,
} from "./scoreXml";
import {
  Refused,
  VALUES,
  alterAt,
  apply,
  asRest,
  atHeight,
  barOf,
  chordOf,
  height,
  indexAfter,
  insertAfter,
  looseSlurs,
  newNote,
  outOfChord,
  part,
  placeOf,
  remove,
  respell,
  rests,
  tieOf,
  unbeam,
  units,
  voiceFrom,
  withDuration,
  writtenValue,
  type Edits,
} from "./scoreWrite";

/** Where a note is to go: tapped on the sheet */
export interface Spot {
  part: number;
  staff: number;
  bar: number;
  /** The line or space, up from C0 */
  height: number;
  /** Ticks into the bar of the notes it's level with, or null between two moments */
  at: number | null;
  /** Ticks into the bar of the last notes or rest of its staff before it (-1: none) */
  after: number;
}

const FULL = "This bar is full: shorten or delete a note first.";
const newId = (score: Score) => Math.max(-1, ...score.notes.map((n) => n.id)) + 1;
const isRest = (i: ScoreItem | undefined) => !!i?.note && !i.note.pitch && !i.note.tuplet;

/** The longest single value that fits, no longer than asked */
function fitting(asked: number, room: number): number {
  if (asked <= room + 0.5) return asked;
  const value = VALUES.flatMap((v) => [v.ticks * 1.5, v.ticks])
    .sort((a, b) => b - a)
    .find((t) => t <= room + 0.5);
  if (!value) throw new Refused(FULL);
  return value;
}

/** A voice of the bar without its beams, which are about to be wrong */
function plain(score: Score, bar: ScoreBar, voice: string): Score {
  const ids = bar.items.flatMap(({ note: n }) =>
    n && n.voice === voice && has(n.text, "beam") ? [n.id] : []
  );
  return ids.length ? readScore(unbeam(score.xml, new Set(ids))) : score;
}

const voiceAndStaff = (n: ScoreNote) => ({
  voice: part(n.text, "voice"),
  staff: part(n.text, "staff"),
});

/**
 * Room for `need` ticks more in a voice, from an item of its bar on: the time the
 * voice leaves empty, then the rests that follow. What's before them moves along.
 */
function roomAfter(bar: ScoreBar, index: number, voice: string, at: number, need: number) {
  const { items, backup, slack } = voiceFrom(bar, index, voice, at);
  const edits: Edits = [];
  const pushed = Math.min(slack, need);
  if (pushed && backup) {
    const text = withDuration(backup.text, backup.duration + pushed, bar.divisions);
    edits.push({ from: backup.from, to: backup.to, text });
  }
  const left = need - pushed;
  return takeRests(items, bar, left, edits) ? edits : null;
}

function takeRests(items: ScoreItem[], bar: ScoreBar, need: number, edits: Edits): boolean {
  for (const item of items) {
    if (need < 0.5) break;
    if (!isRest(item)) continue;
    const over = Math.max(0, item.duration - need);
    need = Math.max(0, need - item.duration);
    const text = over > 0.5 ? rests(over, item.note!, bar.divisions) : "";
    edits.push({ from: item.from, to: item.to, text });
  }
  return need < 0.5;
}

/** A note in the time of a rest (and of the rests after it, if it's longer) */
function intoRest(score: Score, rest: ScoreNote, at: number, ticks: number, note: NewNote): string {
  const bar = barOf(score, rest);
  const { divisions } = bar!;
  if (rest.tuplet) {
    const text = asRest(rest)
      .replace(/^<note[^>]*><rest\/>/, "")
      .replace(/<\/note>$/, "");
    const [open, pitch] = /^(<note[^>]*>)(<pitch>.*?<\/pitch>)/
      .exec(note(rest.duration * 1.5, voiceAndStaff(rest)))!
      .slice(1);
    return apply(score.xml, [
      { from: rest.from, to: rest.to, text: `${open}${pitch}${text}</note>` },
    ]);
  }
  const first = bar!.items.findIndex((i) => i.note === rest);
  let last = first;
  let end = rest.offset + rest.duration;
  const more = () => {
    const next = bar!.items[last + 1]!;
    return isRest(next) && next.note!.voice === rest.voice && next.note!.staff === rest.staff
      ? next
      : null;
  };
  while (end < at + ticks - 0.5) {
    const next = more();
    if (!next) break;
    end += next.duration;
    last++;
  }
  const length = fitting(ticks, end - at);
  const text =
    rests(at - rest.offset, rest, divisions, true) +
    note(length, voiceAndStaff(rest)) +
    rests(end - at - length, rest, divisions);
  return apply(score.xml, [{ from: rest.from, to: bar!.items[last]!.to, text }]);
}

/** The text of the note to put in, once its length and voice are known */
type NewNote = (ticks: number, like: { voice: string; staff: string; chord?: boolean }) => string;

/** A note in a voice of its own, over what the staff already has */
function newVoice(score: Score, bar: ScoreBar, staff: number, at: number, text: NewNote) {
  const used = new Set(bar.items.flatMap((i) => i.note?.voice ?? []));
  const usual = [1, 2, 3, 4].map((v) => String(v + 4 * staff)).find((v) => !used.has(v));
  const voice = usual ?? String(Math.max(...[...used].map(Number).filter(Boolean), 8) + 1);
  const staves = score.notes.some((n) => n.part === bar.part && has(n.text, "staff"));
  const now = bar.items.reduce(
    (t, i) => Math.max(0, t + (i.kind === "backup" ? -i.duration : i.duration)),
    0
  );
  const go = (tag: string, ticks: number) =>
    ticks > 0.5 ? `<${tag}><duration>${units(ticks, bar.divisions)}</duration></${tag}>` : "";
  const xml =
    go("backup", now) +
    go("forward", at) +
    text(0, {
      voice: `<voice>${voice}</voice>`,
      staff: staves ? `<staff>${staff + 1}</staff>` : "",
    });
  const end = bar.items[bar.items.length - 1]?.to ?? bar.to;
  return apply(score.xml, [{ from: end, to: end, text: xml }]);
}

/** A tapped note: the score with it, and its number */
export function placeNote(score: Score, spot: Spot, ticks: number): { xml: string; id: number } {
  const bar = score.parts[spot.part]?.[spot.bar];
  if (!bar) throw new Refused(FULL);
  const id = newId(score);
  const at = spot.at ?? Math.max(0, spot.after);
  const place = atHeight(spot.height);
  const pitchAt = (offset: number): Pitch => {
    const alter = alterAt(bar, spot.staff, offset, place.step, place.octave);
    return { ...place, alter };
  };
  const done = (xml: string, pitch: Pitch) => ({
    xml: respell(xml, new Set([id]), new Set([placeOf(spot.staff, pitch)])),
    id,
  });
  const own = bar.items.flatMap(({ note: n }) =>
    n && n.staff === spot.staff && !n.grace && !n.chord ? [n] : []
  );
  const { divisions } = bar;

  // Level with a note: in a chord with it, the nearest if there are two voices
  const heads = own.filter((n) => n.pitch && spot.at !== null && Math.abs(n.offset - at) < 1);
  if (heads.length) {
    const far = (n: ScoreNote) =>
      Math.min(...chordOf(score, n).map((c) => Math.abs(height(c.pitch!) - spot.height)));
    const head = heads.sort((a, b) => far(a) - far(b))[0]!;
    const pitch = pitchAt(head.offset);
    const chord = chordOf(score, head);
    if (chord.some((c) => midiOf(c.pitch!) === midiOf(pitch)))
      throw new Refused("That note is already there.");
    const last = chord[chord.length - 1]!;
    const bare = (tag: string) => part(head.text, tag);
    const text = newNote(id, pitch, TICKS, divisions, {
      voice: "",
      staff: "",
      chord: true,
    }).replace(
      /<duration>.*<\/note>$/,
      ["duration", "voice", "type", "dot", "time-modification", "stem", "staff"]
        .map(bare)
        .join("") + "</note>"
    );
    return done(apply(score.xml, [{ from: last.to, to: last.to, text }]), pitch);
  }

  // In a rest
  const covers = (n: ScoreNote, t: number) =>
    !n.pitch && n.offset <= t + 0.5 && n.offset + n.duration > t + 0.5;
  const rest = own.find((n) => covers(n, at));
  if (rest) {
    const into = (start: number) => {
      const pitch = pitchAt(start);
      const text: NewNote = (t, like) => newNote(id, pitch, t, divisions, like);
      return done(intoRest(score, rest, start, ticks, text), pitch);
    };
    try {
      return into(at);
    } catch (err) {
      // Not a moment a rest can be split at: from its start
      if (err instanceof Refused || Math.abs(at - rest.offset) < 0.5) throw err;
      if (err instanceof Error && err.name !== "Error") throw err;
      return into(rest.offset);
    }
  }

  // An empty staff
  if (!own.length) {
    const pitch = pitchAt(at);
    const length = fitting(ticks, Math.max(nominal(bar), bar.length) - at);
    const xml = newVoice(score, bar, spot.staff, at, (_, like) =>
      newNote(id, pitch, length, divisions, like)
    );
    return done(xml, pitch);
  }

  // Between two notes: those after it move along
  const before = own
    .filter((n) => n.offset <= spot.after + 0.5)
    .sort((a, b) => b.offset - a.offset)[0];
  const voice = (before ?? own[0]!).voice;
  const flat = plain(score, bar, voice);
  if (flat !== score) return placeNote(flat, spot, ticks);
  const index = before ? indexAfter(score, before) : bar.items.findIndex((i) => i.note === own[0]);
  const start = before ? before.offset + before.duration : own[0]!.offset;
  const next = bar.items[index]?.note;
  const goesOn = before && chordOf(score, before).some((c) => c.tieStart);
  if (goesOn || (next?.voice === voice && (next.tieStop || (before?.tuplet && next.tuplet))))
    throw new Refused("A note can't go inside a tie or a triplet.");
  let offset = start;
  let edits = roomAfter(bar, index, voice, start, ticks);
  if (!edits) {
    // No rest after it: one before, and the notes from there to here move back
    const earlier: ScoreItem[] = [];
    for (let i = index - 1; i >= 0; i--) {
      const item = bar.items[i]!;
      if (item.kind === "backup" || (item.note && item.note.voice !== voice)) break;
      earlier.push(item);
    }
    edits = [];
    if (!takeRests(earlier, bar, ticks, edits)) throw new Refused(FULL);
    offset -= ticks;
  }
  const pitch = pitchAt(offset);
  const point = index ? bar.items[index - 1]!.to : bar.items[0]!.from;
  const text = newNote(id, pitch, ticks, divisions, voiceAndStaff(before ?? own[0]!));
  // Right after a rest that goes, or before one: the same place in the text
  const same = edits.find((e) => (index ? e.to === point : e.from === point));
  if (same) same.text = index ? same.text + text : text + same.text;
  else edits.push({ from: point, to: point, text });
  return done(apply(score.xml, edits), pitch);
}

/** The pitch a rest starts from as a note: the one before it on its staff */
function pitchFor(score: Score, rest: ScoreNote): Pitch {
  const staff = score.notes.filter(
    (n) => n.part === rest.part && n.staff === rest.staff && n.pitch && !n.grace
  );
  const before = staff.filter(
    (n) => n.bar < rest.bar || (n.bar === rest.bar && n.offset < rest.offset)
  );
  const near = (before[before.length - 1] ?? staff[0])?.pitch;
  const place = near
    ? atHeight(height(near))
    : { step: "C" as const, octave: rest.staff || rest.part ? 3 : 5 };
  const alter = alterAt(barOf(score, rest)!, rest.staff, rest.offset, place.step, place.octave);
  return { ...place, alter };
}

/** A note in place of a rest, as long as it */
export function fillRest(score: Score, rest: ScoreNote): { xml: string; id: number } {
  const pitch = pitchFor(score, rest);
  const { divisions } = barOf(score, rest)!;
  const id = newId(score);
  const xml = intoRest(score, rest, rest.offset, fitting(rest.duration, rest.duration), (t, like) =>
    newNote(id, pitch, writtenValue(t) ? t : fitting(t, t - 1), divisions, like)
  );
  return { xml: respell(xml, new Set([id]), new Set([placeOf(rest.staff, pitch)])), id };
}

// ── Ties ─────────────────────────────────────────────────────────────────────

/** The note a tie from this one goes to: the next, of the same pitch, right after it */
export function tieEnd(score: Score, n: ScoreNote): ScoreNote | null {
  if (!n.pitch || n.grace) return null;
  const starts = barStarts(
    score,
    score.parts[n.part]!.map((_, i) => i)
  );
  const end = starts[n.bar]! + n.offset + n.duration;
  const ends = score.notes.filter(
    (o) =>
      o !== n &&
      o.part === n.part &&
      o.staff === n.staff &&
      ((o.bar === n.bar && o.voice === n.voice) || o.bar === n.bar + 1) &&
      o.pitch &&
      !o.grace &&
      o.pitch.step === n.pitch!.step &&
      midiOf(o.pitch) === midiOf(n.pitch!) &&
      Math.abs(starts[o.bar]! + o.offset - end) < 1 &&
      (n.tieStart ? o.tieStop : !o.tieStop)
  );
  return ends.find((o) => o.voice === n.voice) ?? ends[0] ?? null;
}

const NOTATIONS_AFTER = [
  ...["duration", "tie", "voice", "type", "dot", "accidental", "time-modification"],
  ...["stem", "notehead", "staff", "beam"],
];
export const withNotation = (text: string, mark: string) =>
  has(text, "notations")
    ? text.replace(/<notations[^>]*>/, (o) => o + mark)
    : insertAfter(text, NOTATIONS_AFTER, `<notations>${mark}</notations>`);
export const withoutEmpty = (text: string) => text.replace(/\s*<notations>\s*<\/notations>/, "");

export const tied = (text: string, type: "start" | "stop") =>
  withNotation(
    insertAfter(text, ["duration", "tie"], `<tie type="${type}"/>`),
    `<tied type="${type}"/>`
  );
export const untied = (text: string, type: "start" | "stop") =>
  withoutEmpty(
    text.replace(new RegExp(`\\s*<tied?\\s[^>]*type="${type}"[^>]*?(?:/>|></tied?>)`, "g"), "")
  );

export function toggleTie(score: Score, n: ScoreNote): string {
  const end = tieEnd(score, n);
  if (!end && !n.tieStart) throw new Refused("A tie needs the same note right after this one.");
  const edits: Edits = [
    { from: n.from, to: n.to, text: n.tieStart ? untied(n.text, "start") : tied(n.text, "start") },
  ];
  if (end) {
    const text = n.tieStart
      ? untied(end.text, "stop")
      : tied(remove(end.text, "accidental"), "stop");
    edits.push({ from: end.from, to: end.to, text });
  }
  const ids = new Set([n.id, ...(end ? [end.id] : [])]);
  return respell(apply(score.xml, edits), ids, new Set([placeOf(n.staff, n.pitch!)]));
}

// ── Triplets ─────────────────────────────────────────────────────────────────

/** The heads of the voice a note is in, around it, without a gap */
function voiceAround(score: Score, n: ScoreNote): ScoreNote[] {
  const bar = barOf(score, n);
  const head = chordOf(score, n)[0];
  const at = bar!.items.findIndex((i) => i.note === head);
  let from = at;
  while (from > 0 && bar!.items[from - 1]!.note?.voice === n.voice) from--;
  const heads: ScoreNote[] = [];
  for (const { note } of bar!.items.slice(from)) {
    if (note?.voice !== n.voice) break;
    if (!note.chord && !note.grace) heads.push(note);
  }
  return heads;
}

/** The three notes a triplet has, or would have with this one first; null: it can't be one */
export function tripletOf(score: Score, n: ScoreNote): { on: boolean; heads: ScoreNote[] } | null {
  if (n.grace) return null;
  const all = voiceAround(score, n);
  const at = all.indexOf(chordOf(score, n)[0]!);
  if (at < 0) return null;
  const alike = (heads: ScoreNote[]) =>
    heads.length === 3 && heads.every((h) => Math.abs(h.duration - heads[0]!.duration) < 0.5);
  if (n.tuplet) {
    let from = at;
    const starts = (h: ScoreNote) => /<tuplet\b[^>]*type="start"/.test(h.text);
    while (from > 0 && all[from - 1]!.tuplet && !starts(all[from]!)) from--;
    if (!starts(all[from]!)) from += Math.floor((at - from) / 3) * 3;
    const heads = all.slice(from, from + 3);
    const simple = heads.every(
      (h) =>
        h.tuplet && child(h.text, "actual-notes") === "3" && child(h.text, "normal-notes") === "2"
    );
    return simple && heads.includes(all[at]!) && alike(heads) ? { on: true, heads } : null;
  }
  const heads = all.slice(at, at + 3);
  const free = heads.every(
    (h) => !h.tuplet && chordOf(score, h).every((c) => !c.tieStart && !c.tieStop)
  );
  const value = heads[0] && writtenValue(heads[0].duration);
  return n.pitch && free && alike(heads) && value && !value.dot ? { on: false, heads } : null;
}

export function toggleTriplet(score: Score, n: ScoreNote): string {
  const triplet = tripletOf(score, n);
  if (!triplet) throw new Refused("A triplet needs three notes of the same length in a row.");
  const bar = barOf(score, n);
  const flat = plain(score, bar!, n.voice);
  if (flat !== score) return toggleTriplet(flat, flat.byId.get(n.id)!);
  const { on, heads } = triplet;
  const { divisions } = bar!;
  const now = heads[0]!.duration;
  const third = heads[2]!;
  const index = indexAfter(score, third);
  const end = third.offset + third.duration;
  const edits: Edits = [];
  heads.forEach((h, i) =>
    chordOf(score, h).forEach((c) => {
      let text: string;
      if (on) {
        text = withDuration(remove(c.text, "time-modification"), now * 1.5, divisions);
        text = withoutEmpty(remove(text, "tuplet"));
      } else {
        text = insertAfter(
          withDuration(c.text, (now * 2) / 3, divisions),
          ["duration", "tie", "voice", "type", "dot", "accidental"],
          "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
        );
        if (!has(c.text, "type"))
          text = insertAfter(
            text,
            ["duration", "tie", "voice"],
            `<type>${writtenValue(now)!.name}</type>`
          );
        if (c === h && i !== 1)
          text = withNotation(text, `<tuplet type="${i ? "stop" : "start"}"/>`);
      }
      edits.push({ from: c.from, to: c.to, text });
    })
  );
  if (on) {
    const room = roomAfter(bar!, index, n.voice, end, now * 1.5);
    if (!room) throw new Refused("There's no room in this bar for three full notes.");
    return apply(score.xml, [...edits, ...room]);
  }
  // The time it no longer takes: gone if the bar had too much, or a rest
  const { items, backup, end: voiceEnd } = voiceFrom(bar!, index, n.voice, end);
  const cut = Math.min(now, Math.max(0, voiceEnd - nominal(bar!)));
  if (cut && backup) {
    const text = withDuration(backup.text, backup.duration - cut, divisions);
    edits.push({ from: backup.from, to: backup.to, text });
  }
  if (now - cut > 0.5) {
    const text = rests(now - cut, third, divisions);
    // At the end of the bar, unless what's there goes on into the next one
    const last = items[items.length - 1];
    const goesOn = items.some(
      (i) => i.note?.tieStart && i.note.offset + i.note.duration > voiceEnd - 1
    );
    const lastOfThird = chordOf(score, third);
    if (last && !goesOn) edits.push({ from: last.to, to: last.to, text });
    else edits.find((e) => e.from === lastOfThird[lastOfThird.length - 1]!.from)!.text += text;
  }
  return apply(score.xml, edits);
}

// ── Hands ────────────────────────────────────────────────────────────────────

/** The other staff of a piano score: of the same part, or the other of two parts */
export function otherStaff(score: Score, n: ScoreNote): { part: number; staff: number } | null {
  if (!n.pitch || n.grace) return null;
  const staves = score.parts.flatMap((_, p) => {
    const last = Math.max(0, ...score.notes.map((o) => (o.part === p ? o.staff : 0)));
    return Array.from({ length: last + 1 }, (_, staff) => ({ part: p, staff }));
  });
  if (staves.length !== 2) return null;
  return staves.find((s) => s.part !== n.part || s.staff !== n.staff)!;
}

/** The note (with all of its tie) on the other staff, at the same pitch and time */
export function toOtherHand(score: Score, note: ScoreNote): string {
  let now = score;
  for (const { id } of tieOf(score, note)) now = readScore(moveOver(now, now.byId.get(id)!));
  return now.xml;
}

function moveOver(score: Score, n: ScoreNote): string {
  const to = otherStaff(score, n);
  if (!to) throw new Refused("This score doesn't have a staff for each hand.");
  const chord = chordOf(score, n);
  const { staff, offset, duration, bar } = n;
  const pitch = n.pitch!;

  // Off its staff...
  let xml: string;
  if (chord.length > 1) xml = apply(score.xml, outOfChord(chord, n));
  else {
    const edits = [{ from: n.from, to: n.to, text: asRest(n) }, ...looseSlurs(score, [n])];
    xml = unbeam(apply(score.xml, edits), new Set([n.id]));
    xml = withoutSilentVoice(readScore(xml), n);
  }
  // (the rest it left has its number no more)
  const rest = readScore(xml).byId.get(n.id);
  if (rest) {
    const text = rest.text.replace(/^<note[^>]*>/, "<note>");
    xml = renumber(apply(xml, [{ from: rest.from, to: rest.to, text }]), n.id);
  }

  // ...and on the other
  const after = readScore(xml);
  const there = after.parts[to.part]![bar];
  if (!there) throw new Refused("The other hand doesn't have this bar.");
  const own = there.items.flatMap(({ note: o }) =>
    o && o.staff === to.staff && !o.grace && !o.chord && Math.abs(o.offset - offset) < 1 ? [o] : []
  );
  const ties = part(n.text, "tie");
  const curves = part(n.text, "tied");
  const text = (like: { voice: string; staff: string; chord?: boolean }, copy?: ScoreNote) => {
    const value = ["type", "dot", "time-modification"]
      .map((t) => part((copy ?? n).text, t))
      .join("");
    return (
      newNote(n.id, pitch, TICKS, there.divisions, {
        voice: "",
        staff: "",
        chord: like.chord,
      }).replace(/<duration>.*$/, "") +
      `<duration>${units(duration, there.divisions)}</duration>${ties}${like.voice}${value}` +
      `${like.staff}${curves && `<notations>${curves}</notations>`}</note>`
    );
  };
  const join = own.find(
    (o) => o.pitch && Math.abs(o.duration - duration) < 0.5 && o.tuplet === n.tuplet
  );
  if (join) {
    const others = chordOf(after, join);
    if (others.some((o) => midiOf(o.pitch!) === midiOf(pitch)))
      throw new Refused("The other hand already plays this note.");
    const last = others[others.length - 1]!;
    const added = text({ ...voiceAndStaff(join), chord: true }, join);
    xml = apply(xml, [{ from: last.to, to: last.to, text: added }]);
  } else {
    if (n.tuplet)
      throw new Refused("A note of a triplet can only go to a chord of the other hand.");
    const room = there.items.find(({ note: o }) => {
      if (!o || o.pitch || o.tuplet || o.staff !== to.staff) return false;
      if (o.offset > offset + 0.5 || o.offset + o.duration < offset + 0.5) return false;
      let end = o.offset;
      for (const i of there.items.slice(there.items.findIndex((x) => x.note === o))) {
        if (!isRest(i) || i.note!.voice !== o.voice) break;
        end += i.duration;
      }
      return end > offset + duration - 0.5;
    })?.note;
    xml = room
      ? intoRest(after, room, offset, duration, (_, like) => text(like))
      : newVoice(after, there, to.staff, offset, (_, like) => text(like));
  }
  const places = new Set([placeOf(staff, pitch), placeOf(to.staff, pitch)]);
  return respell(xml, new Set([n.id]), places, [{ part: n.part, bar }]);
}

/** A voice left with nothing but rests, where its staff has another, needn't be seen */
function withoutSilentVoice(score: Score, { part, bar: index, staff, voice }: ScoreNote): string {
  const bar = score.parts[part]![index]!;
  const { items } = bar;
  const mine = (i: ScoreItem) => i.note?.voice === voice;
  const first = items.findIndex(mine);
  let end = first;
  while (end < items.length && items[end]!.kind !== "backup") end++;
  const run = items.slice(first, end);
  const before = items[first - 1];
  const whole = first >= 0 && (!before || before.kind === "backup") && !items.slice(end).some(mine);
  const silent = run.every((i) => i.kind === "forward" || (mine(i) && isRest(i)));
  const others = items.filter((i) => i.note?.staff === staff && !mine(i));
  if (!whole || !silent || !others.length) return score.xml;
  if (!others.some(({ note: o }) => o!.offset + o!.duration > bar.length - 0.5)) return score.xml;
  const edits: Edits = run.map((i) => ({ from: i.from, to: i.to, text: "" }));
  const after = items[end] ?? null;
  // The time doesn't go forward here any more, so there's less to go back
  const length = run.reduce((t, i) => t + i.duration, 0);
  const back = (after?.duration ?? length) - length;
  if (after) {
    const text =
      Math.abs(back) < 0.5
        ? ""
        : back > 0
          ? withDuration(after.text, back, bar.divisions)
          : `<forward><duration>${units(-back, bar.divisions)}</duration></forward>`;
    edits.push({ from: after.from, to: after.to, text });
  } else if (before) edits.push({ from: before.from, to: before.to, text: "" });
  return apply(score.xml, edits);
}

/** Numbers the one <note> without a number, which gave its own away */
function renumber(xml: string, given: number): string {
  const id = Math.max(given, ...readScore(xml).notes.map((n) => n.id)) + 1;
  return xml.replace(/<note>/, `<note data-b2b-note="${id}">`);
}
