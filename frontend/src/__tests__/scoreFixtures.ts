/** Scores to fix in the tests, and alphaTab's reading of them as a second opinion */
import * as alphaTab from "@coderline/alphatab";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { midiToPitch } from "@bach-to-basics/shared";
import { fixScore, pitchLabel, writtenValue, type NoteFix, type ScoreFix } from "../utils/scoreFix";
import { readScore } from "../utils/scoreXml";
import DEMO from "../../public/demo.musicxml?raw";

export const PPQ = 480;
export const Q = 960;

/** The score as alphaTab reads it: a second opinion on every fix */
export function load(xml: string) {
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml));
}

/** What alphaTab plays, repeats included, as the app's notes */
export function perform(xml: string): NoteEvent[] {
  const file = new alphaTab.midi.MidiFile();
  file.division = Q;
  const settings = new alphaTab.Settings();
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(file);
  new alphaTab.midi.MidiFileGenerator(load(xml), settings, handler).generate();
  const open = new Map<string, number[]>();
  const notes: NoteEvent[] = [];
  const events = file.events
    .filter((e) => e instanceof alphaTab.midi.NoteEvent)
    .map((e) => e as alphaTab.midi.NoteEvent);
  for (const e of [...events].sort(
    (a, b) =>
      a.tick - b.tick ||
      Number(a instanceof alphaTab.midi.NoteOnEvent) -
        Number(b instanceof alphaTab.midi.NoteOnEvent)
  )) {
    const key = `${e.track}:${e.noteKey}`;
    if (e instanceof alphaTab.midi.NoteOnEvent) {
      open.set(key, [...(open.get(key) ?? []), e.tick]);
      continue;
    }
    const start = open.get(key)?.shift();
    if (start === undefined) continue;
    const startTick = (start * PPQ) / Q;
    const durationTick = ((e.tick - start) * PPQ) / Q;
    notes.push({
      id: "",
      midi: e.noteKey,
      pitch: midiToPitch(e.noteKey),
      startTick,
      durationTick,
      startSeconds: startTick / (2 * PPQ),
      endSeconds: (startTick + durationTick) / (2 * PPQ),
      hand: "unknown",
      finger: null,
      velocity: 80,
      channel: 0,
    });
  }
  return notes
    .sort((a, b) => a.startTick - b.startTick || a.midi - b.midi)
    .map((n, i) => ({ ...n, id: `n${i}` }));
}

export const open = (xml: string): MusicDocument => {
  const notes = perform(xml);
  return {
    id: "song",
    title: "Song",
    sourceType: "musicxml",
    musicXml: xml,
    midiBuffer: null,
    notes,
    tempoMap: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    totalDuration: Math.max(...notes.map((n) => n.endSeconds)),
    ppq: PPQ,
    keySignature: null,
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: "none",
  };
};

/** Every start and every end (where the same key overlaps, whose end is whose can't be told) */
export const heard = (notes: NoteEvent[]) =>
  notes
    .flatMap((n) => [
      `${n.midi} on ${Math.round(n.startTick)}`,
      `${n.midi} off ${Math.round(n.startTick + n.durationTick)}`,
    ])
    .sort();

// ── A score with a bit of everything ─────────────────────────────────────────

export const note = (
  pitch: string,
  dur: number,
  { voice = 1, staff = 1, chord = false, extra = "", notations = "" } = {}
) => {
  const m = /^([A-G])([#b]?)(\d)$/.exec(pitch);
  const types: Record<number, string> = {
    1: "16th",
    2: "eighth",
    3: "eighth",
    4: "quarter",
    6: "quarter",
    8: "half",
    12: "half",
    16: "whole",
  };
  const body = m
    ? `<pitch><step>${m[1]}</step>${m[2] ? `<alter>${m[2] === "#" ? 1 : -1}</alter>` : ""}<octave>${m[3]}</octave></pitch>`
    : "<rest/>";
  const dot = [3, 6, 12].includes(dur) ? "<dot/>" : "";
  const ties = [...notations.matchAll(/<tied type="(\w+)"/g)]
    .map((t) => `<tie type="${t[1]}"/>`)
    .join("");
  return `<note>${chord ? "<chord/>" : ""}${body}<duration>${dur}</duration>${ties}<voice>${voice}</voice><type>${types[dur]}</type>${dot}<staff>${staff}</staff>${extra}${notations && `<notations>${notations}</notations>`}</note>`;
};
export const back = (d: number) => `<backup><duration>${d}</duration></backup>`;
const left = { voice: 5, staff: 2 };
const bars = [
  // 0: a melody over a second voice, eighths beamed, a chord
  `<attributes><divisions>4</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
    `<barline location="left"><repeat direction="forward"/></barline>` +
    note("D5", 4, { notations: `<slur type="start" number="1"/>` }) +
    note("G5", 2, { extra: `<beam number="1">begin</beam>` }) +
    note("F#5", 2, { extra: `<beam number="1">end</beam>` }) +
    note("E5", 4, { notations: `<slur type="stop" number="1"/>` }) +
    note("C5", 4) +
    note("E5", 4, { chord: true }) +
    back(16) +
    note("B4", 8, { voice: 2 }) +
    note("G4", 8, { voice: 2 }) +
    back(16) +
    note("G3", 8, left) +
    note("B3", 8, { ...left, chord: true }) +
    note("rest", 4, left) +
    note("D3", 4, left),
  // 1: the first ending
  `<barline location="left"><ending number="1" type="start"/></barline>` +
    note("A4", 6) +
    note("C5", 2) +
    note("B4", 8) +
    back(16) +
    note("D3", 16, left) +
    `<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>`,
  // 2: the second ending, and a tie over the bar line
  `<barline location="left"><ending number="2" type="start"/></barline>` +
    note("A4", 8) +
    note("G4", 8, { notations: `<tied type="start"/>` }) +
    back(16) +
    note("D3", 8, left) +
    note("G3", 8, left) +
    `<barline location="right"><ending number="2" type="stop"/></barline>`,
  // 3: the other end of a tie; a dot not read leaves the right hand an eighth short
  note("G4", 4, { notations: `<tied type="stop"/>` }) +
    note("C5", 4) +
    note("B4", 2) +
    note("A4", 4) +
    back(14) +
    note("G2", 16, left),
  // 4
  note("G4", 16) + back(16) + note("G2", 16, left),
];
export const SCORE =
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
  bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join("") +
  `</part></score-partwise>`;

/** The number of the nth note written with a pitch in a bar */
export const find = (xml: string, bar: number, name: string, nth = 0) =>
  readScore(xml).notes.filter((n) => n.bar === bar && n.pitch && pitchLabel(n.pitch) === name)[nth]
    .id;
export const written = (xml: string, bar: number, voice = "1") =>
  readScore(xml)
    .notes.filter((n) => n.bar === bar && n.voice === voice)
    .map((n) => {
      const v = writtenValue(n.duration)!;
      return `${n.chord ? "+" : ""}${n.pitch ? pitchLabel(n.pitch) : "rest"} ${v.name}${v.dot ? "." : ""}`;
    });
export const fixed = (doc: MusicDocument, id: number | null, fix: ScoreFix) => {
  const r = fixScore(doc, id, fix);
  if ("why" in r) throw new Error(`${JSON.stringify(fix)}: ${r.why}`);
  return r;
};

/** Everything that can be asked of a note */
export const FIXES: NoteFix[] = [
  { kind: "step", by: 1 },
  { kind: "step", by: -1 },
  { kind: "alter", alter: 1 },
  { kind: "alter", alter: 0 },
  { kind: "alter", alter: -1 },
  { kind: "length", ticks: 4 * Q },
  { kind: "length", ticks: 2 * Q },
  { kind: "length", ticks: 1.5 * Q },
  { kind: "length", ticks: Q },
  { kind: "length", ticks: Q / 2 },
  { kind: "length", ticks: Q / 4 },
  { kind: "delete" },
];

// (alphaTab plays the ornaments out, the app doesn't)
export const PLAIN_DEMO = DEMO.replace(/<ornaments>[\s\S]*?<\/ornaments>/g, "").replace(
  /<note>\s*<grace[\s\S]*?<\/note>/g,
  ""
);

export { DEMO };
