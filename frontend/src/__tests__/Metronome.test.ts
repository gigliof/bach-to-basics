import { describe, expect, it } from "vitest";
import { countInAt, metronomeClicks } from "../utils/metronome";

const piece = (
  meters: [number, number, number][],
  tempos: [number, number][] = [[0, 120]],
  totalDuration = 100
) => ({
  timeSignatures: meters.map(([tick, numerator, denominator]) => ({
    tick,
    numerator,
    denominator,
  })),
  tempoMap: tempos.map(([tick, bpm]) => ({ tick, bpm })),
  ppq: 480,
  totalDuration,
});
const first = (p: ReturnType<typeof piece>, n: number) =>
  metronomeClicks(p)
    .slice(0, n)
    .map((c) => `${+c.at.toFixed(3)}${c.accent ? "!" : ""}`)
    .join(" ");

describe("metronome", () => {
  it("clicks on every beat and accents the first of the bar", () => {
    expect(first(piece([[0, 3, 4]]), 5)).toBe("0! 0.5 1 1.5! 2");
  });

  it("follows a change of tempo", () => {
    // Two beats at 120, then 60
    expect(
      first(
        piece(
          [[0, 4, 4]],
          [
            [0, 120],
            [960, 60],
          ]
        ),
        6
      )
    ).toBe("0! 0.5 1 2 3! 4");
  });

  it("follows a change of time signature", () => {
    expect(
      first(
        piece([
          [0, 4, 4],
          [1920, 3, 4],
        ]),
        9
      )
    ).toBe("0! 0.5 1 1.5 2! 2.5 3 3.5! 4");
  });

  it("counts 6/8 in two and 3/8 in three", () => {
    expect(first(piece([[0, 6, 8]]), 4)).toBe("0! 0.75 1.5! 2.25");
    expect(first(piece([[0, 3, 8]]), 4)).toBe("0! 0.25 0.5 0.75!");
  });

  it("doesn't accent an upbeat", () => {
    expect(
      first(
        piece([
          [0, 3, 4],
          [480, 3, 4],
        ]),
        5
      )
    ).toBe("0 0.5! 1 1.5 2!");
    // Half a beat before the bar: no click of its own
    expect(
      first(
        piece([
          [0, 4, 4],
          [240, 4, 4],
        ]),
        2
      )
    ).toBe("0.25! 0.75");
  });

  it("stops at the end of the piece", () => {
    expect(metronomeClicks(piece([[0, 4, 4]], [[0, 120]], 2))).toHaveLength(5);
  });

  it("counts in with the time and tempo of where it starts", () => {
    const p = piece(
      [
        [0, 4, 4],
        [1920, 6, 8],
      ],
      [
        [0, 120],
        [1920, 60],
      ]
    );
    expect(countInAt(p, 0)).toEqual({ beats: 4, seconds: 0.5 });
    expect(countInAt(p, 2)).toEqual({ beats: 2, seconds: 1.5 });
  });
});
