/**
 * Reads the notes of a MusicXML score together with where each one is in the
 * text, so a note can be corrected in place (utils/scoreFix.ts) and everything
 * else in the file stays exactly as it was.
 *
 * Times are in alphaTab's ticks (960 per quarter note), like the sheet's.
 */

export const TICKS = 960;
/** Longer than any bar (99 whole notes): only a damaged file says so */
const LONGEST = 99 * 4 * TICKS;
export type Step = "C" | "D" | "E" | "F" | "G" | "A" | "B";
export const STEPS: Step[] = ["C", "D", "E", "F", "G", "A", "B"];
const SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface Pitch {
  step: Step;
  alter: number;
  octave: number;
}

/** One <note> element: a note, a note of a chord, or a rest */
export interface ScoreNote {
  /** Its number among the file's <note> elements; kept while a correction is made */
  id: number;
  /** Where it is in the text */
  from: number;
  to: number;
  text: string;
  /** Part, bar and staff, from 0 */
  part: number;
  bar: number;
  staff: number;
  voice: string;
  /** Ticks from the start of the bar */
  offset: number;
  duration: number;
  /** null: a rest */
  pitch: Pitch | null;
  chord: boolean;
  grace: boolean;
  tuplet: boolean;
  tieStart: boolean;
  tieStop: boolean;
}

/** What moves the time along inside a bar, in the order written */
export interface ScoreItem {
  kind: "note" | "forward" | "backup";
  from: number;
  to: number;
  text: string;
  duration: number;
  note?: ScoreNote;
}

export interface ScoreBar {
  part: number;
  index: number;
  /** Where what it holds starts and ends in the text */
  from: number;
  to: number;
  /** <divisions> in effect: how many units a quarter note has in <duration> */
  divisions: number;
  /** Sharps (> 0) or flats (< 0) of each staff */
  fifths: number[];
  /** The time signature in effect */
  time: { beats: number; type: number };
  /** An upbeat, or part of a bar split by a repeat: shorter than the others on purpose */
  partial: boolean;
  /** Its <attributes> (key, time, clef...) */
  attributes: { from: number; to: number; text: string; offset: number }[];
  items: ScoreItem[];
  /** Ticks from its start to where its longest voice ends */
  length: number;
}

export interface Score {
  xml: string;
  notes: ScoreNote[];
  byId: Map<number, ScoreNote>;
  /** Each part's bars */
  parts: ScoreBar[][];
}

export const midiOf = (p: Pitch) => (p.octave + 1) * 12 + SEMITONES[p.step] + p.alter;

/** Ticks a bar has by its time signature */
export const nominal = ({ time }: Pick<ScoreBar, "time">) => (time.beats * 4 * TICKS) / time.type;
/** Ticks a bar takes: what its time signature says, or more if more is written in it */
export const barSpan = (bar: ScoreBar) =>
  bar.partial ? bar.length : Math.max(bar.length, nominal(bar));

export const child = (text: string, tag: string): string | null =>
  new RegExp(`<${tag}\\b[^>]*>([^<]*)</${tag}>`).exec(text)?.[1]!.trim() ?? null;
export const has = (text: string, tag: string) => new RegExp(`<${tag}(?=[\\s/>])`).test(text);

export const NOTE_ID = "data-b2b-note";
/** Numbers every <note>, so each can be followed through a correction */
export function tagNotes(xml: string): string {
  let id = 0;
  return xml.replace(/<note(?=[\s>])/g, () => `<note ${NOTE_ID}="${id++}"`);
}
export const untagNotes = (xml: string) => xml.replace(new RegExp(` ${NOTE_ID}="\\d+"`, "g"), "");

export function readScore(xml: string): Score {
  const notes: ScoreNote[] = [];
  const parts: ScoreBar[][] = [];
  let count = 0;
  for (const p of xml.matchAll(/<part(?=[\s>])[^>]*>[\s\S]*?<\/part>/g)) {
    const bars: ScoreBar[] = [];
    let divisions = 1;
    let fifths: number[] = [0];
    let time = { beats: 4, type: 4 };
    for (const m of p[0].matchAll(/<measure\b[^>]*>[\s\S]*?<\/measure>/g)) {
      const at = p.index + m.index;
      const items: ScoreItem[] = [];
      const attributes: ScoreBar["attributes"] = [];
      let now = 0;
      let last = 0;
      let length = 0;
      for (const e of m[0].matchAll(
        /<(note|backup|forward|attributes)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/g
      )) {
        const text = e[0];
        const from = at + e.index;
        const to = from + text.length;
        if (e[1] === "attributes") {
          attributes.push({ from, to, text, offset: now });
          divisions = Number(child(text, "divisions")) || divisions;
          const beats = (child(text, "beats") ?? "").split("+").reduce((n, b) => n + Number(b), 0);
          const type = Number(child(text, "beat-type"));
          if (beats > 0 && Number.isFinite(beats) && type >= 1 && type <= 128)
            time = { beats, type };
          for (const k of text.matchAll(/<key\b([^>]*)>[\s\S]*?<\/key>/g)) {
            const value = Number(child(k[0], "fifths")) || 0;
            const staff = /number="(\d+)"/.exec(k[1]!);
            if (staff) {
              fifths = [...fifths];
              fifths[Number(staff[1]) - 1] = value;
            } else fifths = [value];
          }
          continue;
        }
        const kind = e[1] as ScoreItem["kind"];
        const written = ((Number(child(text, "duration")) || 0) * TICKS) / divisions;
        const duration = Math.min(LONGEST, Math.max(0, written));
        if (kind !== "note") {
          now = Math.max(0, now + (kind === "forward" ? duration : -duration));
          items.push({ kind, from, to, text, duration });
          length = Math.max(length, now);
          continue;
        }
        const chord = has(text, "chord");
        const grace = has(text, "grace");
        const step = child(text, "step") as Step | null;
        const tie = (type: string) => new RegExp(`<tied?\\s[^>]*type="${type}"`).test(text);
        const own = new RegExp(`${NOTE_ID}="(\\d+)"`).exec(text);
        const note: ScoreNote = {
          id: own ? Number(own[1]) : count,
          from,
          to,
          text,
          part: parts.length,
          bar: bars.length,
          staff: (Number(child(text, "staff")) || 1) - 1,
          voice: child(text, "voice") ?? "1",
          offset: chord ? last : now,
          duration: grace ? 0 : duration,
          pitch:
            step && STEPS.includes(step)
              ? {
                  step,
                  alter: Math.round(Number(child(text, "alter")) || 0),
                  octave: Number(child(text, "octave")) || 0,
                }
              : null,
          chord,
          grace,
          tuplet: has(text, "time-modification"),
          tieStart: tie("start"),
          tieStop: tie("stop"),
        };
        count++;
        if (!chord) {
          last = now;
          now += note.duration;
        }
        length = Math.max(length, now);
        notes.push(note);
        items.push({ kind, from, to, text, duration: chord ? 0 : note.duration, note });
      }
      const open = /^<measure\b[^>]*>/.exec(m[0])![0];
      const bar: ScoreBar = {
        part: parts.length,
        index: bars.length,
        from: at + open.length,
        to: at + m[0].length - "</measure>".length,
        divisions,
        fifths,
        time,
        partial: false,
        attributes,
        items,
        length,
      };
      bar.partial =
        length < nominal(bar) - 0.5 &&
        length > 0 &&
        (bars.length === 0 || /\bimplicit="yes"/.test(open));
      bars.push(bar);
    }
    parts.push(bars);
  }
  return { xml, notes, byId: new Map(notes.map((n) => [n.id, n])), parts };
}

/** A note as it's heard: its tied continuations are part of it */
export interface HeardNote {
  /** The first note of the tie */
  id: number;
  ids: number[];
  midi: number;
  part: number;
  bar: number;
  staff: number;
  offset: number;
  duration: number;
}

/** Ticks where each bar starts, played straight through */
export function barStarts(score: Score, order: number[]): number[] {
  let at = 0;
  return order.map((bar) => {
    const start = at;
    at += Math.max(0, ...score.parts.map((p) => p[bar]?.length ?? 0));
    return start;
  });
}

export function heardNotes(score: Score): HeardNote[] {
  const starts = barStarts(
    score,
    Array.from({ length: Math.max(0, ...score.parts.map((p) => p.length)) }, (_, i) => i)
  );
  const heard: HeardNote[] = [];
  const open = new Map<string, { note: HeardNote; end: number }>();
  for (const n of score.notes) {
    if (!n.pitch || n.grace) continue;
    const midi = midiOf(n.pitch);
    const key = `${n.part}:${midi}`;
    const start = starts[n.bar]! + n.offset;
    const tied = n.tieStop ? open.get(key) : undefined;
    let note: HeardNote;
    if (tied && Math.abs(tied.end - start) < 2) {
      note = tied.note;
      note.ids.push(n.id);
      note.duration += n.duration;
      open.delete(key);
    } else {
      const { id, part, bar, staff, offset, duration } = n;
      note = { id, ids: [id], midi, part, bar, staff, offset, duration };
      heard.push(note);
    }
    if (n.tieStart) open.set(key, { note, end: start + n.duration });
  }
  return heard;
}

/**
 * The bars in the order they're played: repeats with their endings, and
 * D.C. / D.S. with Fine and Coda. (A sign without its partner is ignored.)
 */
export function playOrder(xml: string): number[] {
  interface Marks {
    forward: boolean;
    /** Times it's played before going on; 0: no repeat */
    backward: number;
    endings: number[] | null;
    endingStops: boolean;
    jump: "capo" | "segno" | null;
    segno: boolean;
    coda: boolean;
    fine: boolean;
    toCoda: boolean;
  }
  const bars: Marks[] = [];
  for (const p of xml.matchAll(/<part(?=[\s>])[^>]*>[\s\S]*?<\/part>/g)) {
    let i = 0;
    for (const [text] of p[0].matchAll(/<measure\b[^>]*>[\s\S]*?<\/measure>/g)) {
      const b = (bars[i++] ??= {
        forward: false,
        backward: 0,
        endings: null,
        endingStops: false,
        jump: null,
        segno: false,
        coda: false,
        fine: false,
        toCoda: false,
      });
      for (const [r] of text.matchAll(/<repeat\b[^>]*>/g)) {
        if (/direction="forward"/.test(r)) b.forward = true;
        else b.backward = Number(/times="(\d+)"/.exec(r)?.[1]) || 2;
      }
      for (const [e] of text.matchAll(/<ending\b[^>]*>/g)) {
        if (/type="start"/.test(e))
          b.endings = (/number="([^"]*)"/.exec(e)?.[1]!.match(/\d+/g) ?? ["1"]).map(Number);
        else b.endingStops = true;
      }
      const words = [...text.matchAll(/<words\b[^>]*>([^<]*)</g)].map((w) => w[1]).join("\n");
      if (/\bdacapo="yes"/.test(text) || /\bD\.\s?C\.|\bda capo\b/i.test(words)) b.jump = "capo";
      if (/\bdalsegno="/.test(text) || /\bD\.\s?S\.|\bdal segno\b/i.test(words)) b.jump = "segno";
      if (/<segno(?=[\s/>])/.test(text)) b.segno = true;
      if (/\btocoda="/.test(text) || /\bto coda\b/i.test(words)) b.toCoda = true;
      else if (/<coda(?=[\s/>])/.test(text)) b.coda = true;
      if (/\bfine="/.test(text) || /^\s*fine\s*$/im.test(words)) b.fine = true;
    }
  }
  // Which times each bar is played, where there are endings
  const times: (number[] | null)[] = [];
  let within: number[] | null = null;
  for (const b of bars) {
    if (b.endings) within = b.endings;
    times.push(within);
    if (b.endingStops) within = null;
  }

  const order: number[] = [];
  let from = 0;
  let time = 1;
  let jumped = false;
  for (let i = 0; i < bars.length && order.length < 20 * bars.length;) {
    const b = bars[i]!;
    if (b.forward && i !== from) {
      from = i;
      time = 1;
    }
    if (times[i] && !times[i]!.includes(jumped ? Math.max(...times[i]!, 2) : time)) {
      i++;
      continue;
    }
    order.push(i);
    if (jumped) {
      if (b.fine) break;
      const coda = b.toCoda ? bars.findIndex((c, k) => k > i && c.coda) : -1;
      i = coda > 0 ? coda : i + 1;
      continue;
    }
    if (b.backward) {
      const last = Math.max(b.backward, ...(times[i] ?? []).map((t) => t + 1));
      if (time < last) {
        time++;
        i = from;
        continue;
      }
      from = i + 1;
      time = 1;
    }
    if (b.jump) {
      const to = b.jump === "capo" ? 0 : bars.findIndex((c) => c.segno);
      if (to >= 0) {
        jumped = true;
        i = to;
        continue;
      }
    }
    i++;
  }
  return order;
}
