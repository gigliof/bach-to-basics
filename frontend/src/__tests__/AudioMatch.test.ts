import { describe, expect, it } from "vitest";
import { videoTimeAt } from "../engine/VideoSound";
import { matchBars, type MatchNote } from "../utils/audioMatch";
import { scoreDocument } from "../utils/scoreDocument";
import { playedBars } from "../utils/videoSync";
import DEMO from "../../public/demo.musicxml?raw";

const RATE = 8000;
const demo = scoreDocument({ id: "d", title: "Minuet", keySignature: null, xml: DEMO });
const notes: MatchNote[] = demo.notes.map((n) => ({
  midi: n.midi,
  start: n.startSeconds,
  end: n.endSeconds,
}));
const bars = playedBars(demo);
const seconds = demo.totalDuration;

/** The piece as someone might play it: `when` a moment of the score is heard */
function played(when: (s: number) => number, only = (_: MatchNote) => true, up = 0): Float32Array {
  const heard = notes.filter(only);
  const out = new Float32Array(Math.ceil((when(heard[heard.length - 1]!.end) + 1.5) * RATE));
  for (const { midi, start, end } of heard) {
    const from = Math.round(when(start) * RATE);
    const length = Math.round((when(end) - when(start) + 0.2) * RATE);
    const step = (2 * Math.PI * 440 * 2 ** ((midi + up - 69) / 12)) / RATE;
    for (let i = 0; i < length && from + i < out.length; i++) {
      const fade = Math.exp((-3 * i) / RATE) * Math.min(1, i / 40, (length - i) / 400);
      out[from + i]! +=
        0.1 *
        fade *
        (Math.sin(step * i) + 0.5 * Math.sin(2 * step * i) + 0.25 * Math.sin(3 * step * i));
    }
  }
  return out;
}

const match = (sound: Float32Array) => matchBars(sound, RATE, notes, bars, seconds);
/** Slower than written, and never steady */
const freely = (s: number) => 2 + 1.2 * s + 0.4 * Math.sin(s / 3);
const worst = (times: number[], when: (s: number) => number, from = 0) =>
  Math.max(...times.slice(from).map((t, i) => Math.abs(t - when(bars[from + i]!.start))));

describe("the bars of a recording", () => {
  it("are found, however freely it's played", { timeout: 60_000 }, () => {
    const { times, fits, skipped } = match(played(freely));
    expect(times).toHaveLength(bars.length);
    expect(worst(times, freely)).toBeLessThan(0.1);
    expect(fits).toBe(true);
    expect(skipped).toBe(0);
  });

  it("leave out a repeat that isn't taken", { timeout: 60_000 }, () => {
    const back = bars[16]!.start;
    const once = (s: number) => freely(s) - (freely(back) - freely(0));
    const { times, skipped } = match(played(once, (n) => n.start >= back - 0.01));
    expect(skipped).toBe(16);
    expect(times).toHaveLength(bars.length);
    expect(worst(times, once, 16)).toBeLessThan(0.1);
  });

  it("stop where the recording does", { timeout: 60_000 }, () => {
    const { times, skipped } = match(played(freely, (n) => n.end <= bars[40]!.start + 0.01));
    expect(skipped).toBe(0);
    expect(Math.abs(times.length - 40)).toBeLessThanOrEqual(1);
    expect(worst(times.slice(0, 40), freely)).toBeLessThan(0.1);
  });

  it("are found on an instrument tuned a semitone lower", { timeout: 60_000 }, () => {
    const { times, fits } = match(played(freely, undefined, -1));
    expect(fits).toBe(true);
    expect(worst(times, freely)).toBeLessThan(0.1);
  });

  it("aren't trusted in another piece", { timeout: 60_000 }, () => {
    const other = notes.map((n, i) => ({ ...n, midi: 48 + ((i * 7 + (i >> 2) * 5) % 25) }));
    expect(matchBars(played(freely), RATE, other, bars, seconds).fits).toBe(false);
  });
});

describe("the video's time in what was heard", () => {
  // Blocks of 0.1 s; the video starts at 5 s and stops for an advert after 3 s
  const marks = Array.from({ length: 60 }, (_, i) => ({
    sound: i / 10,
    video: 5.1 + i / 10 + (i % 2 ? 0.03 : -0.03) + (i >= 30 ? 2 : 0),
  }));

  it("evens out what each report is off by", () => {
    expect(videoTimeAt(marks, 1.5, 0.1)).toBeCloseTo(6.5, 1);
  });

  it("goes along with a jump", () => {
    expect(videoTimeAt(marks, 2.85, 0.1)).toBeCloseTo(7.85, 1);
    expect(videoTimeAt(marks, 3.15, 0.1)).toBeCloseTo(10.15, 1);
  });
});
