import { describe, expect, it } from "vitest";
import { Midi } from "@tonejs/midi";
import type { NoteEvent } from "@bach-to-basics/shared";
import {
  DEFAULT_EASIER,
  barsAndBeats,
  buildEasierMidi,
  easierLevel,
  simplifyNotes,
  tickToSeconds,
  type EasierOptions,
} from "../utils/easier";

const PPQ = 480;
const Q = PPQ; // a quarter note
let id = 0;
const n = (midi: number, tick: number, dur: number, hand: NoteEvent["hand"]): NoteEvent => ({
  id: `n${id++}`,
  midi,
  pitch: "",
  startTick: tick,
  durationTick: dur,
  startSeconds: tick / Q / 2,
  endSeconds: (tick + dur) / Q / 2,
  hand,
  finger: null,
  velocity: 80,
  channel: 0,
});
const doc = (notes: NoteEvent[], timeSignatures = [{ tick: 0, numerator: 4, denominator: 4 }]) => ({
  notes,
  ppq: PPQ,
  timeSignatures,
  tempoMap: [{ tick: 0, bpm: 120 }],
  keySignature: { key: "G", scale: "major" as const },
});
const opts = (o: Partial<EasierOptions>): EasierOptions => ({ ...DEFAULT_EASIER, ...o });
const of = (notes: ReturnType<typeof simplifyNotes>, hand: "left" | "right") =>
  notes.filter((x) => x.hand === hand).map((x) => [x.midi, x.tick, x.durationTick]);

describe("bars and beats", () => {
  it("follows the time signatures, with dotted beats in 6/8", () => {
    expect(barsAndBeats(doc([]), 8 * Q)).toEqual({
      bars: [0, 4 * Q],
      beats: [0, Q, 2 * Q, 3 * Q, 4 * Q, 5 * Q, 6 * Q, 7 * Q],
      halves: Array.from({ length: 16 }, (_, i) => (i * Q) / 2),
    });
    const sixEight = barsAndBeats(doc([], [{ tick: 0, numerator: 6, denominator: 8 }]), 6 * Q);
    expect(sixEight.bars).toEqual([0, 3 * Q]);
    expect(sixEight.beats).toEqual([0, 1.5 * Q, 3 * Q, 4.5 * Q]);
    expect(sixEight.halves).toHaveLength(12); // eighths
  });
});

describe("the right hand", () => {
  it("keeps the melody: the top note of each chord, one line", () => {
    const d = doc([
      n(72, 0, 2 * Q, "right"),
      n(67, 0, 2 * Q, "right"),
      n(64, 0, 2 * Q, "right"),
      n(74, Q, Q, "right"),
    ]);
    expect(of(simplifyNotes(d, opts({ left: "none" })), "right")).toEqual([
      [72, 0, Q], // cut where the next note starts
      [74, Q, Q],
    ]);
  });

  it("leaves out ornaments, or keeps them", () => {
    const d = doc([n(72, 0, 30, "right"), n(74, 30, Q, "right")]);
    // (30 ticks is on the grid's nearest step, a twelfth of a beat: 40)
    expect(of(simplifyNotes(d, opts({ left: "none" })), "right")).toEqual([[74, 40, Q]]);
    expect(
      of(simplifyNotes(d, opts({ left: "none", dropOrnaments: false })), "right")
    ).toHaveLength(2);
  });

  it("as written, small hands close wide chords", () => {
    const d = doc([n(84, 0, Q, "right"), n(72, 0, Q, "right"), n(79, 0, Q, "right")]);
    const small = simplifyNotes(d, opts({ right: "asWritten", left: "none", smallHands: true }));
    expect(of(small, "right").map((x) => x[0])).toEqual([79, 84]);
    expect(of(simplifyNotes(d, opts({ right: "asWritten", left: "none" })), "right")).toHaveLength(
      3
    );
  });
});

describe("the left hand", () => {
  // An Alberti bass: C-G-E-G in eighths, two bars
  const alberti = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((i) =>
    n([48, 55, 52, 55][i % 4]!, (i * Q) / 2, Q / 2, "left")
  );

  it("a bass note on each beat", () => {
    const out = of(simplifyNotes(doc(alberti), opts({ left: "bassBeat" })), "left");
    expect(out).toHaveLength(8);
    expect(out.every(([midi]) => midi === 48 || midi === 52)).toBe(true);
    expect(out.map((x) => x[1])).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((b) => b * Q));
  });

  it("a bass note on each bar, held through it", () => {
    expect(of(simplifyNotes(doc(alberti), opts({ left: "bassBar" })), "left")).toEqual([
      [48, 0, 4 * Q],
      [48, 4 * Q, 4 * Q],
    ]);
  });

  it("a chord on each bar from the notes heard, close above the bass", () => {
    const out = simplifyNotes(doc(alberti), opts({ left: "chordBar" })).filter((x) => x.tick === 0);
    expect(out.map((x) => x.midi).sort()).toEqual([48, 52, 55]); // C E G
  });

  it("small hands: no chord wider than a fifth", () => {
    const wide = [n(36, 0, Q, "left"), n(40, Q, Q, "left"), n(45, 2 * Q, Q, "left")]; // C E A
    const out = simplifyNotes(doc(wide), opts({ left: "chordBar", smallHands: true })).map(
      (x) => x.midi
    );
    expect(Math.max(...out) - Math.min(...out)).toBeLessThanOrEqual(7);
  });

  it("can be left out", () => {
    expect(of(simplifyNotes(doc(alberti), opts({ left: "none" })), "left")).toEqual([]);
  });

  it("splits a file without hands at middle C", () => {
    const out = simplifyNotes(doc([n(72, 0, Q, "unknown"), n(43, 0, Q, "unknown")]), opts({}));
    expect(out.map((x) => [x.midi, x.hand])).toEqual([
      [43, "left"],
      [72, "right"],
    ]);
  });
});

describe("level, seconds and the MIDI file", () => {
  const busy = [
    ...Array.from({ length: 64 }, (_, i) => n(72 + (i % 7), (i * Q) / 4, Q / 4, "right")),
    ...Array.from({ length: 64 }, (_, i) => n(48 + (i % 3) * 4, (i * Q) / 4, Q / 4, "left")),
    ...Array.from({ length: 16 }, (_, i) => n(64, i * Q, Q, "right")),
  ];

  it("turns ticks into seconds along tempo changes", () => {
    const d = {
      ppq: PPQ,
      tempoMap: [
        { tick: 0, bpm: 120 },
        { tick: 4 * Q, bpm: 60 },
      ],
    };
    expect(tickToSeconds(d, 4 * Q)).toBe(2);
    expect(tickToSeconds(d, 5 * Q)).toBe(3);
    // Repeated tempo changes at the same tick
    const twice = {
      ppq: PPQ,
      tempoMap: [
        { tick: 0, bpm: 60 },
        { tick: 0, bpm: 120 },
        { tick: 2 * Q, bpm: 120 },
      ],
    };
    expect(tickToSeconds(twice, 4 * Q)).toBe(2);
  });

  it("makes the piece easier", () => {
    const d = doc(busy);
    const easier = simplifyNotes(d, opts({ left: "bassBar" }));
    expect(easier.length).toBeLessThan(busy.length / 2);
    expect(easierLevel(d, easier)).toBeLessThanOrEqual(
      easierLevel(
        d,
        simplifyNotes(d, opts({ right: "asWritten", left: "asWritten", dropOrnaments: false }))
      )
    );
  });

  it("writes a MIDI file with both hands, the tempo, metre and key", () => {
    const d = doc(busy);
    const notes = simplifyNotes(d, opts({}));
    const midi = new Midi(buildEasierMidi(d, notes, "Test (easier)"));
    expect(midi.header.ppq).toBe(PPQ);
    expect(midi.header.name).toBe("Test (easier)");
    expect(Math.round(midi.header.tempos[0]!.bpm)).toBe(120);
    expect(midi.header.timeSignatures[0]!.timeSignature).toEqual([4, 4]);
    expect(midi.header.keySignatures[0]).toMatchObject({ key: "G", scale: "major" });
    const minor = new Midi(
      buildEasierMidi({ ...d, keySignature: { key: "D", scale: "minor" } }, notes, "x")
    );
    expect(minor.header.keySignatures[0]).toMatchObject({ key: "F", scale: "minor" });
    expect(midi.tracks.map((t) => t.name)).toEqual(["Right hand", "Left hand"]);
    expect(midi.tracks[0]!.notes.length + midi.tracks[1]!.notes.length).toBe(notes.length);
    expect(midi.tracks[0]!.notes[0]!.ticks).toBe(notes.find((x) => x.hand === "right")!.tick);
  });
});

describe("minor keys from a MIDI file", () => {
  it("are named by their own tonic, not the relative major", async () => {
    const { minorTonicFromMajorName } = await import("../utils/keyNames");
    expect(minorTonicFromMajorName("F")).toBe("D");
    expect(minorTonicFromMajorName("C")).toBe("A");
    expect(minorTonicFromMajorName("Gb")).toBe("Eb");
    expect(minorTonicFromMajorName("A")).toBe("F#");
    expect(minorTonicFromMajorName("?")).toBe("?");
  });
});

describe("timing and rhythm", () => {
  it("puts notes played a little early or late on the grid", () => {
    // A chord played in a little ragged (8 ticks apart) and a late note
    const d = doc([n(76, 10, Q - 10, "right"), n(72, 18, Q, "right"), n(74, Q + 15, Q, "right")]);
    expect(of(simplifyNotes(d, opts({ left: "none" })), "right")).toEqual([
      [76, 0, Q],
      [74, Q, Q],
    ]);
  });

  it("simpler rhythm: one right-hand note per beat, held", () => {
    const run = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => n(72 + i, (i * Q) / 4, Q / 4, "right"));
    const out = of(simplifyNotes(doc(run), opts({ left: "none", simpleRhythm: true })), "right");
    expect(out).toEqual([
      [72, 0, Q],
      [76, Q, Q],
    ]);
  });

  it("simpler rhythm keeps written chords whole, one per beat", () => {
    const chords = [
      n(72, 0, Q / 2, "right"),
      n(76, 0, Q / 2, "right"),
      n(74, Q / 2, Q / 2, "right"),
    ];
    const out = simplifyNotes(
      doc(chords),
      opts({ right: "asWritten", left: "none", simpleRhythm: true })
    );
    expect(out.map((x) => [x.midi, x.tick, x.durationTick])).toEqual([
      [72, 0, Q],
      [76, 0, Q],
    ]);
  });
});
