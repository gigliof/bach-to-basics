/**
 * Scales and arpeggios made by the app, with the usual textbook fingering.
 *
 * An exercise is turned into an ordinary MusicDocument (notes, MusicXML and
 * MIDI, all made here, without the server), so the sheet, the falling notes,
 * the hands, Wait mode and Test Mode treat it like any other piece. Its id
 * says which exercise it is, so opening it again finds its practice settings,
 * best score and practice time.
 */
import type { Finger, KeySignature, MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { midiToPitch } from "@bach-to-basics/shared";
import { buildEasierMidi } from "./easier";
import { EXERCISE_ID_PREFIX } from "./exerciseId";

export type ExerciseKind = "major" | "harmonic" | "melodic" | "natural" | "chromatic" | "arpeggio";
export type ExerciseHands = "right" | "left" | "both";
export type Octaves = 1 | 2 | 3;
export type MinorForm = "harmonic" | "melodic" | "natural";

export interface ExerciseSpec {
  kind: ExerciseKind;
  /** "C", "F#", "Bb"… */
  tonic: string;
  /** For an arpeggio, major or minor; for a scale it follows from the kind */
  mode: "major" | "minor";
  octaves: Octaves;
  hands: ExerciseHands;
}

const PPQ = 480;
const EIGHTH = PPQ / 2;
/** Quarter notes a minute at 100%: the Speed control changes it */
const BPM = 60;

// ── Levels ────────────────────────────────────────────────────────────────────

export interface ExerciseLevel {
  label: string;
  octaves: Octaves;
  major: string[];
  minor: string[];
  chromatic: string[];
}

/**
 * The keys each level adds, from few sharps and flats to many. The order is
 * the usual one, not any exam board's list. Every major and minor key is in
 * exactly one level.
 */
export const EXERCISE_LEVELS: ExerciseLevel[] = [
  { label: "Pre-Grade", octaves: 1, major: ["C", "G", "F"], minor: ["A"], chromatic: [] },
  { label: "Grade 1", octaves: 1, major: ["D", "Bb"], minor: ["E", "D"], chromatic: ["C"] },
  { label: "Grade 2", octaves: 2, major: ["A", "Eb"], minor: ["B", "G"], chromatic: ["D"] },
  { label: "Grade 3", octaves: 2, major: ["E", "Ab"], minor: ["F#", "C"], chromatic: ["G"] },
  { label: "Grade 4", octaves: 2, major: ["B", "Db"], minor: ["C#", "F"], chromatic: ["A"] },
  { label: "Grade 5", octaves: 3, major: ["F#"], minor: ["G#", "Bb", "Eb"], chromatic: ["E"] },
];

// ── Fingering ─────────────────────────────────────────────────────────────────

/** Fingers for each step of the octave going up, one digit a note, and the
 * ones that differ on the lowest and highest note of the exercise */
interface HandFingers {
  steps: string;
  low?: number;
  high?: number;
}
interface Fingering {
  right: HandFingers;
  left: HandFingers;
}

const f = (steps: string, low?: number, high?: number): HandFingers => ({ steps, low, high });

/** Keys that start on a white note and share C major's fingering */
const PLAIN: Fingering = { right: f("1231234", 1, 5), left: f("1432132", 5, 1) };
const PLAIN_F: Fingering = { right: f("1234123", 1, 4), left: PLAIN.left };
const PLAIN_B: Fingering = { right: PLAIN.right, left: f("1321432", 4, 1) };

const MAJOR_FINGERS: Record<string, Fingering> = {
  C: PLAIN,
  G: PLAIN,
  D: PLAIN,
  A: PLAIN,
  E: PLAIN,
  B: PLAIN_B,
  F: PLAIN_F,
  "F#": { right: f("2341231"), left: f("4321321") },
  Db: { right: f("2312341"), left: f("3214321") },
  Ab: { right: f("3412312"), left: f("3214321") },
  Eb: { right: f("3123412"), left: f("3214321") },
  Bb: { right: f("4123123", 2), left: f("3214321") },
};

const MINOR_FINGERS: Record<string, Fingering> = {
  A: PLAIN,
  E: PLAIN,
  D: PLAIN,
  G: PLAIN,
  C: PLAIN,
  B: PLAIN_B,
  F: PLAIN_F,
  "F#": { right: f("3412312"), left: f("4321321") },
  "C#": { right: f("3412312"), left: f("3214321") },
  "G#": { right: f("3412312"), left: f("3214321") },
  Bb: { right: f("4123123", 2), left: f("2132143") },
  Eb: { right: f("3123412"), left: f("2143213") },
};

/** The raised steps of these melodic scales need other fingers going up; the
 * way down has the notes, and the fingers, of the natural minor */
const MELODIC_UP: Record<string, Partial<Fingering>> = {
  "F#": { right: f("2312341", 2, 3) },
  "C#": { right: f("2312341", 2, 3) },
};
/** With F natural instead of F double sharp, the thumb would land on F# */
const NATURAL: Record<string, Partial<Fingering>> = {
  "G#": { left: f("3213214") },
};

/** Root, third, fifth */
const ARP_WHITE: Fingering = { right: f("123", 1, 5), left: f("142", 5, 1) };
const ARP_WHITE_SHARP: Fingering = { right: f("123", 1, 5), left: f("132", 5, 1) };
const ARP_BLACK: Fingering = { right: f("412", 2), left: f("214") };

const MAJOR_ARP_FINGERS: Record<string, Fingering> = {
  C: ARP_WHITE,
  G: ARP_WHITE,
  F: ARP_WHITE,
  D: ARP_WHITE_SHARP,
  A: ARP_WHITE_SHARP,
  E: ARP_WHITE_SHARP,
  B: ARP_WHITE_SHARP,
  "F#": ARP_WHITE_SHARP, // all on black keys: played like a white-key one
  Db: ARP_BLACK,
  Ab: ARP_BLACK,
  Eb: ARP_BLACK,
  Bb: { right: f("412", 2), left: f("321") },
};

const MINOR_ARP_FINGERS: Record<string, Fingering> = {
  A: ARP_WHITE,
  E: ARP_WHITE,
  D: ARP_WHITE,
  G: ARP_WHITE,
  C: ARP_WHITE,
  B: ARP_WHITE,
  F: ARP_WHITE,
  Eb: ARP_WHITE, // all on black keys
  "F#": ARP_BLACK,
  "C#": ARP_BLACK,
  "G#": ARP_BLACK,
  Bb: { right: f("231"), left: f("321") },
};

// ── Notes ─────────────────────────────────────────────────────────────────────

const LETTERS = "CDEFGAB";
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const BLACK = new Set([1, 3, 6, 8, 10]);

const SCALE_STEPS: Record<"major" | MinorForm, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  natural: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  melodic: [0, 2, 3, 5, 7, 9, 11],
};

const FIFTHS_ORDER = ["F", "C", "G", "D", "A", "E", "B"];

function tonicPc(tonic: string): number {
  const alter = tonic.endsWith("#") ? 1 : tonic.endsWith("b") ? -1 : 0;
  return (LETTER_PC[LETTERS.indexOf(tonic[0])] + alter + 12) % 12;
}

/** Sharps (positive) or flats (negative) in the key signature */
export function keyFifths(tonic: string, mode: "major" | "minor"): number {
  const alter = tonic.endsWith("#") ? 7 : tonic.endsWith("b") ? -7 : 0;
  return FIFTHS_ORDER.indexOf(tonic[0]) - 1 + alter - (mode === "minor" ? 3 : 0);
}

/** One written note: how it sounds, how it's spelt and which finger plays it */
export interface ExerciseNote {
  midi: number;
  step: string;
  alter: number;
  octave: number;
  finger: Finger;
}

/** A pitch written with a given letter: C# (61) on "C" is C4 with a sharp */
function spell(midi: number, letter: string): Pick<ExerciseNote, "step" | "alter" | "octave"> {
  const natural = LETTER_PC[LETTERS.indexOf(letter)];
  const alter = ((((midi - natural) % 12) + 18) % 12) - 6;
  return { step: letter, alter, octave: (midi - alter - natural) / 12 - 1 };
}

/** The lowest note for the right hand; the left plays an octave lower */
function rightStart(pc: number, octaves: Octaves): number {
  // Keeps the exercise near the staff: high tonics start below middle C
  const below = octaves === 3 || pc >= (octaves === 2 ? 7 : 9);
  return (below ? 48 : 60) + pc;
}

function scaleFingers(spec: ExerciseSpec, hand: "right" | "left", up: boolean): HandFingers {
  if (spec.kind === "arpeggio")
    return (spec.mode === "major" ? MAJOR_ARP_FINGERS : MINOR_ARP_FINGERS)[spec.tonic][hand];
  if (spec.kind === "major") return MAJOR_FINGERS[spec.tonic][hand];
  const usual = MINOR_FINGERS[spec.tonic][hand];
  if (spec.kind === "melodic" && up) return MELODIC_UP[spec.tonic]?.[hand] ?? usual;
  if (spec.kind === "harmonic") return usual;
  return NATURAL[spec.tonic]?.[hand] ?? usual;
}

function chromaticNotes(octaves: Octaves, hand: "right" | "left", start: number) {
  const run = (up: boolean): ExerciseNote[] =>
    Array.from({ length: 12 * octaves + 1 }, (_, i) => {
      const midi = start + i;
      const pc = midi % 12;
      // Sharps going up, flats coming down
      const letterPc = !BLACK.has(pc) ? pc : up ? pc - 1 : pc + 1;
      const letter = LETTERS[LETTER_PC.indexOf(letterPc)];
      // 3 on the black keys, the thumb on the white ones; where two white
      // keys meet, 1-2 in the right hand and 2-1 in the left
      const second = hand === "right" ? pc === 0 || pc === 5 : pc === 4 || pc === 11;
      // The lowest note has no white key below it, so the right thumb takes it
      const lowest = i === 0 && hand === "right";
      const finger = BLACK.has(pc) ? 3 : second && !lowest ? 2 : 1;
      return { midi, ...spell(midi, letter), finger: finger as Finger };
    });
  return [...run(true), ...run(false).reverse().slice(1)];
}

/** What one hand plays, up and back down */
export function exerciseNotes(spec: ExerciseSpec, hand: "right" | "left"): ExerciseNote[] {
  const pc = tonicPc(spec.tonic);
  const start = rightStart(pc, spec.octaves) - (hand === "left" ? 12 : 0);
  if (spec.kind === "chromatic") return chromaticNotes(spec.octaves, hand, start);

  const run = (up: boolean): ExerciseNote[] => {
    const scale =
      spec.kind === "arpeggio"
        ? SCALE_STEPS[spec.mode === "major" ? "major" : "natural"]
        : SCALE_STEPS[spec.kind === "melodic" && !up ? "natural" : (spec.kind as MinorForm)];
    const degrees = spec.kind === "arpeggio" ? [0, 2, 4] : [0, 1, 2, 3, 4, 5, 6];
    const fingers = scaleFingers(spec, hand, up);
    const count = degrees.length * spec.octaves;
    const firstLetter = LETTERS.indexOf(spec.tonic[0]);
    return Array.from({ length: count + 1 }, (_, i) => {
      const inOctave = i % degrees.length;
      const degree = degrees[inOctave];
      const midi = start + 12 * Math.floor(i / degrees.length) + scale[degree];
      const finger =
        (i === 0 ? fingers.low : i === count ? fingers.high : undefined) ??
        Number(fingers.steps[inOctave]);
      return {
        midi,
        ...spell(midi, LETTERS[(firstLetter + degree) % 7]),
        finger: finger as Finger,
      };
    });
  };
  // The top note is the last of the way up
  return [...run(true), ...run(false).reverse().slice(1)];
}

/** The fingers of one octave going up, for the exercise's card */
export function fingerSummary(spec: ExerciseSpec, hand: "right" | "left"): string {
  const perOctave = spec.kind === "arpeggio" ? 3 : spec.kind === "chromatic" ? 12 : 7;
  return exerciseNotes({ ...spec, octaves: 1 }, hand)
    .slice(0, perOctave + 1)
    .map((n) => n.finger)
    .join(" ");
}

// ── Names ─────────────────────────────────────────────────────────────────────

const KIND_NAMES: Record<ExerciseKind, string> = {
  major: "major scale",
  harmonic: "harmonic minor scale",
  melodic: "melodic minor scale",
  natural: "natural minor scale",
  chromatic: "chromatic scale",
  arpeggio: "arpeggio",
};

export const keyLabel = (tonic: string) => tonic.replace("#", "♯").replace("b", "♭");

/** "F♯ harmonic minor scale", "C major arpeggio", "Chromatic scale from D" */
export function exerciseName(spec: ExerciseSpec): string {
  const key = keyLabel(spec.tonic);
  if (spec.kind === "chromatic") return `Chromatic scale from ${key}`;
  if (spec.kind === "arpeggio") return `${key} ${spec.mode} arpeggio`;
  return `${key} ${KIND_NAMES[spec.kind]}`;
}

/** The name with what sets this version apart: also the document's title */
export function exerciseTitle(spec: ExerciseSpec): string {
  const octaves = spec.octaves === 1 ? "1 octave" : `${spec.octaves} octaves`;
  const hands = spec.hands === "both" ? "hands together" : `${spec.hands} hand`;
  return `${exerciseName(spec)}, ${octaves}, ${hands}`;
}

export function exerciseId(spec: ExerciseSpec): string {
  return `${EXERCISE_ID_PREFIX}${spec.kind}:${spec.tonic}:${spec.mode}:${spec.octaves}:${spec.hands}`;
}

/** A level's exercises, in the order they're shown */
export function levelExercises(
  level: ExerciseLevel,
  { octaves, hands, minorForm }: { octaves: Octaves; hands: ExerciseHands; minorForm: MinorForm }
): { scales: ExerciseSpec[]; arpeggios: ExerciseSpec[] } {
  const base = { octaves, hands };
  return {
    scales: [
      ...level.major.map((tonic) => ({ ...base, tonic, kind: "major", mode: "major" }) as const),
      ...level.minor.map((tonic) => ({ ...base, tonic, kind: minorForm, mode: "minor" }) as const),
      ...level.chromatic.map(
        (tonic) => ({ ...base, tonic, kind: "chromatic", mode: "major" }) as const
      ),
    ],
    arpeggios: [
      ...level.major.map((tonic) => ({ ...base, tonic, kind: "arpeggio", mode: "major" }) as const),
      ...level.minor.map((tonic) => ({ ...base, tonic, kind: "arpeggio", mode: "minor" }) as const),
    ],
  };
}

// ── The document ──────────────────────────────────────────────────────────────

/** Eighths in a bar: 4/4 for scales; 6/8 for arpeggios, so three notes make a beat */
const metre = (spec: ExerciseSpec) =>
  spec.kind === "arpeggio"
    ? { numerator: 6, denominator: 8, eighths: 6, group: 3 }
    : { numerator: 4, denominator: 4, eighths: 8, group: 2 };

/** Every note is an eighth; the last one holds to the end of its bar */
function lastLength(count: number, eighths: number): number {
  return eighths - ((count - 1) % eighths);
}

const LAST_NOTE_TYPE: Record<number, string> = {
  8: "<type>whole</type>",
  6: "<type>half</type><dot/>",
  4: "<type>half</type>",
  2: "<type>quarter</type>",
};

function buildMusicXml(
  spec: ExerciseSpec,
  parts: { hand: "right" | "left"; notes: ExerciseNote[] }[]
): string {
  const { numerator, denominator, eighths, group } = metre(spec);
  const count = parts[0].notes.length;
  const last = lastLength(count, eighths);
  const bars = Math.ceil(count / eighths);
  const fifths = spec.kind === "chromatic" ? 0 : keyFifths(spec.tonic, spec.mode);
  const clefXml = (sign: "G" | "F", number: number) =>
    `<clef number="${number}"><sign>${sign}</sign><line>${sign === "G" ? 2 : 4}</line></clef>`;

  // Spelt out: the sheet's title font has no good flat sign
  const title = exerciseTitle(spec).replace("♯", " sharp").replace("♭", " flat");
  // The beat in 6/8 is a dotted quarter
  const beat = spec.kind === "arpeggio" ? "<beat-unit-dot/>" : "";
  const beatsPerMinute = spec.kind === "arpeggio" ? BPM / 1.5 : BPM;

  /** The clef that keeps a bar near its staff: a long scale leaves the usual one */
  const clefFor = (hand: "right" | "left", bar: ExerciseNote[]): "G" | "F" => {
    const mean = bar.reduce((sum, n) => sum + n.midi, 0) / bar.length;
    if (hand === "right") return mean < 55 ? "F" : "G";
    return mean > 65 ? "G" : "F";
  };

  const clefs: Partial<Record<"right" | "left", "G" | "F">> = {};
  const measures: string[] = [];
  for (let b = 0; b < bars; b++) {
    const attributes: string[] = [];
    if (b === 0) {
      attributes.push(
        `<divisions>2</divisions><key><fifths>${fifths}</fifths><mode>${spec.mode}</mode></key>`,
        `<time><beats>${numerator}</beats><beat-type>${denominator}</beat-type></time>`,
        `<staves>${parts.length}</staves>`
      );
    }
    parts.forEach(({ hand, notes }, p) => {
      const clef = clefFor(hand, notes.slice(b * eighths, (b + 1) * eighths));
      if (clef !== clefs[hand]) attributes.push(clefXml(clef, p + 1));
      clefs[hand] = clef;
    });
    let xml = attributes.length ? `<attributes>${attributes.join("")}</attributes>` : "";
    if (b === 0)
      xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${beat}<per-minute>${beatsPerMinute}</per-minute></metronome></direction-type><sound tempo="${BPM}"/></direction>`;
    parts.forEach(({ notes }, p) => {
      if (p > 0) xml += `<backup><duration>${eighths}</duration></backup>`;
      const staff = p + 1;
      for (let i = b * eighths; i < Math.min(count, (b + 1) * eighths); i++) {
        const n = notes[i];
        const isLast = i === count - 1;
        const length = isLast ? last : 1;
        const inGroup = i % group;
        // The last note is never an eighth, so its beat's beam ends before it
        const beam = isLast
          ? ""
          : `<beam number="1">${inGroup === 0 ? "begin" : inGroup === group - 1 ? "end" : "continue"}</beam>`;
        xml +=
          `<note><pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ""}<octave>${n.octave}</octave></pitch>` +
          `<duration>${length}</duration><voice>${p * 4 + 1}</voice>` +
          (isLast ? LAST_NOTE_TYPE[length] : "<type>eighth</type>") +
          `<staff>${staff}</staff>${beam}` +
          `<notations><technical><fingering>${n.finger}</fingering></technical></notations></note>`;
      }
    });
    if (b === bars - 1)
      xml += `<barline location="right"><bar-style>light-heavy</bar-style></barline>`;
    measures.push(`<measure number="${b + 1}">${xml}</measure>`);
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<score-partwise version="4.0"><work><work-title>${title}</work-title></work>` +
    `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>` +
    `<part id="P1">${measures.join("")}</part></score-partwise>`
  );
}

/** The exercise as a piece, ready to open */
export function buildExercise(spec: ExerciseSpec): MusicDocument {
  const { numerator, denominator, eighths } = metre(spec);
  const hands: ("right" | "left")[] = spec.hands === "both" ? ["right", "left"] : [spec.hands];
  const parts = hands.map((hand) => ({ hand, notes: exerciseNotes(spec, hand) }));
  const secondsPerTick = 60 / (BPM * PPQ);

  const notes: NoteEvent[] = parts
    .flatMap(({ hand, notes: played }) =>
      played.map((n, i) => {
        const startTick = i * EIGHTH;
        const durationTick =
          EIGHTH * (i === played.length - 1 ? lastLength(played.length, eighths) : 1);
        return {
          id: `${hand[0]}${i}`,
          midi: n.midi,
          pitch: midiToPitch(n.midi),
          startTick,
          durationTick,
          startSeconds: startTick * secondsPerTick,
          endSeconds: (startTick + durationTick) * secondsPerTick,
          hand,
          finger: n.finger,
          velocity: 80,
          channel: 0,
        };
      })
    )
    .sort((a, b) => a.startTick - b.startTick);

  const title = exerciseTitle(spec);
  // A chromatic scale is in no key
  const keySignature: KeySignature | null =
    spec.kind === "chromatic" ? null : { key: spec.tonic, scale: spec.mode };
  const timing = {
    ppq: PPQ,
    tempoMap: [{ tick: 0, bpm: BPM }],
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
    id: exerciseId(spec),
    title,
    sourceType: "musicxml",
    musicXml: buildMusicXml(spec, parts),
    midiBuffer: midi.slice().buffer as ArrayBuffer,
    notes,
    totalDuration: Math.max(...notes.map((n) => n.endSeconds)),
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: "manual",
  };
}
