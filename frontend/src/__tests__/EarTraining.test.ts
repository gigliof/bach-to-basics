import { describe, expect, it } from "vitest";
import {
  earKeys,
  judgeTaps,
  nextQuestion,
  onsets,
  tapMessage,
  type EarKind,
  type Rhythm,
} from "../utils/earTraining";

const LEVELS = [0, 1, 2, 3, 4, 5];
const many = (kind: EarKind, level: number) =>
  Array.from({ length: 300 }, () => nextQuestion(kind, level, []));

describe("ear training questions", () => {
  it("stay on the keys drawn, spelt without double sharps or flats", () => {
    for (const kind of ["intervals", "chords", "melodies"] as const)
      for (const level of LEVELS) {
        const [low, high] = earKeys(kind, level);
        for (const { pitches, name } of many(kind, level)) {
          expect(name).not.toBe("");
          for (const p of pitches) {
            expect(p.midi).toBeGreaterThanOrEqual(low);
            expect(p.midi).toBeLessThanOrEqual(high);
            expect(Math.abs(p.alter)).toBeLessThanOrEqual(1);
          }
        }
      }
  });

  it("name intervals as they're written", () => {
    for (const { pitches, name } of many("intervals", 5)) {
      const [a, b] = pitches.map((p) => p.octave * 7 + "CDEFGAB".indexOf(p.step));
      const size = Math.abs(b! - a!) + 1;
      if (name.startsWith("Tritone")) expect(size).toBe(4);
      else if (name.startsWith("Octave")) expect(size).toBe(8);
      else expect(name).toContain(String(size));
    }
  });

  it("start easy: a grade adds inversions, minor keys and longer tunes", () => {
    expect(many("intervals", 0).every((q) => q.pitches[0]!.midi === 60)).toBe(true);
    expect(many("chords", 2).some((q) => q.name.includes("inversion"))).toBe(false);
    expect(many("chords", 3).some((q) => q.name.includes("inversion"))).toBe(true);
    expect(many("melodies", 0).every((q) => q.pitches.length === 3)).toBe(true);
    expect(many("melodies", 5).every((q) => q.pitches.length === 7)).toBe(true);
  });

  it("have no note twice running in a melody: the given one may be played or not", () => {
    for (const level of LEVELS)
      for (const { pitches } of many("melodies", level))
        pitches.slice(1).forEach((p, i) => expect(p.midi).not.toBe(pitches[i]!.midi));
  });

  it("fill their bars, in rhythms that start on a note", () => {
    for (const level of LEVELS)
      for (const { rhythm } of many("rhythms", level)) {
        const { beats, bars, beatsPerBar } = rhythm!;
        expect(beats.reduce((sum, b) => sum + b.length, 0)).toBe(bars * beatsPerBar);
        expect(beats[0]!.rest).toBe(false);
        expect(onsets(rhythm!).length).toBeGreaterThan(2);
        // Nothing is held over the bar line
        for (const b of beats)
          expect(Math.floor(b.at / beatsPerBar)).toBe(
            Math.floor((b.at + b.length - 0.01) / beatsPerBar)
          );
      }
  });

  it("don't come twice in a round while there are others", () => {
    for (const kind of ["intervals", "chords", "melodies", "rhythms"] as const) {
      const asked: string[] = [];
      for (let i = 0; i < 10; i++) {
        const { id } = nextQuestion(kind, 3, asked);
        expect(asked).not.toContain(id);
        asked.push(id);
      }
    }
    // Only four at the start: never the same one twice running
    const asked: string[] = [];
    for (let i = 0; i < 100; i++) asked.push(nextQuestion("intervals", 0, asked).id);
    asked.slice(1).forEach((id, i) => expect(id).not.toBe(asked[i]));
  });
});

describe("a rhythm tapped back", () => {
  const r: Rhythm = {
    beatsPerBar: 4,
    bars: 1,
    beats: [0, 1, 1.5, 2, 3].map((at, i) => ({ at, length: i && i < 3 ? 0.5 : 1, rest: false })),
  };
  // 80 a minute: 750 ms a beat
  const play = (at: number[], beat = 750, delay = 5000) => at.map((b) => delay + b * beat);

  it("is right whenever it starts, a little uneven or slower", () => {
    expect(judgeTaps(r, play([0, 1.05, 1.45, 2.08, 2.95])).right).toBe(true);
    expect(judgeTaps(r, play([0, 1, 1.5, 2, 3], 820)).right).toBe(true);
    expect(judgeTaps(r, play([0, 1, 1.5, 2, 3], 1100)).right).toBe(false);
  });

  it("finds the one note out of time", () => {
    const late = judgeTaps(r, play([0, 1, 1.5, 2.35, 3]));
    expect(late.taps.map((t) => t.off)).toEqual([null, null, null, "late", null]);
    expect(tapMessage(late)).toBe("4 of 5 in time: the 4th was late.");
    // Even the first
    const early = judgeTaps(r, play([-0.4, 1, 1.5, 2, 3]));
    expect(tapMessage(early)).toBe("4 of 5 in time: the 1st was early.");
  });

  it("hears another rhythm with as many notes", () => {
    expect(judgeTaps(r, play([0, 0.5, 1, 2, 3])).right).toBe(false);
  });

  it("counts notes too many or missing", () => {
    expect(tapMessage(judgeTaps(r, play([0, 1, 2, 3])))).toBe("You played 4 notes; it has 5.");
    expect(judgeTaps(r, play([0, 1, 1.5, 2, 2.5, 3])).right).toBe(false);
    expect(tapMessage(judgeTaps(r, play([0])))).toBe("You played 1 note; it has 5.");
  });
});
