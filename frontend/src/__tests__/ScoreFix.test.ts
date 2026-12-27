import { Midi } from "@tonejs/midi";
import { describe, expect, it } from "vitest";
import {
  fixScore,
  longest,
  notesOnSheet,
  pitchLabel,
  withScore,
  type SheetPlace,
} from "../utils/scoreFix";
import { midiAsFixed } from "../utils/fixedMidi";
import { playOrder, readScore } from "../utils/scoreXml";
import {
  DEMO,
  FIXES,
  PLAIN_DEMO,
  Q,
  SCORE,
  find,
  fixed,
  heard,
  load,
  open,
  perform,
  written,
} from "./scoreFixtures";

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
    expect(fixScore(doc, find(SCORE, 0, "C5"), { kind: "length", ticks: 2 * Q })).toHaveProperty(
      "why"
    );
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

  it("keeps the sheet and what's played the same, whatever is fixed", { timeout: 60_000 }, () => {
    let made = 0;
    for (const xml of [SCORE, PLAIN_DEMO]) {
      const song = open(xml);
      const pitched = readScore(xml).notes.filter((n) => n.pitch);
      // Every note of the small one, and a spread of the real one
      for (const [i, n] of pitched.entries())
        for (const [k, fix] of FIXES.entries()) {
          if (xml === PLAIN_DEMO && (i + k) % 11) continue;
          const r = fixScore(song, n.id, fix);
          if ("why" in r) continue;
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
        const r = fixScore(song, pitched[pick(pitched.length)].id, fix);
        if ("doc" in r) song = r.doc;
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

  it("exports added notes, and the time and key signatures changed", () => {
    const file = new Midi();
    file.header.setTempo(100);
    file.header.timeSignatures.push({ ticks: 0, timeSignature: [4, 4] });
    file.header.keySignatures.push({ ticks: 0, key: "G", scale: "major" });
    const track = file.addTrack();
    for (const n of doc.notes)
      track.addNote({ midi: n.midi, ticks: n.startTick, durationTicks: n.durationTick });
    track.addCC({ number: 64, value: 1, ticks: 1920 });
    let song: typeof doc = {
      ...doc,
      keySignature: { key: "G", scale: "major" },
      midiBuffer: file.toArray().slice().buffer as ArrayBuffer,
    };
    const rest = readScore(SCORE).notes.find((n) => !n.pitch)!.id;
    song = fixed(song, rest, { kind: "fill" }).doc;
    song = fixed(song, null, { kind: "time", from: null, beats: 5, type: 4 }).doc;
    song = fixed(song, null, { kind: "key", from: null, fifths: -2 }).doc;
    const bytes = midiAsFixed(song)!;
    const out = new Midi(bytes);
    const onsets = (notes: { midi: number; ticks: number }[]) =>
      notes.map((n) => `${n.midi}@${n.ticks}`).sort();
    expect(onsets(out.tracks[0].notes)).toEqual(
      onsets(song.notes.map((n) => ({ midi: n.midi, ticks: n.startTick })))
    );
    expect(out.header.timeSignatures[0].timeSignature).toEqual([5, 4]);
    expect(out.header.keySignatures[0].key).toBe("Bb");
    expect(out.tracks[0].controlChanges[64][0].ticks).toBe(2400);
  });
});
