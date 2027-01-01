import { describe, expect, it } from "vitest";
import DEMO from "../../public/demo.musicxml?raw";
import { hearRhythm, keyOf, type HeardNote } from "../utils/heardRhythm";
import { heardScore, withoutGhosts } from "../utils/heardScore";
import { playScore } from "../utils/scoreDocument";
import { fixScore } from "../utils/scoreFix";
import { readScore } from "../utils/scoreXml";
import { docTickToSeconds, mainTempo } from "../utils/sheetEditing";
import { load } from "./scoreFixtures";

/** The same uneven playing every time */
function unevenly(notes: { midi: number; startSeconds: number; endSeconds: number }[]) {
  let seed = 4211;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  // The speed drifts by some 10%, and each note is up to 15 ms off
  const at = (t: number) => 0.6 + t * 1.1 + 0.35 * Math.sin(t / 3.5);
  return notes
    .map((n): HeardNote => {
      const start = at(n.startSeconds) + random() * 0.03;
      const end = Math.max(start + 0.08, at(n.endSeconds) - 0.03);
      return { midi: n.midi, start, end, velocity: 80 + Math.round(random() * 20) };
    })
    .sort((a, b) => a.start - b.start);
}

/** `beats`: [midi, beat, beats long], at 100 a minute */
const steady = (beats: [number, number, number][]) =>
  unevenly(
    beats.map(([midi, from, long]) => ({
      midi,
      startSeconds: from * 0.6,
      endSeconds: (from + long) * 0.6,
    }))
  );

const demo = playScore("demo", "Demo", DEMO);
const recording = unevenly(demo.notes);

describe("hearRhythm", () => {
  it("finds the beat of an uneven performance", () => {
    const rhythm = hearRhythm(recording)!;
    expect(rhythm).toMatchObject({ perBar: 3, compound: false, pickup: 0 });
    const lengths = rhythm.beats.slice(1).map((b, i) => b - rhythm.beats[i]!);
    expect(Math.min(...lengths)).toBeGreaterThan(0.4);
    expect(Math.max(...lengths)).toBeLessThan(0.8);
  });

  it("finds the metre from the start, whatever a free ending does", () => {
    // Four in a bar, with the harmony changing on the first; then a long ending in three
    const bar = (from: number, beats: number, root: number): [number, number, number][] => [
      [root, from, beats],
      ...Array.from({ length: beats * 2 }, (_, i): [number, number, number] => [
        root + [24, 28, 31, 28][i % 4]!,
        from + i / 2,
        0.5,
      ]),
    ];
    const lengths = [...Array<number>(32).fill(4), ...Array<number>(80).fill(3)];
    let at = 0;
    const notes = lengths.flatMap((beats, i) => {
      const from = at;
      at += beats;
      return bar(from, beats, [36, 41, 43, 38][i % 4]!);
    });
    expect(hearRhythm(steady(notes))).toMatchObject({ perBar: 4, compound: false, pickup: 0 });
  });

  it("gives up on too little to go by", () => {
    expect(hearRhythm([])).toBeNull();
    expect(hearRhythm(recording.slice(0, 4))).toBeNull();
    expect(heardScore("x", "x", [])).toBeNull();
  });
});

describe("keyOf", () => {
  it("finds the key", () => {
    expect(keyOf(recording)).toEqual({ fifths: 1, key: { key: "G", scale: "major" } });
    const minor = [57, 60, 64, 62, 59, 56, 57, 64, 60, 57].map((m, i) => [m, i, 1] as const);
    expect(keyOf(steady(minor.map((n) => [...n]))).key).toEqual({ key: "A", scale: "minor" });
  });
});

describe("heardScore", () => {
  const doc = heardScore("x", "A recording", recording)!;

  it("writes bars that add up, with every note", () => {
    const score = load(doc.musicXml!);
    // alphaTab keeps its words together with a no-break space
    expect(score.title.replace(/\s/g, " ")).toBe("A recording");
    for (const track of score.tracks)
      for (const staff of track.staves)
        for (const bar of staff.bars)
          for (const voice of bar.voices) {
            if (voice.isEmpty) continue;
            const length = voice.beats.reduce((sum, b) => sum + b.playbackDuration, 0);
            expect(Math.abs(length - bar.masterBar.calculateDuration())).toBeLessThan(3);
          }
    expect(doc.notes).toHaveLength(recording.length);
    expect(doc.timeSignatures[0]).toMatchObject({ numerator: 3, denominator: 4 });
    expect(doc.keySignature).toEqual({ key: "G", scale: "major" });
  });

  it("keeps the player's timing, with the sheet beside it", () => {
    const zero = recording.at(-1)!.start - doc.notes.at(-1)!.startSeconds;
    doc.notes.slice(4).forEach((n) => {
      expect(recording.some((r) => Math.abs(r.start - zero - n.startSeconds) < 1e-6)).toBe(true);
      const written = docTickToSeconds(n.startTick, doc.tempoMap, doc.ppq);
      expect(Math.abs(written - n.startSeconds)).toBeLessThan(0.08);
    });
  });

  it("knows most of the hands", () => {
    const right = (d: typeof doc) => d.notes.filter((n) => n.hand === "right").length;
    expect(Math.abs(right(doc) - right(demo)) / doc.notes.length).toBeLessThan(0.15);
  });

  it("can be fixed like any score, and the rest stays as played", () => {
    const first = readScore(doc.musicXml!).notes.findIndex((n) => n.pitch);
    const fixed = fixScore(doc, first, { kind: "hand" });
    if ("why" in fixed) throw new Error(fixed.why);
    const played = (d: typeof doc) =>
      d.notes.map((n) => `${n.midi} ${n.startSeconds.toFixed(2)}`).sort();
    expect(played(fixed.doc)).toEqual(played(doc));
    expect(fixed.doc.notes.map((n) => n.hand)).not.toEqual(doc.notes.map((n) => n.hand));
  });

  it("writes triplets", () => {
    const bars = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((b): [number, number, number][] => [
      [48, b * 4, 2],
      [43, b * 4 + 2, 2],
      ...[0, 1, 2, 3].map((i): [number, number, number] => [72 + i, b * 4 + i, 1]),
      ...(b % 2 ? [1 / 3, 2 / 3].map((t): [number, number, number] => [76, b * 4 + t, 1 / 3]) : []),
    ]);
    expect(heardScore("x", "x", steady(bars))!.musicXml).toContain(
      "<actual-notes>3</actual-notes>"
    );
  });

  it("leaves out soft overtones taken for notes", () => {
    const ghosts = recording
      .filter((_, i) => i % 6 === 0)
      .map((n) => ({ ...n, midi: n.midi + 12, start: n.start + 0.02, velocity: 30 }));
    expect(heardScore("x", "x", [...recording, ...ghosts])!.notes).toHaveLength(recording.length);
  });

  it("lets a key go on that only seems struck again under its octave", () => {
    const note = (midi: number, start: number, end: number, velocity: number) => ({
      midi,
      start,
      end,
      velocity,
    });
    const kept = withoutGhosts([
      note(48, 0, 1, 90),
      note(48, 1, 2, 60),
      note(60, 1, 2, 80),
      // Octaves that are played
      note(48, 3, 3.5, 70),
      note(60, 3, 3.5, 80),
      note(48, 3.5, 4, 70),
      note(60, 3.5, 4, 80),
    ]);
    expect(kept.map((n) => [n.midi, n.start, n.end])).toEqual([
      [48, 0, 2],
      [60, 1, 2],
      [48, 3, 3.5],
      [60, 3, 3.5],
      [48, 3.5, 4],
      [60, 3.5, 4],
    ]);
  });
});

describe("mainTempo", () => {
  it("is the first tempo, or the usual one of a performance", () => {
    expect(mainTempo([], 480)).toBeUndefined();
    expect(
      mainTempo(
        [
          { tick: 0, bpm: 90 },
          { tick: 9600, bpm: 120 },
        ],
        480
      )
    ).toBe(90);
    const beats = [80, 100, 101, 99, 100, 100, 102, 98, 100].map((bpm, i) => ({
      tick: i * 480,
      bpm,
    }));
    expect(mainTempo(beats, 480)).toBe(100);
    const twice = beats.map((t) => ({ tick: t.tick * 2, bpm: t.bpm * 2 }));
    expect(mainTempo(twice, 480)).toBe(200);
  });
});
