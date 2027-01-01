import { describe, expect, it } from "vitest";
import { Midi } from "@tonejs/midi";
import { transposeMidiFile, transposedFileSuffix } from "../utils/exportTranspose";
import { normalizePeak } from "../utils/audioLevel";

/** A two-track file: piano notes + pedal on channel 1, a drum on channel 10, G major */
function makeMidi(): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(100);
  midi.header.keySignatures.push({ key: "G", scale: "major", ticks: 0 });
  midi.header.name = "Test";
  const piano = midi.addTrack();
  piano.channel = 0;
  piano.name = "Piano";
  for (const [i, m] of [55, 67, 66, 127].entries())
    piano.addNote({ midi: m, ticks: i * 480, durationTicks: 480, velocity: 0.7 });
  piano.addCC({ number: 64, value: 1, ticks: 0 });
  const drums = midi.addTrack();
  drums.channel = 9;
  drums.addNote({ midi: 36, ticks: 0, durationTicks: 240 });
  const bytes = midi.toArray();
  // @tonejs/midi writes a non-standard key byte (it reads standard ones fine):
  // put the real one in, 1 sharp for G major
  const at = bytes.findIndex((b, i) => b === 0xff && bytes[i + 1] === 0x59);
  bytes[at + 3] = 1;
  return bytes;
}

describe("transposeMidiFile", () => {
  it("moves every note and the key signature, and keeps the rest", () => {
    const before = new Midi(makeMidi());
    const after = new Midi(transposeMidiFile(makeMidi(), 2, false));
    expect(after.tracks[0]!.notes.map((n) => n.midi)).toEqual([57, 69, 68, 127]); // 127 stays at the top
    expect(after.tracks[0]!.notes.map((n) => n.ticks)).toEqual(
      before.tracks[0]!.notes.map((n) => n.ticks)
    );
    expect(after.header.keySignatures[0]).toMatchObject({ key: "A", scale: "major" });
    expect(after.header.tempos[0]!.bpm).toBeCloseTo(100);
    expect(after.tracks[0]!.name).toBe("Piano");
    expect(after.tracks[0]!.controlChanges[64]?.[0]?.value).toBe(1);
    expect(after.tracks[1]!.notes[0]!.midi).toBe(36); // drums untouched
  });

  it("goes down, picks the key with the fewest accidentals, and follows the flats setting", () => {
    const down = new Midi(transposeMidiFile(makeMidi(), -3, false)); // G -> E
    expect(down.tracks[0]!.notes[0]!.midi).toBe(52);
    expect(down.header.keySignatures[0]!.key).toBe("E");
    const sharp = new Midi(transposeMidiFile(makeMidi(), -1, false)); // G -> F#
    const flat = new Midi(transposeMidiFile(makeMidi(), -1, true)); // G -> Gb
    expect(sharp.header.keySignatures[0]!.key).toBe("F#");
    expect(flat.header.keySignatures[0]!.key).toBe("Gb");
  });

  it("handles running status", () => {
    // MThd + one track: note on C4, then (running status) E4, then both off
    const track = [
      0x00, 0x90, 60, 100, 0x00, 64, 100, 0x60, 0x80, 60, 0, 0x00, 64, 0, 0x00, 0xff, 0x2f, 0x00,
    ];
    const file = new Uint8Array([
      ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96],
      ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length],
      ...track,
    ]);
    const out = new Midi(transposeMidiFile(file, 5, false));
    expect(out.tracks[0]!.notes.map((n) => n.midi)).toEqual([65, 69]);
  });

  it("returns an unchanged copy at 0", () => {
    const src = makeMidi();
    const out = transposeMidiFile(src, 0, false);
    expect(out).not.toBe(src);
    expect([...out]).toEqual([...src]);
  });
});

describe("transposedFileSuffix", () => {
  it("names the new key, or the semitones when the key is unknown", () => {
    expect(transposedFileSuffix({ key: "G", scale: "major" }, 2, false)).toBe(" (A major)");
    expect(transposedFileSuffix({ key: "E", scale: "minor" }, -1, false)).toBe(" (Eb minor)");
    expect(transposedFileSuffix(null, 3, false)).toBe(" (+3)");
    expect(transposedFileSuffix(null, -2, false)).toBe(" (-2)");
    expect(transposedFileSuffix({ key: "G", scale: "major" }, 0, false)).toBe("");
  });
});

describe("normalizePeak", () => {
  const dbOf = (x: number) => 20 * Math.log10(x);

  it("brings a clipping render down to -1 dBFS", () => {
    const l = new Float32Array([0, 1.4, -0.7]);
    const r = new Float32Array([0.2, -1.6, 0]);
    normalizePeak([l, r]);
    const peak = Math.max(...[...l, ...r].map(Math.abs));
    expect(dbOf(peak)).toBeCloseTo(-1, 3);
    expect(l[1]! / r[1]!).toBeCloseTo(1.4 / -1.6, 5); // same gain on both channels
  });

  it("brings a quiet render up, but never by more than 20 dB", () => {
    const quiet = new Float32Array([0.25, -0.1]);
    normalizePeak([quiet]);
    expect(dbOf(quiet[0]!)).toBeCloseTo(-1, 3);
    const nearSilent = new Float32Array([0.001]);
    expect(normalizePeak([nearSilent])).toBeCloseTo(10, 5);
  });

  it("leaves silence alone", () => {
    const silent = new Float32Array(4);
    expect(normalizePeak([silent])).toBe(1);
    expect([...silent]).toEqual([0, 0, 0, 0]);
  });
});
