/**
 * Moves the bar lines a beat earlier or later, from a bar on or in the whole
 * score: a recording may be heard with its bars a beat off. Every note stays when
 * it is and as long as it is. One that a bar line now crosses is written as two
 * tied notes, and two that were tied over a line are one again.
 *
 * In the whole score, what's left over at the start is an upbeat. From a later
 * bar on, the bar before it gains or loses the beat, with a time signature of its
 * own.
 *
 * The same for a recording heard at half or twice its speed: every note can be
 * written twice or half as long, at a tempo that makes it sound the same.
 */
import type { InkMark, MusicDocument, TimeSignatureEvent } from "@bach-to-basics/shared";
import { tied, untied, withNotation, withoutEmpty } from "./scoreAdd";
import { howPlayed } from "./scoreReplay";
import {
  Refused,
  VALUES,
  alterInForce,
  part as partOf,
  remove,
  respell,
  rests,
  insertAfter,
  units,
  writtenValue,
} from "./scoreWrite";
import {
  NOTE_ID,
  TICKS,
  barSpan,
  child,
  has,
  heardNotes,
  nominal,
  playOrder,
  readScore,
  type Score,
  type ScoreBar,
  type ScoreNote,
} from "./scoreXml";

type Time = ScoreBar["time"];
const sameTime = (a: Time, b: Time) => a.beats === b.beats && a.type === b.type;
const NEAR = 0.5;

/** A beat, in ticks: a dotted note in 6/8, 9/8 and 12/8 */
export function beatTicks({ beats, type }: Time): number {
  const unit = (4 * TICKS) / type;
  return type >= 8 && beats > 3 && beats % 3 === 0 ? 3 * unit : Math.min(unit, TICKS);
}

/** Repeats, endings and jumps are tied to their bar lines: with them, the lines stay */
export const canMoveBars = (score: Score) =>
  !/<(repeat|ending)\b/.test(score.xml) && playOrder(score.xml).every((bar, i) => bar === i);

const barCount = (score: Score) => Math.max(0, ...score.parts.map((p) => p.length));
/** Where each bar starts, and the last one ends */
function linesOf(score: Score): number[] {
  const lines = [0];
  for (let i = 0; i < barCount(score); i++)
    lines.push(lines[i]! + Math.max(...score.parts.map((p) => (p[i] ? barSpan(p[i]!) : 0))));
  return lines;
}

// ── The new bars ─────────────────────────────────────────────────────────────

interface Cell {
  at: number;
  end: number;
  time: Time;
  /** The bars whose starting line is this one's: their key, clef... are written here */
  sources: number[];
  /** The bar whose closing line is this one's */
  closes: number | null;
  /** Shorter than its time signature on purpose */
  partial: boolean;
}

/** Where the new bars go, over the old ones; those before `first` stay */
interface Layout {
  cells: Cell[];
  lines: number[];
  first: number;
}

function layOut(score: Score, from: number | null, by: 1 | -1): Layout {
  const lines = linesOf(score);
  const count = lines.length - 1;
  const chosen = Math.min(from ?? 0, count - 1);
  const first = Math.max(chosen, 1) - 1;
  const whole = first === 0;
  const barAt = (i: number) => score.parts.find((p) => p[i])![i];
  const shift = by * beatTicks(barAt(chosen)!.time);
  const start = lines[first]!;
  const closing = lines[count]!;

  type Line = Pick<Cell, "at" | "time" | "sources">;
  const cells: Line[] = [{ at: start, time: barAt(first)!.time, sources: [first] }];
  for (let i = first + 1; i < count; i++) {
    const at = lines[i]! + shift;
    const { time } = barAt(i)!;
    if (at > start + NEAR) cells.push({ at, time, sources: [i] });
    else {
      cells[0]!.sources.push(i);
      cells[0]!.time = time;
    }
  }
  let end = closing + shift;
  const last = barAt(count - 1)!.time;
  if (end < closing - NEAR) {
    if (end > start + NEAR) cells.push({ at: end, time: last, sources: [] });
    end = (end > start + NEAR ? end : start) + nominal({ time: last });
  }

  // The first bar has more than its time now: what's over is an upbeat
  const gap = (cells[1]?.at ?? end) - start;
  const time = whole ? cells[0]!.time : barAt(chosen)!.time;
  const bar = nominal({ time });
  if (gap > (whole ? bar : 2 * bar - 1) + NEAR)
    cells.splice(1, 0, { at: start + gap - bar, time, sources: [] });

  // Bars at the end with nothing left in them go
  const sounds = lastSound(score, lines);
  const silent = lines.slice(first + 1, count).filter((at) => at > sounds - NEAR).length;
  let spare = cells.slice(1).filter((c) => c.at > sounds - NEAR).length - silent;
  while (spare-- > 0) end = cells.pop()!.at;

  const laid = cells.map((c, i): Cell => {
    const next = cells[i + 1];
    const length = (next?.at ?? end) - c.at;
    const source = c.sources.length === 1 ? barAt(c.sources[0]!) : null;
    const asItWas =
      source && Math.abs(lines[source.index + 1]! - lines[source.index]! - length) < 1;
    const short = length < nominal(c) - NEAR;
    const partial = short && ((whole && i === 0) || (!!asItWas && source.partial));
    const fits = partial || asItWas || Math.abs(length - nominal(c)) < NEAR;
    return {
      ...c,
      end: c.at + length,
      time: fits ? c.time : timeOf(length, c.time.type),
      partial,
      closes: next ? (next.sources.length ? next.sources[0]! - 1 : null) : count - 1,
    };
  });
  return { cells: laid, lines, first };
}

function timeOf(length: number, type: number): Time {
  for (let t = type; t <= 32; t *= 2) {
    const beats = (length * t) / (4 * TICKS);
    if (Math.abs(beats - Math.round(beats)) < 0.001) return { beats: Math.round(beats), type: t };
  }
  throw new Refused("The bar lines can't move from there.");
}

const lastSound = (score: Score, lines: number[]) =>
  score.notes.reduce(
    (t, n) => (n.pitch ? Math.max(t, lines[n.bar]! + n.offset + n.duration) : t),
    0
  );

// ── What a part has, along the whole of it ───────────────────────────────────

/** A note of a chord */
interface Tone {
  id: number | null;
  text: string;
  /** The key, or "" for a rest */
  pitch: string;
  start: boolean;
  stop: boolean;
}
type Event =
  | { kind: "notes"; at: number; duration: number; tones: Tone[]; ratio: number; grace: boolean }
  /** Rests; `text`: as they were written, where they can stay so */
  | { kind: "silence"; at: number; duration: number; like: ScoreNote; text: string | null }
  /** A dynamic, a tempo, a chord symbol... */
  | { kind: "sign"; at: number; duration: 0; text: string };
interface Stream {
  events: Event[];
  end: number;
}

const TOP = /<([\w-]+)(?:\s[^>]*?)?(?:\/>|>[\s\S]*?<\/\1>)/g;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** How much longer it's written than it sounds: 1.5 in a triplet */
const ratioOf = (text: string) =>
  has(text, "time-modification")
    ? (Number(child(text, "actual-notes")) || 1) / (Number(child(text, "normal-notes")) || 1)
    : 1;
const isHidden = (n: ScoreNote) => /^<note[^>]*print-object="no"/.test(n.text);

function readPart(score: Score, bars: ScoreBar[], lines: number[], divisions: number) {
  const streams = new Map<string, Stream>();
  const opens = new Map<number, { before: string; attributes: string; time: string }>();
  const closes = new Map<number, string>();
  const streamFor = (voice: string, at: number): Stream => {
    // Two staves may both call theirs voice 1
    for (let lane = 0; ; lane++) {
      const key = `${voice}#${lane}`;
      const stream = streams.get(key) ?? { events: [], end: 0 };
      if (at < stream.end - NEAR) continue;
      streams.set(key, stream);
      return stream;
    }
  };

  for (const bar of bars) {
    const start = lines[bar.index]!;
    const scale = (text: string) =>
      bar.divisions === divisions
        ? text
        : text.replace(
            /<(duration|offset)([^>]*)>\s*(-?[\d.]+)\s*<\/\1>/g,
            (_, tag: string, rest: string, n: string) =>
              `<${tag}${rest}>${(Number(n) * divisions) / bar.divisions}</${tag}>`
          );
    const open = { before: "", attributes: "", time: "" };
    opens.set(bar.index, open);
    let now = 0;
    let stream: Stream | null = null;
    let chord: Event | null = null;
    let waiting: Event[] = [];
    const settle = () => {
      if (!waiting.length) return;
      const to = stream ?? [...streams.values()][0] ?? streamFor("1", start);
      to.events.push(...waiting);
      // (behind what the voice already has: signs are few, and sorting is stable)
      to.events.sort((a, b) => a.at - b.at);
      waiting = [];
    };
    const others = (from: number, to: number) => {
      for (const [text, tag] of score.xml.slice(from, to).matchAll(TOP)) {
        if (tag === "print") open.before += text;
        else if (tag === "barline") {
          if (/location="left"/.test(text)) open.before += text;
          else if (!/location="middle"/.test(text)) closes.set(bar.index, text);
        } else waiting.push({ kind: "sign", at: start + now, duration: 0, text: scale(text) });
      }
    };

    let read = bar.from;
    const all = [...bar.items, ...bar.attributes].sort((a, b) => a.from - b.from);
    for (const item of all) {
      others(read, item.from);
      read = item.to;
      if ("offset" in item) {
        open.time = partOf(item.text, "time") || open.time;
        const text = remove(remove(item.text, "time"), "divisions");
        if (/^<attributes[^>]*>\s*<\/attributes>$/.test(text)) continue;
        if (item.offset < NEAR) open.attributes += text;
        else waiting.push({ kind: "sign", at: start + now, duration: 0, text });
        continue;
      }
      const n = item.note;
      if (!n) {
        if (item.kind === "backup") {
          settle();
          stream = null;
        }
        now = Math.max(0, now + (item.kind === "forward" ? item.duration : -item.duration));
        continue;
      }
      const tone: Tone = {
        id: n.id,
        text: scale(n.text),
        pitch: n.pitch ? `${n.pitch.step}${n.pitch.alter}/${n.pitch.octave}` : "",
        start: n.tieStart,
        stop: n.tieStop,
      };
      if (n.chord && chord?.kind === "notes") {
        chord.tones.push(tone);
        continue;
      }
      const at = start + now;
      stream = streamFor(n.voice, at);
      stream.events.push(...waiting);
      waiting = [];
      const { duration } = item;
      const ratio = ratioOf(n.text);
      const plain = !n.pitch && ratio === 1 && !n.grace && has(n.text, "rest");
      chord =
        plain && !has(n.text, "notations")
          ? {
              kind: "silence",
              at,
              duration,
              like: n,
              text: /measure="yes"/.test(n.text) ? null : tone.text,
            }
          : { kind: "notes", at, duration, tones: [tone], ratio, grace: duration < NEAR };
      stream.events.push(chord);
      stream.end = Math.max(stream.end, at + duration);
      now += duration;
    }
    others(read, bar.to);
    settle();
  }
  return { streams: [...streams.values()], opens, closes };
}

// ── Joining over the old lines, and splitting at the new ones ────────────────

/** Fully tied to the next: the same notes held on */
const heldInto = (a: Event, b: Event | undefined) =>
  a.kind === "notes" &&
  b?.kind === "notes" &&
  !a.grace &&
  !b.grace &&
  Math.abs(a.at + a.duration - b.at) < NEAR &&
  Math.abs(a.ratio - b.ratio) < 0.001 &&
  a.tones.length === b.tones.length &&
  a.tones.every((t) => t.pitch && t.start && b.tones.some((u) => u.stop && u.pitch === t.pitch));

/** What belongs at the end of a tied note, and not at its start */
const isEnd = (el: string) => /^<(slur|tuplet)\b[^>]*type="stop"/.test(el) || /^<fermata/.test(el);
const marksOf = (text: string) =>
  [...text.matchAll(/<(slur|tuplet|fermata)(?=[\s/>])(?:[^>]*?\/>|[^>]*>[\s\S]*?<\/\1>)/g)].map(
    ([el]) => el
  );
const withMarks = (text: string, marks: string[]) =>
  marks.reduce((t, el) => withNotation(t, el), text);
const withoutMarks = (text: string, marks: string[]) =>
  withoutEmpty(marks.reduce((t, el) => t.replace(el, ""), text));

function join(run: Extract<Event, { kind: "notes" }>[]): Event {
  const [head] = run;
  const tail = run[run.length - 1]!;
  return {
    ...head!,
    duration: tail.at + tail.duration - head!.at,
    tones: head!.tones.map((t) => {
      const later = run.slice(1).map((e) => e.tones.find((u) => u.pitch === t.pitch)!);
      return {
        ...t,
        text: withMarks(
          t.text,
          later.flatMap((u) => marksOf(u.text))
        ),
        start: later[later.length - 1]!.start,
      };
    }),
  };
}

function joined(events: Event[], isOld: (at: number) => boolean): Event[] {
  const out: Event[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.kind === "silence") {
      let end = e.at + e.duration;
      for (let next = events[i + 1]; next?.kind === "silence"; next = events[i + 1]) {
        if (Math.abs(next.at - end) > NEAR || !isOld(next.at)) break;
        if (isHidden(next.like) !== isHidden(e.like)) break;
        end = next.at + next.duration;
        i++;
      }
      const same = Math.abs(end - e.at - e.duration) < NEAR;
      out.push({ ...e, duration: end - e.at, text: same ? e.text : null });
      continue;
    }
    let to = i;
    while (heldInto(events[to]!, events[to + 1])) to++;
    const run = events.slice(i, to + 1) as Extract<Event, { kind: "notes" }>[];
    const over = run.slice(1).some((r) => isOld(r.at));
    const length = run.reduce((sum, r) => sum + r.duration, 0);
    // (a tuplet's notes only where they make one of its values)
    if (over && (run[0]!.ratio === 1 || writtenValue(length * run[0]!.ratio))) {
      out.push(join(run));
      i = to;
    } else out.push(e);
  }
  return out;
}

/** The notes that make up a length: the shortest first where it starts off the beat */
function valuesOf(length: number, at: number, bar: number): number[] {
  const values: number[] = [];
  let left = length;
  for (const v of VALUES)
    for (const ticks of [v.ticks * 1.5, v.ticks])
      if (left >= ticks - NEAR && (left - ticks < NEAR || left - ticks > TICKS / 32 - NEAR)) {
        values.push(ticks);
        left -= ticks;
      }
  if (left > NEAR || !values.length)
    throw new Refused(`A bar line can't go through a note of bar ${bar + 1}.`);
  return at % TICKS > NEAR && at % TICKS < TICKS - NEAR ? values.reverse() : values;
}

/** Rests that show the beat: none goes over one it should start on */
function silence(at: number, length: number, compound: boolean, like: ScoreNote, div: number) {
  let out = "";
  let now = at;
  const end = at + length;
  const on = (v: number) => now % v < NEAR || now % v > v - NEAR;
  while (end - now > NEAR) {
    const dotted = compound && on(1.5 * TICKS) && end - now > 1.5 * TICKS - NEAR;
    const value = dotted
      ? { ticks: 1.5 * TICKS, name: "quarter" }
      : VALUES.find((v) => v.ticks <= end - now + NEAR && on(v.ticks));
    if (!value) return out + rests(end - now, like, div);
    out +=
      `<note${isHidden(like) ? ' print-object="no"' : ""}><rest/>` +
      `<duration>${units(value.ticks, div)}</duration>${partOf(like.text, "voice")}` +
      `<type>${value.name}</type>${dotted ? "<dot/>" : ""}${partOf(like.text, "staff")}</note>`;
    now += value.ticks;
  }
  return out;
}

const restBar = (length: number, voice: string, staff: string, hidden: boolean, div: number) =>
  `<note${hidden ? ' print-object="no"' : ""}><rest measure="yes"/>` +
  `<duration>${units(length, div)}</duration>${voice}${staff}</note>`;

/** One of the notes a held note is written as */
function pieceOf(
  tone: Tone,
  { first, last }: { first: boolean; last: boolean },
  { ticks, value, id, div }: { ticks: number; value: number; id: number; div: number }
): string {
  let text = tone.text;
  const marks = marksOf(text);
  if (first && !last) text = withoutMarks(text, marks.filter(isEnd));
  if (!first) {
    text = ["notations", "accidental", "lyric"].reduce(remove, text);
    text = text.replace(new RegExp(`${NOTE_ID}="\\d+"`), `${NOTE_ID}="${id}"`);
    if (last) text = withMarks(text, marks.filter(isEnd));
  }
  if (tone.pitch) {
    text = untied(untied(text, "start"), "stop");
    if (!first || tone.stop) text = tied(text, "stop");
    if (!last || tone.start) text = tied(text, "start");
  }
  const written = writtenValue(value)!;
  text = remove(remove(text, "type"), "dot").replace(
    /<duration>[^<]*<\/duration>/,
    `<duration>${units(ticks, div)}</duration>`
  );
  return insertAfter(
    text,
    ["duration", "tie", "instrument", "footnote", "level", "voice"],
    `<type>${written.name}</type>${written.dot ? "<dot/>" : ""}`
  );
}

/** Something written in one of the new bars */
interface Piece {
  at: number;
  duration: number;
  text: string;
}

// ── Writing them ─────────────────────────────────────────────────────────────

export const moveBars = (score: Score, from: number | null, by: 1 | -1): string =>
  rebar(score, layOut(score, from, by));

function rebar(score: Score, { cells, lines, first }: Layout): string {
  const closing = lines[lines.length - 1]!;
  const end = cells[cells.length - 1]!.end;
  const old = lines.slice(first + 1);
  const near = (list: number[]) => (at: number) => list.some((l) => Math.abs(l - at) < NEAR);
  const isOld = near(old);
  const cellAt = (at: number) => {
    let i = cells.length - 1;
    while (i > 0 && cells[i]!.at > at + NEAR) i--;
    return i;
  };
  let id = Math.max(-1, ...score.notes.map((n) => n.id)) + 1;

  const written = score.parts.map((all, p) => {
    const bars = all.slice(first);
    if (!bars.length) return null;
    const div = bars.reduce((l, b) => (l * b.divisions) / gcd(l, b.divisions), 1);
    const { streams, opens, closes } = readPart(score, bars, lines, div);

    /** For each new bar, what each voice has in it */
    const placed = streams.map((stream) => {
      const pieces: Piece[][] = cells.map(() => []);
      const last = stream.events.filter((e) => e.kind !== "sign").pop();
      const events = [...stream.events];
      if (last && end > closing + NEAR && Math.abs(stream.end - closing) < NEAR) {
        const like =
          last.kind === "silence"
            ? last.like
            : last.kind === "notes" && score.byId.get(last.tones[0]!.id!);
        if (like)
          events.push({ kind: "silence", at: closing, duration: end - closing, like, text: null });
      }
      for (const e of joined(events, isOld)) {
        const i = cellAt(e.at);
        if (e.kind === "sign" || (e.kind === "notes" && e.grace)) {
          const text = e.kind === "sign" ? e.text : e.tones.map((t) => t.text).join("");
          pieces[i]!.push({ at: Math.min(e.at, cells[i]!.end), duration: 0, text });
          continue;
        }
        // Where it's cut, by the new lines
        const stop = Math.min(e.at + e.duration, end);
        const cuts: { cell: number; at: number; duration: number }[] = [];
        for (let c = i, at = e.at; at < stop - NEAR && c < cells.length; c++) {
          const to = c === cells.length - 1 ? stop : Math.min(stop, cells[c]!.end);
          cuts.push({ cell: c, at, duration: to - at });
          at = to;
        }
        if (e.kind === "silence") {
          for (const { cell, at, duration } of cuts) {
            const { at: start, end: stop, time, partial } = cells[cell]!;
            const voice = partOf(e.like.text, "voice");
            const staff = partOf(e.like.text, "staff");
            // An upbeat is the end of a bar
            const into = at - start + (partial ? nominal({ time }) - (stop - start) : 0);
            const compound = beatTicks(time) > TICKS;
            const text =
              e.text !== null && cuts.length === 1 && e.at + e.duration < end + NEAR
                ? e.text
                : duration > stop - start - NEAR
                  ? restBar(duration, voice, staff, isHidden(e.like), div)
                  : silence(into, duration, compound, e.like, div);
            pieces[cell]!.push({ at, duration, text });
          }
          continue;
        }
        const same = cuts.length === 1 && writtenValue(e.duration * e.ratio);
        const changed = cuts.length > 1 || !stream.events.includes(e);
        if (!changed) {
          pieces[i]!.push({ ...cuts[0]!, text: e.tones.map((t) => t.text).join("") });
          continue;
        }
        const parts = cuts.flatMap(({ cell, at, duration }) => {
          let now = at;
          const values = same
            ? [e.duration * e.ratio]
            : valuesOf(duration * e.ratio, at - cells[cell]!.at, cell);
          return values.map((value) => {
            const part = { cell, at: now, duration: value / e.ratio, value };
            now += part.duration;
            return part;
          });
        });
        parts.forEach(({ cell, at, duration, value }, k) => {
          const text = e.tones
            .map((t) =>
              pieceOf(
                t,
                { first: k === 0, last: k === parts.length - 1 },
                { ticks: duration, value, id: k ? id++ : 0, div }
              )
            )
            .join("");
          pieces[cell]!.push({ at, duration, text });
        });
      }
      return pieces;
    });

    const opening = (i: number) => {
      const at = score.xml.lastIndexOf("<measure", all[i]!.from);
      return {
        at,
        number: Number(/\bnumber="(\d+)"/.exec(score.xml.slice(at, all[i]!.from))?.[1]),
      };
    };
    const { at: start, number: was } = opening(first);
    let number = first === 0 ? (cells[0]!.partial ? 0 : 1) : was || first + 1;
    let previous = first > 0 ? all[first - 1]!.time : null;
    const sign = (time: Time) => {
      const own = all.find(
        (b) => sameTime(b.time, time) && b.attributes.some((a) => has(a.text, "time"))
      );
      return (
        own?.attributes
          .map((a) => partOf(a.text, "time"))
          .filter(Boolean)
          .pop() ?? `<time><beats>${time.beats}</beats><beat-type>${time.type}</beat-type></time>`
      );
    };
    const measures = cells.map((cell, i) => {
      const heads = cell.sources.flatMap((s) => opens.get(s) ?? []);
      let xml = heads.map((h) => h.before).join("");
      let own = "";
      if (i === 0) own += `<divisions>${div}</divisions>`;
      const time = !previous || !sameTime(previous, cell.time) ? sign(cell.time) : "";
      previous = cell.time;
      const signs = heads.map((h) => h.attributes).join("");
      // In the schema's order: divisions, key, time, staves, clef
      if (/^<attributes[^>]*>/.test(signs)) {
        let one = signs.replace(/^<attributes[^>]*>/, (o) => o + own);
        if (time) {
          const put = insertAfter(
            one.slice(0, one.indexOf("</attributes>")),
            ["divisions", "key"],
            time
          );
          const head = one.slice(0, one.indexOf("</attributes>"));
          one =
            (put === head ? head.replace(/^<attributes[^>]*>/, (o) => o + time) : put) +
            one.slice(head.length);
        }
        xml += one;
      } else if (own || time) xml += `<attributes>${own}${time}</attributes>${signs}`;

      let now = cell.at;
      let reached = cell.at;
      const go = (to: number) => {
        const by = to - now;
        if (Math.abs(by) > NEAR) {
          const tag = by > 0 ? "forward" : "backup";
          xml += `<${tag}><duration>${units(Math.abs(by), div)}</duration></${tag}>`;
        }
        now = to;
      };
      for (const pieces of placed) {
        const mine = pieces[i]!;
        if (!mine.length) continue;
        go(cell.at);
        for (const piece of mine) {
          go(piece.at);
          xml += piece.text;
          now += piece.duration;
          reached = Math.max(reached, now);
        }
      }
      if (reached < cell.at + NEAR) {
        const like = bars.flatMap((b) => b.items).find((x) => x.note)?.note;
        const voice = (like && partOf(like.text, "voice")) || "<voice>1</voice>";
        go(cell.at);
        xml += restBar(
          cell.end - cell.at,
          voice,
          like ? partOf(like.text, "staff") : "",
          false,
          div
        );
      } else if (reached < cell.end - NEAR) go(cell.end);
      if (cell.closes !== null) xml += closes.get(cell.closes) ?? "";
      const open = `<measure number="${number}"${cell.partial ? ' implicit="yes"' : ""}>`;
      number++;
      return `${open}${xml}</measure>`;
    });
    const last = all[all.length - 1]!;
    return {
      from: start,
      to: last.to + "</measure>".length,
      text: measures.join("\n").replace(/\s*<beam\b[^>]*>[^<]*<\/beam>/g, ""),
      part: p,
    };
  });

  let xml = score.xml;
  for (const w of written.reverse()) if (w) xml = xml.slice(0, w.from) + w.text + xml.slice(w.to);
  // An accidental that was needed may not be any more, or be needed again
  const signed = score.notes.filter(
    (n) =>
      n.pitch &&
      n.bar >= first &&
      child(n.text, "accidental") !== null &&
      n.pitch.alter !== alterInForce(score, n, n.pitch.step, n.pitch.octave)
  );
  return respell(
    xml,
    new Set(signed.map((n) => n.id)),
    null,
    written.flatMap((w) => (w ? cells.map((_, i) => ({ part: w.part, bar: first + i })) : []))
  );
}

// ── Notes written twice or half as long ──────────────────────────────────────

const TYPES = [
  ...["256th", "128th", "64th", "32nd", "16th", "eighth", "quarter", "half", "whole"],
  ...["breve", "long"],
];

/** Whether every note can be written `by` times as long: still short, or long, enough to read */
export function canScale(score: Score, by: 2 | 0.5): boolean {
  const shortest = score.notes.reduce(
    (min, n) => (n.pitch && n.duration ? Math.min(min, n.duration * ratioOf(n.text)) : min),
    Infinity
  );
  if (shortest === Infinity || !canMoveBars(score)) return false;
  return by === 2 ? shortest <= TICKS + NEAR : shortest >= TICKS / 8 - NEAR;
}

/** The notes and the tempo of the text, still in the bars they were in */
function scaled(xml: string, by: 2 | 0.5): string {
  const times = (n: string) => String(Math.round(Number(n) * by * 100) / 100);
  const units =
    by === 2
      ? xml.replace(
          /(<(?:duration|offset)(?:\s[^>]*)?>\s*)(-?[\d.]+)/g,
          (_, tag: string, n: string) => tag + Number(n) * 2
        )
      : xml.replace(
          /(<divisions>\s*)([\d.]+)/g,
          (_, tag: string, n: string) => tag + Number(n) * 2
        );
  return units
    .replace(/<note(?=[\s>])[\s\S]*?<\/note>/g, (note) =>
      has(note, "grace")
        ? note
        : note.replace(
            /(<(type|normal-type)(?:\s[^>]*)?>\s*)([\w-]+)/g,
            (whole, tag: string, _: string, name: string) => {
              const to = TYPES[TYPES.indexOf(name) + (by === 2 ? 1 : -1)];
              return TYPES.includes(name) && to ? tag + to : whole;
            }
          )
    )
    .replace(/(<sound\b[^>]*\btempo=")([\d.]+)/g, (_, tag: string, n: string) => tag + times(n))
    .replace(
      /(<per-minute(?:\s[^>]*)?>[^<\d]*)([\d.]+)/g,
      (_, tag: string, n: string) => tag + times(n)
    );
}

/** The bars start again from each time signature, after the upbeat if there's one */
export function scaleValues(before: Score, by: 2 | 0.5): string {
  const score = readScore(scaled(before.xml, by));
  const lines = linesOf(before).map((l) => l * by);
  const count = lines.length - 1;
  const bars = lines.slice(0, count).map((_, i) => before.parts.find((p) => p[i])![i]);
  const starts: { at: number; time: Time }[] = [];
  const { time: first, partial } = bars[0]!;
  let from = 0;
  if (partial) {
    from = lines[1]!;
    const upbeat = from % nominal({ time: first });
    if (upbeat > NEAR) starts.push({ at: 0, time: first });
    for (let at = upbeat; at < from - NEAR; at += nominal({ time: first }))
      starts.push({ at, time: first });
  }
  for (let i = partial ? 1 : 0; i < count; i++) {
    const { time } = bars[i]!;
    if (i + 1 < count && sameTime(bars[i + 1]!.time, time)) continue;
    for (let at = from; at < lines[i + 1]! - NEAR; at += nominal({ time }))
      starts.push({ at, time });
    from = lines[i + 1]!;
  }
  let end = Math.max(
    lines[count]!,
    starts[starts.length - 1]!.at + nominal(starts[starts.length - 1]!)
  );

  // Bars at the end with nothing left in them go, unless they were like that
  const sounds = lastSound(score, lines);
  if (lines[count - 1]! < sounds - NEAR)
    while (starts.length > 1 && starts[starts.length - 1]!.at > sounds - NEAR)
      end = starts.pop()!.at;

  const cells = starts.map(({ at, time }, i): Cell => {
    const to = starts[i + 1]?.at ?? end;
    const short = to - at < nominal({ time }) - NEAR;
    const closes = lines.findIndex((l) => Math.abs(l - to) < NEAR) - 1;
    return {
      at,
      end: to,
      time: short && i ? timeOf(to - at, time.type) : time,
      sources: bars.flatMap((_, b) => (lines[b]! > at - NEAR && lines[b]! < to - NEAR ? [b] : [])),
      closes: i + 1 === starts.length ? count - 1 : closes >= 0 ? closes : null,
      partial: short && i === 0,
    };
  });
  return rebar(score, { cells, lines, first: 0 });
}

/** The playback counted `by` times as fast: every moment stays when it is */
export function scalePlayback(
  doc: MusicDocument,
  by: 2 | 0.5
): Pick<MusicDocument, "notes" | "tempoMap"> {
  const tempoMap = doc.tempoMap.length ? doc.tempoMap : [{ tick: 0, bpm: 120 }];
  return {
    notes: doc.notes.map((n) => ({
      ...n,
      startTick: Math.round(n.startTick * by),
      durationTick: Math.max(1, Math.round(n.durationTick * by)),
    })),
    tempoMap: tempoMap.map((t) => ({ ...t, tick: t.tick * by, bpm: t.bpm * by })),
  };
}

/**
 * The bars of the playback, which sounds the same: only where they're counted from
 * changes. `scale`: how much longer the notes of `after` are written.
 */
export function recount(
  before: Score,
  after: Score,
  doc: Pick<MusicDocument, "notes" | "ppq">,
  scale = 1
): TimeSignatureEvent[] {
  const was = linesOf(before);
  const now = linesOf(after).map((l) => l / scale);
  const starts = doc.notes.length ? howPlayed(before, heardNotes(before), doc).starts : null;
  const toTicks = (t: number) => Math.round((t * doc.ppq) / TICKS);
  const tickAt = (at: number) => {
    if (!starts) return toTicks(at);
    let i = starts.length - 1;
    while (i > 0 && was[i]! > at + NEAR) i--;
    return Math.round(starts[i]! + toTicks(at - was[i]!));
  };
  const signatures: TimeSignatureEvent[] = [];
  let short = false;
  after.parts[0]!.forEach((bar, i) => {
    const last = signatures[signatures.length - 1];
    const { beats, type } = bar.time;
    // Said again after an upbeat, so the bars are counted from there
    if (short || last?.numerator !== beats || last.denominator !== type)
      signatures.push({
        tick: i ? tickAt(now[i]!) * scale : 0,
        numerator: beats,
        denominator: type,
      });
    short = Math.abs((now[i + 1]! - now[i]!) * scale - nominal(bar)) > 1;
  });
  return signatures;
}

// ── Drawings ─────────────────────────────────────────────────────────────────

/** Where a drawing is across its bar, to tell which bar it's in now */
function acrossBar(mark: InkMark): number {
  if (mark.tool === "shape") return mark.x1;
  return "points" in mark ? (mark.points[0] ?? 0) : mark.x;
}

function moveMark(mark: InkMark, bar: number, x: (x: number) => number): InkMark {
  if (mark.tool === "shape") return { ...mark, bar, x1: x(mark.x1), x2: x(mark.x2) };
  if ("points" in mark)
    return { ...mark, bar, points: mark.points.map((v, i) => (i % 3 ? v : x(v))) };
  return { ...mark, bar, x: x(mark.x) };
}

/**
 * The drawings of a song by the music they were on, after its bars changed around
 * the notes. When it's the notes that moved, they stay in the bars they were in.
 */
export function marksWithMusic(
  was: MusicDocument,
  now: Pick<MusicDocument, "musicXml" | "notes">
): InkMark[] | undefined {
  const marks = was.annotations;
  if (!marks?.length || !was.musicXml || !now.musicXml || was.musicXml === now.musicXml)
    return marks;
  const old = new Map(was.notes.map((n) => [n.id, n]));
  let scale = 0;
  for (const n of now.notes) {
    const o = old.get(n.id);
    if (!o) continue;
    if (Math.abs(o.startSeconds - n.startSeconds) > 0.001) return marks;
    if (o.startTick > 0 && !scale) scale = n.startTick / o.startTick;
  }
  // Written half or twice as long, once or more; the ticks are rounded
  scale = scale ? 2 ** Math.round(Math.log2(scale)) : 1;
  const from = linesOf(readScore(was.musicXml)).map((l) => l * scale);
  const to = linesOf(readScore(now.musicXml));
  if (from.length === to.length && from.every((l, i) => Math.abs(l - to[i]!) < NEAR)) return marks;
  return marks.map((mark) => {
    const start = from[mark.bar]!;
    const length = from[mark.bar + 1]! - start;
    if (!(length > 0)) return mark;
    const at = start + Math.min(Math.max(acrossBar(mark), 0), 1) * length;
    let bar = to.length - 2;
    while (bar > 0 && to[bar]! > at + NEAR) bar--;
    const size = to[bar + 1]! - to[bar]!;
    return size > 0 ? moveMark(mark, bar, (x) => (start + x * length - to[bar]!) / size) : mark;
  });
}
