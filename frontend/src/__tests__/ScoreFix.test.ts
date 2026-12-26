import * as alphaTab from "@coderline/alphatab";
import { Midi } from "@tonejs/midi";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { midiToPitch } from "@bach-to-basics/shared";
import { describe, expect, it } from "vitest";
import {
  fixNote,
  longest,
  notesOnSheet,
  pitchLabel,
  withScore,
  writtenValue,
  type NoteFix,
  type SheetPlace,
} from "../utils/scoreFix";
import { midiAsFixed } from "../utils/fixedMidi";
import { playOrder, readScore } from "../utils/scoreXml";
import DEMO from "../../public/demo.musicxml?raw";

const PPQ = 480;
const Q = 960;

/** The score as alphaTab reads it: a second opinion on every fix */
function load(xml: string) {
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml));
}

/** What alphaTab plays, repeats included, as the app's notes */
function perform(xml: string): NoteEvent[] {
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

const open = (xml: string): MusicDocument => {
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
const heard = (notes: NoteEvent[]) =>
  notes
    .flatMap((n) => [
      `${n.midi} on ${Math.round(n.startTick)}`,
      `${n.midi} off ${Math.round(n.startTick + n.durationTick)}`,
    ])
    .sort();

// ── A score with a bit of everything ─────────────────────────────────────────

const note = (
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
const back = (d: number) => `<backup><duration>${d}</duration></backup>`;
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
const SCORE =
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
  bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join("") +
  `</part></score-partwise>`;

/** The number of the nth note written with a pitch in a bar */
const find = (xml: string, bar: number, name: string, nth = 0) =>
  readScore(xml).notes.filter((n) => n.bar === bar && n.pitch && pitchLabel(n.pitch) === name)[nth]
    .id;
const written = (xml: string, bar: number, voice = "1") =>
  readScore(xml)
    .notes.filter((n) => n.bar === bar && n.voice === voice)
    .map((n) => {
      const v = writtenValue(n.duration)!;
      return `${n.chord ? "+" : ""}${n.pitch ? pitchLabel(n.pitch) : "rest"} ${v.name}${v.dot ? "." : ""}`;
    });
const fixed = (doc: MusicDocument, id: number, fix: NoteFix) => {
  const r = fixNote(doc, id, fix);
  if (!r) throw new Error(`can't ${JSON.stringify(fix)}`);
  return r;
};

describe("reading the score", () => {
  it("plays repeats and endings in order", () => {
    expect(playOrder(SCORE)).toEqual([0, 1, 0, 2, 3, 4]);
  });

  it("knows which note each notehead is", () => {
    for (const xml of [SCORE, DEMO]) {
      const places: SheetPlace[] = [];
      for (const track of load(xml).tracks)
        for (const staff of track.staves)
          for (const bar of staff.bars)
            for (const voice of bar.voices)
              for (const beat of voice.beats)
                for (const n of beat.graceType ? [] : beat.notes)
                  places.push({
                    part: track.index,
                    staff: staff.index,
                    bar: bar.index,
                    offset: beat.displayStart,
                    midi: n.realValue,
                  });
      const score = readScore(xml);
      const ids = notesOnSheet(score, places);
      expect(places.filter((_, i) => ids[i] === null)).toEqual([]);
      expect(new Set(ids).size).toBe(score.notes.filter((n) => n.pitch && !n.grace).length);
    }
  });
});

/** Everything that can be asked of a note */
const FIXES: NoteFix[] = [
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
const PLAIN_DEMO = DEMO.replace(/<ornaments>[\s\S]*?<\/ornaments>/g, "").replace(
  /<note>\s*<grace[\s\S]*?<\/note>/g,
  ""
);

describe("fixing a note", () => {
  const doc = open(SCORE);

  it("moves it to the next line or space, in the key", () => {
    const up = fixed(doc, find(SCORE, 0, "E5"), { kind: "step", by: 1 });
    expect(written(up.doc.musicXml!, 0)[3]).toBe("F♯5 quarter");
    // Heard both times the bar is played
    const changed = up.doc.notes.filter((n, i) => n.midi !== doc.notes[i].midi);
    expect(changed.map((n) => n.midi)).toEqual([78, 78]);
    expect(up.id).toBe(find(up.doc.musicXml!, 0, "F♯5", 1));
  });

  it("writes the accidentals the bar needs, and only those", () => {
    const id = find(SCORE, 0, "C5");
    const sharp = fixed(doc, id, { kind: "alter", alter: 1 }).doc.musicXml!;
    expect(sharp.match(/<accidental>/g)).toHaveLength(1);
    // F natural, then the F♯... is the one before: nothing after it to restore
    const flat = fixed(doc, find(SCORE, 0, "G5"), { kind: "step", by: -1 }).doc;
    const natural = fixed(flat, find(flat.musicXml!, 0, "F♯5"), { kind: "alter", alter: 0 }).doc;
    expect(natural.musicXml!.match(/<accidental>(\w+)</g)).toEqual([
      "<accidental>natural<",
      "<accidental>sharp<",
    ]);
  });

  it("changes a tied note as one", () => {
    const up = fixed(doc, find(SCORE, 3, "G4"), { kind: "step", by: 1 }).doc;
    expect(written(up.musicXml!, 2)[1]).toBe("A4 half");
    expect(written(up.musicXml!, 3)[0]).toBe("A4 quarter");
    const score = readScore(SCORE);
    expect(longest(score, score.byId.get(find(SCORE, 3, "G4"))!)).toBe(0);
  });

  it("leaves a rest after a shorter note", () => {
    const { doc: d } = fixed(doc, find(SCORE, 0, "E5"), { kind: "length", ticks: Q / 2 });
    expect(written(d.musicXml!, 0)).toEqual([
      "D5 quarter",
      "G5 eighth",
      "F♯5 eighth",
      "E5 eighth",
      "rest eighth",
      "C5 quarter",
      "+E5 quarter",
    ]);
  });

  it("takes from what follows for a longer one", () => {
    const { doc: d } = fixed(doc, find(SCORE, 0, "D5"), { kind: "length", ticks: 1.5 * Q });
    expect(written(d.musicXml!, 0).slice(0, 3)).toEqual([
      "D5 quarter.",
      "F♯5 eighth",
      "E5 quarter",
    ]);
    expect(d.musicXml).not.toContain("<beam");
    const { doc: over } = fixed(doc, find(SCORE, 0, "E5"), { kind: "length", ticks: 1.5 * Q });
    expect(written(over.musicXml!, 0).slice(3)).toEqual(["E5 quarter.", "C5 eighth", "+E5 eighth"]);
    expect(fixNote(doc, find(SCORE, 0, "C5"), { kind: "length", ticks: 2 * Q })).toBeNull();
  });

  it("moves the rest of the voice along where the bar has time left", () => {
    const { doc: d } = fixed(doc, find(SCORE, 3, "C5"), { kind: "length", ticks: 1.5 * Q });
    expect(written(d.musicXml!, 3)).toEqual([
      "G4 quarter",
      "C5 quarter.",
      "B4 eighth",
      "A4 quarter",
    ]);
  });

  it("deletes a note, on its own or in a chord", () => {
    const alone = fixed(doc, find(SCORE, 0, "D5"), { kind: "delete" });
    expect(alone.id).toBeNull();
    expect(written(alone.doc.musicXml!, 0)[0]).toBe("rest quarter");
    expect(alone.doc.musicXml).not.toContain("<slur");
    const head = fixed(doc, find(SCORE, 0, "C5"), { kind: "delete" }).doc;
    expect(written(head.musicXml!, 0)[4]).toBe("E5 quarter");
  });

  it("goes back to the score as it was, with the fingers of now", () => {
    const a = fixed(doc, find(SCORE, 0, "D5"), { kind: "delete" }).doc;
    const b = fixed(a, find(a.musicXml!, 4, "G4"), { kind: "step", by: 1 }).doc;
    expect(b.scoreSnapshot?.musicXml).toBe(SCORE);
    const fingered = { ...b, notes: b.notes.map((n) => ({ ...n, finger: 2 as const })) };
    const back = withScore(fingered, fingered.scoreSnapshot!);
    expect(back.musicXml).toBe(SCORE);
    expect(back.scoreSnapshot).toBeUndefined();
    expect(heard(back.notes)).toEqual(heard(doc.notes));
    expect(back.notes.filter((n) => n.finger === null)).toHaveLength(2); // the deleted one, twice
  });

  it("keeps the sheet and what's played the same, whatever is fixed", () => {
    let made = 0;
    for (const xml of [SCORE, PLAIN_DEMO]) {
      const song = open(xml);
      const pitched = readScore(xml).notes.filter((n) => n.pitch);
      // Every note of the small one, and a spread of the real one
      for (const [i, n] of pitched.entries())
        for (const [k, fix] of FIXES.entries()) {
          if (xml === PLAIN_DEMO && (i + k) % 11) continue;
          const r = fixNote(song, n.id, fix);
          if (!r) continue;
          made++;
          const label = `bar ${n.bar} ${pitchLabel(n.pitch!)} ${JSON.stringify(fix)}`;
          expect(heard(r.doc.notes), label).toEqual(heard(perform(r.doc.musicXml!)));
        }
    }
    expect(made).toBeGreaterThan(250);
  });

  it("stays right after one fix on top of another", () => {
    for (const xml of [SCORE, PLAIN_DEMO]) {
      let song = open(xml);
      let seed = 7;
      const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
      for (let i = 0; i < 60; i++) {
        const pitched = readScore(song.musicXml!).notes.filter((n) => n.pitch);
        const fix = FIXES[pick(FIXES.length)];
        song = fixNote(song, pitched[pick(pitched.length)].id, fix)?.doc ?? song;
        expect(heard(song.notes), `fix ${i}: ${JSON.stringify(fix)}`).toEqual(
          heard(perform(song.musicXml!))
        );
      }
      expect(heard(withScore(song, song.scoreSnapshot!).notes)).toEqual(heard(perform(xml)));
    }
  });

  it("exports the MIDI file with the fixes, and the rest of it as it was", () => {
    const file = new Midi();
    const track = file.addTrack();
    for (const n of doc.notes)
      track.addNote({ midi: n.midi, ticks: n.startTick, durationTicks: n.durationTick });
    track.addCC({ number: 64, value: 1, ticks: 960 });
    const imported = { ...doc, midiBuffer: file.toArray().slice().buffer as ArrayBuffer };
    expect(midiAsFixed(imported)).toBeNull();
    const up = fixed(imported, find(SCORE, 0, "E5"), { kind: "step", by: 1 }).doc;
    const both = fixed(up, find(up.musicXml!, 4, "G4"), { kind: "delete" }).doc;
    const out = new Midi(midiAsFixed(both)!);
    const onsets = (notes: { midi: number; ticks: number }[]) =>
      notes.map((n) => `${n.midi}@${n.ticks}`).sort();
    expect(onsets(out.tracks[0].notes)).toEqual(
      onsets(both.notes.map((n) => ({ midi: n.midi, ticks: n.startTick })))
    );
    expect(out.tracks[0].controlChanges[64]).toHaveLength(1);
  });
});
