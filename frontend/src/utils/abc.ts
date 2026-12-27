/**
 * ABC notation made into MusicXML, here in the browser. A file with several
 * tunes gives the first.
 *
 * It follows the ABC 2.1 standard: keys and modes, note lengths, broken rhythm,
 * tuplets, ties, slurs, grace notes, chords, chord names, ornaments and other
 * signs, repeats with their endings, voices, and changes of key, metre, length
 * or tempo along the way. Words, page layout and macros are left out.
 *
 * Two voices are a piano's two staves; more than that, a part each, unless
 * %%score puts them on two.
 */
import { STEPS, type Step } from "./scoreXml";

/** What a quarter note lasts: enough for 128ths in triplets, fives and sevens */
const DIVISIONS = 3360;
const WHOLE = 4 * DIVISIONS;
/** Bars of rest written as one sign: more than this is a slip */
const MOST_RESTS = 200;

interface Fraction {
  n: number;
  d: number;
}

interface AbcPitch {
  step: Step;
  octave: number;
  alter: number;
  tie: boolean;
}

interface Tuplet {
  actual: number;
  normal: number;
}

interface AbcNote {
  kind: "note";
  /** None: a rest */
  pitches: AbcPitch[];
  hidden: boolean;
  grace: false | "plain" | "slashed";
  /** As written, before its tuplet; in DIVISIONS */
  length: number;
  tuplet: (Tuplet & { start: boolean; stop: boolean }) | null;
  decorations: string[];
  slurStarts: number;
  slurStops: number;
}

type AbcItem =
  | AbcNote
  | { kind: "harmony"; text: string }
  | { kind: "words"; text: string; above: boolean }
  | { kind: "tempo"; tempo: Tempo }
  | { kind: "jump"; sign: string }
  | { kind: "attributes"; key?: Key; metre?: Metre; clef?: Clef }
  /** `&`: what follows is another voice in the same bar */
  | { kind: "overlay" };

interface AbcBar {
  items: AbcItem[];
  repeatStart: boolean;
  /** Times it's played before going on; 0: no repeat */
  repeatEnd: number;
  /** "1", "2", "1,3" */
  ending: string | null;
  endingStops: boolean;
  /** Its last line */
  style: "regular" | "light-light" | "light-heavy" | "heavy-light";
}

interface Key {
  fifths: number;
  mode: string;
  /** Signs of its own, instead of the usual ones: "K:D exp _b ^f" */
  signs: Partial<Record<Step, number>>;
}

interface Metre {
  beats: string;
  type: number;
  /** In DIVISIONS; 0: free */
  length: number;
  symbol?: "common" | "cut";
}

interface Clef {
  sign: "G" | "F" | "C" | "percussion";
  line: number;
  octave: number;
}

interface Tempo {
  text: string;
  beat: Fraction | null;
  perMinute: number | null;
}

interface Voice {
  id: string;
  name: string;
  clef: Clef | null;
  /** Octaves its notes are moved by */
  octave: number;
  bars: AbcBar[];
}

// ── The header ────────────────────────────────────────────────────────────────

const MODES: Record<string, { fifths: number; name: string }> = {
  "": { fifths: 0, name: "major" },
  maj: { fifths: 0, name: "major" },
  ion: { fifths: 0, name: "ionian" },
  m: { fifths: -3, name: "minor" },
  min: { fifths: -3, name: "minor" },
  aeo: { fifths: -3, name: "aeolian" },
  mix: { fifths: -1, name: "mixolydian" },
  dor: { fifths: -2, name: "dorian" },
  phr: { fifths: -4, name: "phrygian" },
  lyd: { fifths: 1, name: "lydian" },
  loc: { fifths: -5, name: "locrian" },
};
const FIFTHS = "FCGDAEB";
const ACCIDENTALS: Record<string, number> = { "^": 1, "^^": 2, _: -1, __: -2, "=": 0 };

/** Sharp (1) or flat (-1) of a letter in a key */
function keyAlter(step: Step, key: Key): number {
  const own = key.signs[step];
  if (own !== undefined) return own;
  const at = FIFTHS.indexOf(step);
  if (key.fifths > 0) return at < key.fifths ? 1 : 0;
  return 6 - at < -key.fifths ? -1 : 0;
}

const CLEFS: [RegExp, Clef][] = [
  [/^(treble|g2?)$/i, { sign: "G", line: 2, octave: 0 }],
  [/^(bass|f4?)$/i, { sign: "F", line: 4, octave: 0 }],
  [/^(alto|c3?)$/i, { sign: "C", line: 3, octave: 0 }],
  [/^(tenor|c4)$/i, { sign: "C", line: 4, octave: 0 }],
  [/^(perc|none)$/i, { sign: "G", line: 2, octave: 0 }],
];

/** The clef and octave a K: or V: line sets: "clef=bass", "treble-8", "octave=-1" */
function readClef(text: string): { clef: Clef | null; octave: number | null } {
  let clef: Clef | null = null;
  const octave = /\boctave=([+-]?\d)/.exec(text)?.[1];
  for (const word of text.replace(/"[^"]*"/g, "").split(/\s+/)) {
    const m = /^(?:clef=)?([a-z]+\d?)([+-]8)?$/i.exec(word);
    // A lone letter is a key, not a clef
    if (!m || (m[1].length < 2 && !word.startsWith("clef="))) continue;
    const found = CLEFS.find(([name]) => name.test(m[1]))?.[1];
    if (found) clef = { ...found, octave: m[2] ? Number(m[2]) / 8 : 0 };
  }
  return { clef, octave: octave === undefined ? null : Number(octave) };
}

function readKey(text: string): Key | null {
  const plain = text.trim();
  if (/^(HP|Hp)\b/.test(plain)) return { fifths: 2, mode: "mixolydian", signs: {} };
  if (!plain || /^none\b/i.test(plain)) return { fifths: 0, mode: "major", signs: {} };
  const m = /^([A-G])([#b]?)\s*([a-z]*)/i.exec(plain);
  if (!m || !/[A-G]/.test(m[1])) return null;
  // "K:C clef=bass", "K:G treble": the next word may not be a mode
  const word = m[3].toLowerCase();
  const mode = MODES[word === "m" ? "m" : word.slice(0, 3)];
  const usual =
    mode && (word.length <= 3 || /^(maj|ion|min|aeo|mix|dor|phr|lyd|loc)/.test(word))
      ? mode
      : MODES[""];
  const sign = m[2] === "#" ? 7 : m[2] === "b" ? -7 : 0;
  const key: Key = {
    fifths: FIFTHS.indexOf(m[1]) - 1 + sign + usual.fifths,
    mode: usual.name,
    signs: {},
  };
  const extra = [...plain.matchAll(/(?:^|\s)(\^\^|__|[\^_=])([a-g])(?=\s|$)/gi)];
  if (/\bexp\b/.test(plain)) {
    key.fifths = 0;
    for (const s of STEPS) key.signs[s] = 0;
  }
  for (const [, accidental, letter] of extra)
    key.signs[letter.toUpperCase() as Step] = ACCIDENTALS[accidental];
  // Far keys are written with their nearest neighbour's signs
  while (key.fifths > 7) key.fifths -= 12;
  while (key.fifths < -7) key.fifths += 12;
  return key;
}

function readMetre(text: string): Metre | null {
  const plain = text.trim();
  if (plain === "C") return { beats: "4", type: 4, length: WHOLE, symbol: "common" };
  if (plain === "C|") return { beats: "2", type: 2, length: WHOLE, symbol: "cut" };
  if (!plain || /^none$/i.test(plain)) return { beats: "4", type: 4, length: 0 };
  const m = /^\(?\s*(\d+(?:\s*\+\s*\d+)*)\s*\)?\s*\/\s*(\d+)/.exec(plain);
  if (!m) return null;
  const beats = m[1].split("+").reduce((sum, b) => sum + Number(b), 0);
  const type = Number(m[2]);
  if (!beats || !type) return null;
  return { beats: m[1].replace(/\s/g, ""), type, length: (WHOLE * beats) / type };
}

const readFraction = (text: string): Fraction | null => {
  const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(text);
  return m && Number(m[2]) ? { n: Number(m[1]), d: Number(m[2]) } : null;
};

function readTempo(text: string, unit: Fraction): Tempo | null {
  const words = /"([^"]*)"/.exec(text)?.[1].trim() ?? "";
  const rest = text.replace(/"[^"]*"/g, " ").trim();
  const m = /^((?:\d+\/\d+\s*)+)=\s*(\d+(?:\.\d+)?)/.exec(rest);
  if (m) {
    // "1/4 3/8 1/4 3/8=40": the beat is all of them
    const beat = m[1]
      .trim()
      .split(/\s+/)
      .map((f) => readFraction(f)!)
      .reduce((a, b) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d }));
    return { text: words, beat, perMinute: Number(m[2]) };
  }
  // "Q:120" and "Q:C=120", from before the standard: so many unit notes
  const old = /^(?:C\d*\s*=\s*)?(\d+(?:\.\d+)?)$/.exec(rest);
  if (old) return { text: words, beat: unit, perMinute: Number(old[1]) };
  return words ? { text: words, beat: null, perMinute: null } : null;
}

// ── The tune ──────────────────────────────────────────────────────────────────

const newBar = (): AbcBar => ({
  items: [],
  repeatStart: false,
  repeatEnd: 0,
  ending: null,
  endingStops: false,
  style: "regular",
});

/** The letters that stand for a sign before a note */
const SHORTHAND: Record<string, string> = {
  ".": "staccato",
  "~": "roll",
  H: "fermata",
  L: "accent",
  M: "lowermordent",
  P: "uppermordent",
  O: "coda",
  S: "segno",
  T: "trill",
};

/** How many notes of a tuplet take the time of how many: (3 is 3 in the time of 2 */
function tupletTime(count: number, metre: Metre | null): number {
  if (count === 3 || count === 6) return 2;
  if (count === 2 || count === 4 || count === 8) return 3;
  const compound = metre !== null && metre.type === 8 && Number(metre.beats) % 3 === 0;
  return compound ? 3 : 2;
}

/** A tune as it's read, line by line and sign by sign */
class Tune {
  titles: string[] = [];
  composer = "";
  key: Key | null = null;
  metre: Metre | null = null;
  unit: Fraction | null = null;
  tempoText: string | null = null;
  clef: Clef | null = null;
  octave = 0;
  voices: Voice[] = [];
  /** Each staff's voices, from %%score */
  staves: string[][] | null = null;
  inBody = false;

  /** What each voice has going on, as it may be left and come back to */
  private states = new Map<string, VoiceState>();
  private state!: VoiceState;

  get hasNotes() {
    return this.voices.some((v) =>
      v.bars.some((b) => b.items.some((i) => i.kind === "note" && i.pitches.length > 0))
    );
  }

  /** One line; false once the tune is over */
  line(raw: string): boolean {
    const directive = /^%%\s*(?:score|staves)\s+(.*)/.exec(raw);
    if (directive) this.staves = readStaves(directive[1]);
    // "\%" is a percent sign, any other starts a comment
    const line = raw.replace(/(^|[^\\])%.*/, "$1").trimEnd();
    if (!line.trim()) return !(this.inBody && this.hasNotes && !raw.includes("%"));
    const field = /^([A-Za-z]):(?![|:])(.*)$/.exec(line);
    if (field) {
      if (field[1] === "X" && this.inBody) return false;
      this.field(field[1], field[2].trim());
      return true;
    }
    if (this.inBody) this.music(line.replace(/\\$/, ""));
    return true;
  }

  private voice(text: string) {
    const [, id, rest] = /^(\S+)\s*(.*)$/.exec(text) ?? [];
    if (!id) return;
    let voice = this.voices.find((v) => v.id === id);
    if (!voice) {
      voice = { id, name: "", clef: null, octave: 0, bars: [newBar()] };
      this.voices.push(voice);
    }
    const { clef, octave } = readClef(rest);
    if (clef) voice.clef = clef;
    if (octave !== null) voice.octave = octave;
    voice.name = /\b(?:name|nm)="([^"]*)"/.exec(rest)?.[1] ?? voice.name;
    if (!this.inBody) return;
    let state = this.states.get(id);
    if (!state) {
      state = newState(voice, this);
      this.states.set(id, state);
    }
    this.state = state;
  }

  private field(name: string, value: string) {
    if (name === "T" && !this.inBody) this.titles.push(value);
    else if (name === "C" && !this.inBody) this.composer ||= value;
    else if (name === "V") this.voice(value);
    else if (this.inBody) this.change(name, value);
    else if (name === "M") this.metre = readMetre(value);
    else if (name === "L") this.unit = readFraction(value);
    else if (name === "Q") this.tempoText = value;
    else if (name === "K") {
      this.key = readKey(value) ?? { fifths: 0, mode: "major", signs: {} };
      const { clef, octave } = readClef(value);
      this.clef = clef;
      this.octave = octave ?? 0;
      // Without L:, an eighth, or a sixteenth in a metre under 3/4
      const short =
        this.metre !== null && this.metre.length > 0 && this.metre.length < 0.75 * WHOLE;
      this.unit ??= { n: 1, d: short ? 16 : 8 };
      this.inBody = true;
      this.voice(this.voices[0]?.id ?? "1");
    }
  }

  /** A field in the middle of the tune, on its own line or as [K:...] */
  private change(name: string, value: string) {
    const { state } = this;
    if (name === "V") this.voice(value);
    else if (name === "L") state.unit = readFraction(value) ?? state.unit;
    else if (name === "K") {
      const key = /^(clef=|treble|bass|alto|tenor)/.test(value) ? null : readKey(value);
      const { clef } = readClef(value);
      if (key) state.key = key;
      if (key || clef)
        state.bar.items.push({
          kind: "attributes",
          key: key ?? undefined,
          clef: clef ?? undefined,
        });
    } else if (name === "M") {
      const metre = readMetre(value);
      if (!metre) return;
      state.metre = metre;
      state.bar.items.push({ kind: "attributes", metre });
    } else if (name === "Q") {
      const tempo = readTempo(value, state.unit);
      if (tempo) state.bar.items.push({ kind: "tempo", tempo });
    }
  }

  private music(line: string) {
    let at = 0;
    /** The next thing in the line, if it's this */
    const take = (pattern: RegExp): RegExpExecArray | null => {
      pattern.lastIndex = at;
      const m = pattern.exec(line);
      if (m) at += m[0].length;
      return m;
    };
    while (at < line.length) {
      const { state } = this;
      let m: RegExpExecArray | null;
      if (take(/[\s`]+/y)) continue;
      if ((m = take(/\[([A-Za-z]):([^\]]*)\]/y))) {
        this.change(m[1], m[2].trim());
        continue;
      }
      if ((m = take(BAR_LINE))) {
        this.barLine(m[0]);
        const ending = take(/\s*\[?(\d+(?:[-,]\d+)*)/y);
        if (ending) state.bar.ending = endingNumbers(ending[1]);
        continue;
      }
      if ((m = take(/\[(\d+(?:[-,]\d+)*)/y))) {
        // An ending without a bar line of its own
        if (barLength(state.bar) > 0) this.barLine("|");
        state.bar.ending = endingNumbers(m[1]);
        continue;
      }
      if ((m = take(/"([^"]*)"?/y))) {
        const placed = /^([\^_<>@])(.*)/.exec(m[1]);
        if (placed)
          state.bar.items.push({ kind: "words", text: placed[2].trim(), above: placed[1] !== "_" });
        else state.bar.items.push({ kind: "harmony", text: m[1].trim() });
        continue;
      }
      if ((m = take(/!([^!\s|]+)!|\+([^+\s|]+)\+/y))) {
        state.decorations.push((m[1] ?? m[2]).toLowerCase());
        continue;
      }
      if ((m = take(/\{(\/?)([^}]*)\}?/y))) {
        this.graces(m[2], m[1] !== "");
        continue;
      }
      if ((m = take(/\((\d)(?::(\d*))?(?::(\d*))?/y))) {
        const actual = Number(m[1]);
        if (actual > 1) {
          const normal = Number(m[2]) || tupletTime(actual, state.metre);
          state.tuplet = { actual, normal, left: Number(m[3]) || actual, first: true };
        }
        continue;
      }
      if (take(/\(/y)) {
        state.slurStarts++;
        continue;
      }
      if (take(/\)/y)) {
        if (state.last) state.last.slurStops++;
        continue;
      }
      if (take(/&/y)) {
        state.bar.items.push({ kind: "overlay" });
        state.accidentals.clear();
        continue;
      }
      if ((m = take(/([<>])\1*/y))) {
        this.broken(m[0]);
        continue;
      }
      if (take(/-/y)) {
        for (const p of state.last?.pitches ?? []) p.tie = true;
        continue;
      }
      if ((m = take(/Z(\d*)|X(\d*)/y))) {
        // Whole bars of rest
        const bars = Math.min(MOST_RESTS, Number(m[1] ?? m[2]) || 1);
        for (let i = 0; i < bars; i++) {
          if (i) this.barLine("|");
          this.add([], state.metre?.length || WHOLE);
        }
        continue;
      }
      if ((m = take(/([zx])/y))) {
        this.add([], this.length(take(LENGTH)![0]), m[1] === "x");
        continue;
      }
      if (take(/y\d*/y)) continue;
      if ((m = take(/\[([^\]|]*)\]/y))) {
        const inside = [...m[1].matchAll(new RegExp(`${NOTE}(-?)`, "g"))];
        if (!inside.length) continue;
        const pitches = inside.map((n) => ({ ...this.pitch(n), tie: n[5] === "-" }));
        // Its notes' lengths are the first one's, times the chord's own
        const first = this.length(inside[0][4]);
        const own = fractionOf(take(LENGTH)![0]);
        this.add(pitches, (first * own.n) / own.d);
        continue;
      }
      if ((m = take(new RegExp(NOTE, "y")))) {
        this.add([this.pitch(m)], this.length(m[4]));
        continue;
      }
      if ((m = take(/[.~HLMOPSTuv]/y))) {
        const sign = SHORTHAND[m[0]];
        if (sign) state.decorations.push(sign);
        continue;
      }
      at++; // nothing known: skipped, as the standard asks
    }
  }

  private length(text: string): number {
    const { n, d } = fractionOf(text);
    const { unit } = this.state;
    return (WHOLE * unit.n * n) / (unit.d * d);
  }

  private pitch(m: RegExpMatchArray): AbcPitch {
    const { state } = this;
    const [, accidental, letter, marks] = m;
    const step = letter.toUpperCase() as Step;
    let octave = letter === step ? 4 : 5;
    for (const mark of marks) octave += mark === "'" ? 1 : -1;
    octave += state.voice.octave + this.octave;
    if (accidental) state.accidentals.set(step, ACCIDENTALS[accidental]);
    // In a bar an accidental is for the note in every octave (ABC 2.1, 11.3)
    // and a tie takes it over the bar line
    const tied = state.last?.pitches.find((p) => p.tie && p.step === step && p.octave === octave);
    const alter = state.accidentals.get(step) ?? tied?.alter ?? keyAlter(step, state.key);
    return { step, octave, alter, tie: false };
  }

  private add(pitches: AbcPitch[], length: number, hidden = false) {
    const { state } = this;
    const { tuplet } = state;
    const note: AbcNote = {
      kind: "note",
      pitches,
      hidden,
      grace: false,
      length,
      tuplet: tuplet && {
        actual: tuplet.actual,
        normal: tuplet.normal,
        start: tuplet.first,
        stop: tuplet.left === 1,
      },
      decorations: state.decorations,
      slurStarts: pitches.length ? state.slurStarts : 0,
      slurStops: 0,
    };
    if (tuplet) {
      tuplet.first = false;
      if (--tuplet.left === 0) state.tuplet = null;
    }
    if (state.broken && state.last) {
      note.length *= state.broken.next;
      state.broken = null;
    }
    state.decorations = [];
    if (pitches.length) state.slurStarts = 0;
    state.bar.items.push(note);
    state.last = note;
  }

  /** a>b: a dotted, b halved; each further > dots again */
  private broken(marks: string) {
    const { state } = this;
    if (!state.last) return;
    const less = 1 / 2 ** marks.length;
    const [before, next] = marks[0] === ">" ? [2 - less, less] : [less, 2 - less];
    state.last.length *= before;
    state.broken = { next };
  }

  private graces(text: string, slashed: boolean) {
    for (const m of text.matchAll(new RegExp(NOTE, "g")))
      this.state.bar.items.push({
        kind: "note",
        pitches: [this.pitch(m)],
        hidden: false,
        grace: slashed ? "slashed" : "plain",
        length: WHOLE / 8,
        tuplet: null,
        decorations: [],
        slurStarts: 0,
        slurStops: 0,
      });
  }

  private barLine(line: string) {
    const { state } = this;
    const { bar } = state;
    // "D.C." and the like come just before the bar line they act at
    const jumps = state.decorations.filter(
      (d) => Object.hasOwn(JUMPS, d) && d !== "segno" && d !== "coda"
    );
    for (const sign of jumps) bar.items.push({ kind: "jump", sign });
    state.decorations = state.decorations.filter((d) => !jumps.includes(d));
    const ends = /^:+/.exec(line)?.[0].length ?? 0;
    const starts = line.length > ends && /:+$/.test(line);
    const both = /^:+$/.test(line); // "::"
    const heavy = /[\]]|\|\[/.test(line);
    const style = ends || (heavy && !line.startsWith("[|")) ? "light-heavy" : "light-light";
    const written = barLength(bar) > 0;
    if (written) {
      if (ends) bar.repeatEnd = both ? 2 : ends + 1;
      if (ends || heavy || /\|\|/.test(line)) {
        bar.style = style;
        bar.endingStops = true;
      }
      state.voice.bars.push((state.bar = newBar()));
    } else if (ends && state.voice.bars.length > 1) {
      // A bar line at the start of a line, after the one that ended the last
      const last = state.voice.bars.at(-2)!;
      last.repeatEnd ||= both ? 2 : ends + 1;
      last.style = "light-heavy";
      last.endingStops = true;
    }
    if (starts || both) state.bar.repeatStart = true;
    state.accidentals.clear();
    state.broken = null;
  }
}

interface VoiceState {
  voice: Voice;
  bar: AbcBar;
  key: Key;
  metre: Metre | null;
  unit: Fraction;
  /** In this bar */
  accidentals: Map<Step, number>;
  decorations: string[];
  slurStarts: number;
  tuplet: (Tuplet & { left: number; first: boolean }) | null;
  broken: { next: number } | null;
  last: AbcNote | null;
}

const newState = (voice: Voice, tune: Tune): VoiceState => ({
  voice,
  bar: voice.bars[0],
  key: tune.key!,
  metre: tune.metre,
  unit: tune.unit!,
  accidentals: new Map(),
  decorations: [],
  slurStarts: 0,
  tuplet: null,
  broken: null,
  last: null,
});

/** Accidental, letter, octave marks and length of a note */
const NOTE = "(\\^\\^|__|[\\^_=])?([A-Ga-g])([,']*)(\\d*\\/*\\d*)";
const LENGTH = /\d*\/*\d*/y;
const BAR_LINE = /:*\|[|\]:]*(?:\[\|)?:*|\[\|:*|::+|\|\]/y;

/** "3/2", "/", "//", "2" */
function fractionOf(text: string): Fraction {
  const m = /^(\d*)(\/*)(\d*)$/.exec(text);
  if (!m) return { n: 1, d: 1 };
  const d = m[3] ? Number(m[3]) : 2 ** m[2].length;
  return { n: Number(m[1] || 1) || 1, d: d || 1 };
}

/** "1-3" -> "1,2,3" */
const endingNumbers = (text: string) =>
  text
    .split(",")
    .flatMap((part) => {
      const [from, to = from] = part.split("-").map(Number);
      return Array.from({ length: Math.min(20, Math.max(1, to - from + 1)) }, (_, i) => from + i);
    })
    .join(",");

/** How long a note lasts, in its tuplet */
const played = (n: AbcNote) =>
  n.grace ? 0 : Math.round((n.length * (n.tuplet?.normal ?? 1)) / (n.tuplet?.actual ?? 1));

/** The voices of a bar: more than one where `&` splits it */
function layersOf(bar: AbcBar): AbcItem[][] {
  const layers: AbcItem[][] = [[]];
  for (const item of bar.items)
    if (item.kind === "overlay") layers.push([]);
    else layers.at(-1)!.push(item);
  return layers;
}
const layerLength = (items: AbcItem[]) =>
  items.reduce((sum, i) => sum + (i.kind === "note" ? played(i) : 0), 0);
const barLength = (bar: AbcBar) => Math.max(...layersOf(bar).map(layerLength));

/** %%score {(1 2) (3 4)}: the voices on each staff */
function readStaves(text: string): string[][] {
  const staves: string[][] = [];
  let together: string[] | null = null;
  for (const [token] of text.matchAll(/[()]|[^\s()[\]{}|*]+/g)) {
    if (token === "(") staves.push((together = []));
    else if (token === ")") together = null;
    else if (together) together.push(token);
    else staves.push([token]);
  }
  return staves.filter((s) => s.length > 0);
}

// ── MusicXML ──────────────────────────────────────────────────────────────────

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** ABC writes accents and signs like TeX: \'e, \u00e9, &eacute; */
const ACCENTS: Record<string, string> = {
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  '"': "\u0308",
  "~": "\u0303",
  c: "\u0327",
};
const plainText = (text: string) =>
  text
    .replace(/\\u([0-9a-f]{4})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\(['`^"~c])([A-Za-z])/g, (_, a: string, letter: string) => letter + ACCENTS[a])
    .replace(/&amp;/g, "&")
    .replace(/\\([%&\\])/g, "$1")
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim();

const TYPES = ["breve", "whole", "half", "quarter", "eighth", "16th", "32nd", "64th", "128th"];

/** Written lengths that add up to this one: most are one note, 5 eighths are two */
function writtenLengths(length: number): { length: number; type: string; dots: number }[] {
  const out: { length: number; type: string; dots: number }[] = [];
  let left = Math.round(length);
  while (left > 0 && out.length < 8) {
    let best: (typeof out)[number] | null = null;
    TYPES.forEach((type, i) => {
      const plain = (2 * WHOLE) / 2 ** i;
      [1, 1.5, 1.75].forEach((dotted, dots) => {
        const value = plain * dotted;
        if (value <= left + 1 && (!best || value > best.length))
          best = { length: value, type, dots };
      });
    });
    // Shorter than any note there is
    best ??= { length: left, type: "128th", dots: 0 };
    out.push(best);
    left -= best.length;
  }
  return out;
}

const ORNAMENTS: Record<string, string> = {
  trill: "trill-mark",
  "trill(": "trill-mark",
  lowermordent: "mordent",
  mordent: "mordent",
  uppermordent: "inverted-mordent",
  pralltriller: "inverted-mordent",
  turn: "turn",
  roll: "turn",
  invertedturn: "inverted-turn",
};
const ARTICULATIONS: Record<string, string> = {
  staccato: "staccato",
  tenuto: "tenuto",
  accent: "accent",
  emphasis: "accent",
  ">": "accent",
  wedge: "staccatissimo",
  marcato: "strong-accent",
  "^": "strong-accent",
  breath: "breath-mark",
};
const DYNAMICS: Record<string, number> = {
  pppp: 10,
  ppp: 18,
  pp: 36,
  p: 54,
  mp: 71,
  mf: 89,
  f: 106,
  ff: 124,
  fff: 140,
  ffff: 141,
  sfz: 124,
};
/** Signs that say where to go next: what's written, and what players follow */
const JUMPS: Record<string, string> = {
  segno: `<direction-type><segno/></direction-type><sound segno="segno"/>`,
  coda: `<direction-type><coda/></direction-type><sound coda="coda"/>`,
  fine: `<direction-type><words>Fine</words></direction-type><sound fine="yes"/>`,
  "d.c.": `<direction-type><words>D.C.</words></direction-type><sound dacapo="yes"/>`,
  dacapo: `<direction-type><words>D.C.</words></direction-type><sound dacapo="yes"/>`,
  "d.s.": `<direction-type><words>D.S.</words></direction-type><sound dalsegno="segno"/>`,
  "d.c.alfine": `<direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/>`,
  "d.s.alfine": `<direction-type><words>D.S. al Fine</words></direction-type><sound dalsegno="segno"/>`,
  "d.c.alcoda": `<direction-type><words>D.C. al Coda</words></direction-type><sound dacapo="yes"/>`,
  "d.s.alcoda": `<direction-type><words>D.S. al Coda</words></direction-type><sound dalsegno="segno"/>`,
  dacoda: `<direction-type><words>To Coda</words></direction-type><sound tocoda="coda"/>`,
};

const jumpXml = (sign: string, staff: string) =>
  `<direction placement="above">${JUMPS[sign].replace("<sound", `${staff}<sound`)}</direction>`;

const CHORD_KINDS: [RegExp, string][] = [
  [/^(m|min|-)7b5$|^(ø|half-?dim)7?$/, "half-diminished"],
  [/^(maj|M|Δ)7$/, "major-seventh"],
  [/^(maj|M)9$/, "major-ninth"],
  [/^(m|min|-)(maj|M)7$/, "major-minor"],
  [/^(m|min|-)7$/, "minor-seventh"],
  [/^(m|min|-)6$/, "minor-sixth"],
  [/^(m|min|-)9$/, "minor-ninth"],
  [/^(m|min|-)$/, "minor"],
  [/^(dim|o|°)7$/, "diminished-seventh"],
  [/^(dim|o|°)$/, "diminished"],
  [/^(aug|\+)7$/, "augmented-seventh"],
  [/^(aug|\+)$/, "augmented"],
  [/^sus2$/, "suspended-second"],
  [/^sus4?$/, "suspended-fourth"],
  [/^7$/, "dominant"],
  [/^9$/, "dominant-ninth"],
  [/^11$/, "dominant-11th"],
  [/^13$/, "dominant-13th"],
  [/^6$/, "major-sixth"],
  [/^5$/, "power"],
  [/^(maj|M)?$/, "major"],
];

function harmonyXml(text: string, staff: string): string {
  const m = /^\(?([A-G])([#b♯♭]?)([^/()\s]*)(?:\/([A-Ga-g])([#b♯♭]?))?\)?$/.exec(text);
  const kind = m && CHORD_KINDS.find(([name]) => name.test(m[3]))?.[1];
  // Not a chord name the score knows ("N.C.", "Gadd9"): written as it is
  if (!m || !kind) return text ? wordsXml(text, true, staff) : "";
  const alter = (sign: string, tag: string) =>
    sign ? `<${tag}>${/[#♯]/.test(sign) ? 1 : -1}</${tag}>` : "";
  return (
    `<harmony><root><root-step>${m[1]}</root-step>${alter(m[2], "root-alter")}</root>` +
    `<kind text="${escape(m[3])}">${kind}</kind>` +
    (m[4]
      ? `<bass><bass-step>${m[4].toUpperCase()}</bass-step>${alter(m[5], "bass-alter")}</bass>`
      : "") +
    `${staff}</harmony>`
  );
}

const wordsXml = (text: string, above: boolean, staff: string) =>
  text &&
  `<direction placement="${above ? "above" : "below"}"><direction-type><words>${escape(plainText(text))}</words></direction-type>${staff}</direction>`;

function tempoXml({ text, beat, perMinute }: Tempo, staff: string): string {
  let xml = text
    ? `<direction-type><words>${escape(plainText(text))}</words></direction-type>`
    : "";
  let sound = "";
  if (beat && perMinute) {
    const [unit, ...more] = writtenLengths((WHOLE * beat.n) / beat.d);
    // A beat that isn't one note has no sign: only its speed counts
    if (!more.length)
      xml += `<direction-type><metronome><beat-unit>${unit.type}</beat-unit>${"<beat-unit-dot/>".repeat(unit.dots)}<per-minute>${perMinute}</per-minute></metronome></direction-type>`;
    const quarters = Math.round(((perMinute * 4 * beat.n) / beat.d) * 100) / 100;
    sound = `<sound tempo="${quarters}"/>`;
  }
  if (!xml) return sound;
  return `<direction placement="above">${xml}${staff}${sound}</direction>`;
}

const keyXml = ({ fifths, mode, signs }: Key, staff: string) => {
  // Of its own signs, the usual ones that match say it best
  const alters = STEPS.map((s) => keyAlter(s, { fifths, mode, signs }));
  const usual = Array.from({ length: 15 }, (_, i) => i - 7).find((f) =>
    STEPS.every((s, i) => keyAlter(s, { fifths: f, mode, signs: {} }) === alters[i])
  );
  return `<key${staff}><fifths>${usual ?? fifths}</fifths><mode>${mode}</mode></key>`;
};
const metreXml = ({ beats, type, symbol, length }: Metre) =>
  `<time${symbol ? ` symbol="${symbol}"` : ""}${length ? "" : ` print-object="no"`}><beats>${beats}</beats><beat-type>${type}</beat-type></time>`;
const clefXml = ({ sign, line, octave }: Clef, number: string) =>
  `<clef${number}><sign>${sign}</sign><line>${line}</line>${octave ? `<clef-octave-change>${octave}</clef-octave-change>` : ""}</clef>`;

/** One voice's notes, written so that what it leaves open goes on in the next bar */
class VoiceWriter {
  private ties = new Set<string>();
  private slurs: number[] = [];

  constructor(
    private voice: number,
    private staff: number | null
  ) {}

  bar(items: AbcItem[]): string {
    const staff = this.staff === null ? "" : `<staff>${this.staff}</staff>`;
    return items
      .map((item) => {
        if (item.kind === "note") return this.note(item, staff);
        if (item.kind === "harmony") return harmonyXml(item.text, staff);
        if (item.kind === "words") return wordsXml(item.text, item.above, staff);
        if (item.kind === "tempo") return tempoXml(item.tempo, staff);
        if (item.kind === "jump") return jumpXml(item.sign, staff);
        if (item.kind !== "attributes") return "";
        const number = this.staff === null ? "" : ` number="${this.staff}"`;
        const { key, metre, clef } = item;
        return `<attributes>${key ? keyXml(key, "") : ""}${metre ? metreXml(metre) : ""}${clef ? clefXml(clef, number) : ""}</attributes>`;
      })
      .join("");
  }

  private note(n: AbcNote, staff: string): string {
    const signs = n.decorations;
    const before = signs
      .map((d) =>
        Object.hasOwn(DYNAMICS, d)
          ? `<direction placement="below"><direction-type><dynamics><${d}/></dynamics></direction-type>${staff}<sound dynamics="${DYNAMICS[d]}"/></direction>`
          : Object.hasOwn(JUMPS, d)
            ? jumpXml(d, staff)
            : ""
      )
      .join("");
    const voice = `<voice>${this.voice}</voice>`;
    if (n.grace)
      return (
        `<note><grace${n.grace === "slashed" ? ` slash="yes"` : ""}/>${this.pitch(n.pitches[0])}` +
        `${voice}<type>eighth</type>${staff}</note>`
      );
    const written = writtenLengths(n.length);
    const total = played(n);
    let done = 0;
    return (
      before +
      written
        .map(({ length, type, dots }, i) => {
          const first = i === 0;
          const last = i === written.length - 1;
          const duration = last
            ? total - done
            : Math.round((length * (n.tuplet?.normal ?? 1)) / (n.tuplet?.actual ?? 1));
          done += duration;
          const value =
            `<type>${type}</type>${"<dot/>".repeat(dots)}` +
            (n.tuplet
              ? `<time-modification><actual-notes>${n.tuplet.actual}</actual-notes><normal-notes>${n.tuplet.normal}</normal-notes></time-modification>`
              : "");
          const own = this.notations(n, first, last, first ? signs : []);
          if (!n.pitches.length)
            return (
              `<note${n.hidden ? ` print-object="no"` : ""}><rest/><duration>${duration}</duration>${voice}${value}${staff}` +
              `${own && `<notations>${own}</notations>`}</note>`
            );
          const stopped = new Set(this.ties);
          if (first) this.ties.clear();
          return n.pitches
            .map((p, k) => {
              const key = `${p.step}${p.octave}`;
              // The sign isn't written again where a tie crosses the bar line
              const stop = first ? stopped.has(key) : true;
              const start = last ? p.tie : true;
              if (last && p.tie) this.ties.add(key);
              const tie = (stop ? `<tie type="stop"/>` : "") + (start ? `<tie type="start"/>` : "");
              const tied = tie.replace(/<tie /g, "<tied ");
              const notations = tied + (k ? "" : own);
              return (
                `<note>${k ? "<chord/>" : ""}${this.pitch(p)}<duration>${duration}</duration>${tie}` +
                `${voice}${value}${staff}${notations && `<notations>${notations}</notations>`}</note>`
              );
            })
            .join("");
        })
        .join("")
    );
  }

  private pitch({ step, alter, octave }: AbcPitch) {
    return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;
  }

  private notations(n: AbcNote, first: boolean, last: boolean, signs: string[]): string {
    let xml = "";
    if (n.tuplet?.start && first) xml += `<tuplet type="start"/>`;
    if (n.tuplet?.stop && last) xml += `<tuplet type="stop"/>`;
    if (last)
      for (let i = 0; i < n.slurStops; i++) {
        const number = this.slurs.pop();
        if (number) xml += `<slur type="stop" number="${number}"/>`;
      }
    if (first)
      for (let i = 0; i < n.slurStarts; i++) {
        const number = [1, 2, 3, 4, 5, 6].find((k) => !this.slurs.includes(k));
        if (!number) break;
        this.slurs.push(number);
        xml += `<slur type="start" number="${number}"/>`;
      }
    const of = (names: Record<string, string>) =>
      [...new Set(signs.flatMap((s) => (Object.hasOwn(names, s) ? [names[s]] : [])))]
        .map((tag) => `<${tag}/>`)
        .join("");
    const ornaments = of(ORNAMENTS);
    const articulations = of(ARTICULATIONS);
    const finger = signs.find((s) => /^[1-5]$/.test(s));
    if (ornaments) xml += `<ornaments>${ornaments}</ornaments>`;
    if (finger) xml += `<technical><fingering>${finger}</fingering></technical>`;
    if (articulations) xml += `<articulations>${articulations}</articulations>`;
    if (signs.includes("fermata")) xml += `<fermata/>`;
    if (signs.includes("arpeggio")) xml += `<arpeggiate/>`;
    return xml;
  }
}

const TREBLE = CLEFS[0][1];
const BASS = CLEFS[1][1];

/** The clef a staff gets without one of its own: bass if its notes are low */
function clefFor(voices: Voice[], tune: Tune): Clef {
  const own = voices.find((v) => v.clef)?.clef ?? tune.clef;
  if (own) return own;
  const octaves = voices.flatMap((v) =>
    v.bars.flatMap((b) =>
      b.items.flatMap((i) =>
        i.kind === "note" ? i.pitches.map((p) => p.octave + STEPS.indexOf(p.step) / 7) : []
      )
    )
  );
  const mean = octaves.reduce((sum, o) => sum + o, 0) / (octaves.length || 1);
  return octaves.length && mean < 3.7 ? BASS : TREBLE;
}

function tuneXml(tune: Tune): string {
  const { key, metre, titles, composer } = tune;
  const sounding = tune.voices.filter((v) => v.bars.some((b) => barLength(b) > 0));
  for (const v of sounding) while (v.bars.length > 1 && !barLength(v.bars.at(-1)!)) v.bars.pop();
  const count = Math.max(...sounding.map((v) => v.bars.length));

  const byId = new Map(sounding.map((v) => [v.id, v]));
  const listed = (tune.staves ?? [])
    .map((ids) => ids.flatMap((id) => byId.get(id) ?? []))
    .filter((s) => s.length > 0);
  const inList = new Set(listed.flat());
  const staves = [...listed, ...sounding.filter((v) => !inList.has(v)).map((v) => [v])];
  // Two staves are a piano's; one, or many, are parts
  const parts = staves.length === 2 ? [staves] : staves.map((s) => [s]);

  // The bars' lines, repeats and endings are the same for all: whoever has them
  const lines = Array.from({ length: count }, (_, i) => {
    const bars = sounding.flatMap((v) => v.bars[i] ?? []);
    return {
      length: Math.max(...bars.map(barLength)),
      repeatStart: bars.some((b) => b.repeatStart),
      repeatEnd: Math.max(...bars.map((b) => b.repeatEnd)),
      ending: bars.find((b) => b.ending)?.ending ?? null,
      endingStops: bars.some((b) => b.endingStops),
      style: bars.find((b) => b.style !== "regular")?.style ?? "regular",
    };
  });
  // An ending goes on to the next repeat, double bar or ending
  let within: string | null = null;
  const endings = lines.map((line, i) => {
    const start = line.ending;
    within = start ?? within;
    const number = within;
    const stops =
      number !== null && (line.endingStops || !!lines[i + 1]?.ending || i === count - 1);
    if (stops) within = null;
    return { start, stop: stops ? number : null };
  });
  // The last ending may close with :| too, but it's played once
  let earlier = false;
  let inEnding = false;
  lines.forEach((line, i) => {
    if (line.ending) {
      earlier = inEnding || (i > 0 && endings[i - 1].stop !== null);
      inEnding = true;
    }
    const last = inEnding && endings[i].stop !== null && !lines[i + 1]?.ending;
    if (last && earlier) line.repeatEnd = 0;
    if (endings[i].stop) inEnding = false;
  });
  // A repeat goes back to |:, or without one to the end of the repeat before:
  // said here, as not every player works it out
  let from = 0;
  lines.forEach((line, i) => {
    if (line.repeatStart) from = i;
    if (line.repeatEnd && from > 0) lines[from].repeatStart = true;
    if ((line.repeatEnd || endings[i].stop) && !lines[i + 1]?.ending) from = i + 1;
  });
  // A bar shorter than its metre: an upbeat, or a bar split by a repeat
  const nominal: number[] = [];
  let now = metre?.length ?? 0;
  for (let i = 0; i < count; i++) {
    for (const item of sounding[0].bars[i]?.items ?? [])
      if (item.kind === "attributes" && item.metre) now = item.metre.length;
    nominal.push(now);
  }
  let number = lines[0].length < nominal[0] ? 0 : 1;
  const numbers = lines.map((line, i) => {
    const whole = line.length >= nominal[i] || !lines[i + 1];
    const half = !whole && i > 0 && line.length + lines[i + 1].length <= nominal[i];
    const mine = number;
    if (!half) number++;
    return mine;
  });

  const partXml = (partStaves: Voice[][], index: number) => {
    const grand = partStaves.length > 1;
    const writers = new Map<string, VoiceWriter>();
    let voices = 0;
    const writer = (v: Voice, layer: number, staff: number) => {
      const id = `${v.id}:${layer}`;
      if (!writers.has(id)) writers.set(id, new VoiceWriter(++voices, grand ? staff : null));
      return writers.get(id)!;
    };
    const measures = lines.map((line, i) => {
      let xml = "";
      if (line.repeatStart || endings[i].start)
        xml +=
          `<barline location="left">${line.repeatStart ? "<bar-style>heavy-light</bar-style>" : ""}` +
          `${endings[i].start ? `<ending number="${endings[i].start}" type="start"/>` : ""}` +
          `${line.repeatStart ? `<repeat direction="forward"/>` : ""}</barline>`;
      if (i === 0) {
        const clefs = partStaves
          .map((s, k) => clefXml(clefFor(s, tune), grand ? ` number="${k + 1}"` : ""))
          .join("");
        xml +=
          `<attributes><divisions>${DIVISIONS}</divisions>${keyXml(key!, "")}` +
          `${metreXml(metre ?? { beats: "4", type: 4, length: 0 })}` +
          `${grand ? "<staves>2</staves>" : ""}${clefs}</attributes>`;
        const tempo = tune.tempoText !== null && readTempo(tune.tempoText, tune.unit!);
        if (tempo && index === 0) xml += tempoXml(tempo, grand ? "<staff>1</staff>" : "");
      }
      let written = 0;
      partStaves.forEach((staff, k) =>
        staff.forEach((v) => {
          const layers = v.bars[i] ? layersOf(v.bars[i]) : [[]];
          layers.forEach((items, layer) => {
            if (layer && !layerLength(items)) return;
            if (written) xml += `<backup><duration>${written}</duration></backup>`;
            xml += writer(v, layer, k + 1).bar(items);
            written = layerLength(items);
            const missing = line.length - written;
            if (missing > 0) {
              xml += layer
                ? `<forward><duration>${missing}</duration></forward>`
                : writer(v, layer, k + 1).bar([restOf(missing)]);
              written = line.length;
            }
          });
        })
      );
      if (line.repeatEnd || endings[i].stop || line.style !== "regular" || i === count - 1)
        xml +=
          `<barline location="right"><bar-style>${line.style === "regular" ? (i === count - 1 ? "light-heavy" : "regular") : line.style}</bar-style>` +
          `${endings[i].stop ? `<ending number="${endings[i].stop}" type="stop"/>` : ""}` +
          `${line.repeatEnd ? `<repeat direction="backward"${line.repeatEnd > 2 ? ` times="${line.repeatEnd}"` : ""}/>` : ""}</barline>`;
      const short = line.length < nominal[i] - 1;
      return `<measure number="${numbers[i]}"${short ? ` implicit="yes"` : ""}>${xml}</measure>`;
    });
    return `<part id="P${index + 1}">${measures.join("")}</part>`;
  };

  const title = plainText(titles[0] ?? "");
  const by = plainText(composer);
  const names = parts.map((p) => (parts.length > 1 && plainText(p[0][0].name)) || "Piano");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0">` +
    (title && `<work><work-title>${escape(title)}</work-title></work>`) +
    (by && `<identification><creator type="composer">${escape(by)}</creator></identification>`) +
    `<part-list>${names.map((n, i) => `<score-part id="P${i + 1}"><part-name>${escape(n)}</part-name></score-part>`).join("")}</part-list>` +
    `${parts.map(partXml).join("")}</score-partwise>`
  );
}

const restOf = (length: number): AbcNote => ({
  kind: "note",
  pitches: [],
  hidden: false,
  grace: false,
  length,
  tuplet: null,
  decorations: [],
  slurStarts: 0,
  slurStops: 0,
});

/** The first tune of an ABC text as MusicXML; null if there's no music in it */
export function abcToMusicXml(text: string): { title: string; xml: string } | null {
  const tune = new Tune();
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) if (!tune.line(line)) break;
  if (!tune.hasNotes) return null;
  return { title: plainText(tune.titles[0] ?? ""), xml: tuneXml(tune) };
}
