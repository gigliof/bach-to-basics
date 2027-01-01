import { describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import DEMO from "../../public/demo.musicxml?raw";
import { abcToMusicXml } from "../utils/abc";
import { keepsToBeats, sheetOf, withSheet } from "../utils/midiScore";
import { playScore } from "../utils/scoreDocument";
import { load } from "./scoreFixtures";

/** A score as the MIDI file made from it: `gate` of each note's length sounds */
function midiOf(xml: string, { ppq = 480, gate = 1 } = {}): MusicDocument {
  const doc = playScore("x", "A file", xml);
  const at = (tick: number) => Math.round((tick * ppq) / doc.ppq);
  // A grace note takes its time from the note before it
  const graces = doc.notes.filter((n) => n.durationTick === 60);
  for (const n of doc.notes)
    for (const g of graces)
      if (n.startTick < g.startTick && n.startTick + n.durationTick === g.startTick + 60)
        if (n.hand === g.hand) n.durationTick -= 60;
  return {
    ...doc,
    sourceType: "midi",
    musicXml: null,
    ppq,
    timeSignatures: doc.timeSignatures.map((t) => ({ ...t, tick: at(t.tick) })),
    tempoMap: doc.tempoMap.map((t) => ({ ...t, tick: at(t.tick) })),
    notes: doc.notes.map((n) => ({
      ...n,
      finger: null,
      startTick: at(n.startTick),
      durationTick: at(n.durationTick * gate),
    })),
  };
}

const fromAbc = (body: string, options = {}) =>
  midiOf(abcToMusicXml(`X:1\nT:A file\n${body}`)!.xml, options);

/** Every bar adds up, as alphaTab reads it */
function expectWhole(xml: string) {
  for (const staff of load(xml).tracks.flatMap((t) => t.staves))
    for (const bar of staff.bars)
      for (const voice of bar.voices) {
        if (voice.isEmpty) continue;
        const length = voice.beats.reduce((sum, b) => sum + b.playbackDuration, 0);
        expect(Math.abs(length - bar.masterBar.calculateDuration())).toBeLessThan(3);
      }
}

const placesOf = (doc: MusicDocument, lengths = true) =>
  doc.notes
    .map((n) => {
      const [tick, long] = [n.startTick, n.durationTick].map((t) =>
        Math.round((t * 480) / doc.ppq)
      );
      return `${tick}:${n.midi}:${n.hand}${lengths ? `:${long}` : ""}`;
    })
    .sort();

/** Written down, it's the same music again */
function expectSame(doc: MusicDocument, written = doc) {
  const xml = sheetOf(doc)!;
  expectWhole(xml);
  const back = playScore("x", "x", xml);
  expect(placesOf(back)).toEqual(placesOf(written));
  expect(back.timeSignatures).toEqual(
    doc.timeSignatures.map((t) => ({ ...t, tick: (t.tick * 480) / doc.ppq }))
  );
  return { xml, back };
}

const TWO_HANDS = "L:1/8\nK:C\n%%score {1 2}\n";

describe("sheetOf", () => {
  it("writes a piano piece down as it was, whatever the file's ticks", () => {
    for (const ppq of [480, 384, 96]) {
      const { back } = expectSame(midiOf(DEMO, { ppq }));
      expect(back.keySignature).toEqual({ key: "G", scale: "major" });
    }
  });

  it("writes whole lengths for notes let go a little early", () => {
    const written = midiOf(DEMO);
    expectSame(midiOf(DEMO, { gate: 0.95 }), written);
  });

  it("keeps the metre and its changes", () => {
    for (const metre of ["2/4", "3/8", "6/8", "9/8", "12/8", "5/4", "7/8", "2/2", "3/2"]) {
      const [n, d] = metre.split("/").map(Number);
      const bar = "CDEFGABcdefg".repeat(2).slice(0, (n! * 8) / d!);
      const low = `C,${(n! * 8) / d!}`;
      const abc = `M:${metre}\n${TWO_HANDS}V:1\n${bar}|${bar}|]\nV:2 clef=bass\n${low}|${low}|]`;
      expectSame(fromAbc(abc));
    }
    const changing = `M:4/4\n${TWO_HANDS}V:1\nCDEFGABc|[M:3/4]cBAGFE|[M:6/8]CEGcGE|]\nV:2 clef=bass\nC,8|[M:3/4]C,6|[M:6/8]C,6|]`;
    expectSame(fromAbc(changing));
  });

  it("writes triplets, 16ths, dotted notes and ties", () => {
    expectSame(
      fromAbc(
        `M:4/4\n${TWO_HANDS}V:1\n(3CDE F2 G/2A/2B/2c/2 d2|e3 d c4-|c2 B2 A4|]\nV:2 clef=bass\nC,2 E,2 (3G,A,B, C2|C,4 G,,4-|G,,4 C,4|]`
      )
    );
  });

  it("gives what's held under or over a hand's other notes a voice of its own", () => {
    const { xml } = expectSame(
      fromAbc(
        `M:3/4\n${TWO_HANDS}V:1\nz2 [FAc]4|e6 & z2 [FA]4|]\nV:2 clef=bass\nC,6 & z2 G,2 C2|C,6|]`
      )
    );
    expect(xml).toContain("<backup>");
  });

  it("keeps the file's key, but not a C major that isn't meant", () => {
    const flats = fromAbc(
      `M:4/4\nL:1/8\n%%score {1 2}\nK:Eb\nV:1\nEFGABcde|e8|]\nV:2 clef=bass\nE,8|E,8|]`
    );
    expect(playScore("x", "x", sheetOf(flats)!).keySignature).toEqual({
      key: "Eb",
      scale: "major",
    });
    const unsaid = { ...flats, keySignature: { key: "C", scale: "major" as const } };
    expect(sheetOf(unsaid)).toContain("<fifths>-3</fifths>");
    expect(sheetOf({ ...flats, keySignature: null })).toContain("<fifths>-3</fifths>");
  });

  it("gives up on metres nobody writes", () => {
    const doc = midiOf(DEMO);
    expect(
      sheetOf({ ...doc, timeSignatures: [{ tick: 0, numerator: 4, denominator: 64 }] })
    ).toBeNull();
  });
});

describe("withSheet", () => {
  it("leaves the notes and their times alone", () => {
    const doc = midiOf(DEMO);
    const opened = withSheet(doc);
    expect(opened.musicXml).toBeTruthy();
    expect({ ...opened, musicXml: null }).toEqual(doc);
    expect(withSheet({ ...doc, notes: [] }).musicXml).toBeNull();
  });

  it("follows the player where the file's beats mean nothing", () => {
    let seed = 4211;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    const at = (t: number) => 0.6 + t * 1.1 + 0.35 * Math.sin(t / 3.5);
    const doc = midiOf(DEMO);
    const free: MusicDocument = {
      ...doc,
      tempoMap: [{ tick: 0, bpm: 120 }],
      timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
      keySignature: null,
      sustainRanges: [{ startSeconds: 1, endSeconds: 2 }],
      notes: doc.notes
        .map((n) => {
          const startSeconds = at(n.startSeconds) + random() * 0.03;
          const endSeconds = at(n.endSeconds) - 0.03;
          return {
            ...n,
            startSeconds,
            endSeconds,
            startTick: Math.round(startSeconds * 960),
            durationTick: Math.round((endSeconds - startSeconds) * 960),
          };
        })
        .sort((a, b) => a.startSeconds - b.startSeconds),
    };
    expect(keepsToBeats(free.notes.map((n) => n.startTick / 480))).toBe(false);
    const opened = withSheet(free);
    expect(opened.sourceType).toBe("midi");
    expect(opened.timeSignatures[0]).toMatchObject({ numerator: 3, denominator: 4 });
    expect(opened.notes).toHaveLength(free.notes.length);
    // The hands of its tracks
    const right = (d: MusicDocument) => d.notes.filter((n) => n.hand === "right").length;
    expect(right(opened)).toBe(right(free));
    // The pedal moves with the notes
    const moved = opened.notes[0]!.startSeconds - free.notes[0]!.startSeconds;
    expect(opened.sustainRanges![0]!.endSeconds).toBeCloseTo(2 + moved);
    expectWhole(opened.musicXml!);
  });
});
