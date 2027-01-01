import { describe, expect, it } from "vitest";
import { penOutline, penSeed } from "../components/FallingNotes/penNote";

const SIZES: [number, number][] = [
  [5, 8],
  [12, 8],
  [22, 30],
  [22, 900],
  [60, 120],
];

describe("penOutline", () => {
  it("keeps within a pixel of the note, whatever its size", () => {
    for (const [w, h] of SIZES)
      for (const seed of [0, 7.3, 31]) {
        const { outer } = penOutline(w, h, 7, seed);
        const xs = outer.filter((_, i) => i % 2 === 0);
        const ys = outer.filter((_, i) => i % 2 === 1);
        for (const [found, want] of [
          [Math.min(...xs), 0],
          [Math.max(...xs), w],
          [Math.min(...ys), 0],
          [Math.max(...ys), h],
        ])
          expect(Math.abs(found! - want!)).toBeLessThanOrEqual(1);
      }
  });

  it("leaves room for the colour inside the smallest note", () => {
    const { inner } = penOutline(5, 8, 7, 3);
    const xs = inner.filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2);
  });

  it("stays simple enough for many notes to be drawn at once", () => {
    // Pixi draws shapes of under 400 numbers together
    for (const [w, h] of SIZES) expect(penOutline(w, h, 7, 1).outer.length).toBeLessThan(200);
  });

  it("draws the same note the same way each time", () => {
    expect(penSeed("n12")).toBe(penSeed("n12"));
    expect(penSeed("n12")).not.toBe(penSeed("n13"));
  });
});
