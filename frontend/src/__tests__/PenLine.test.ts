import { describe, expect, it } from "vitest";
import { penLine, type Point } from "../components/Bach/penLine";

const straight: Point[] = Array.from({ length: 41 }, (_, i) => [i, 0]);
const ring: Point[] = Array.from({ length: 61 }, (_, i) => {
  const a = (i / 60) * Math.PI * 2;
  return [10 * Math.cos(a), 10 * Math.sin(a)];
});
const points = (d: string): Point[] =>
  d
    .slice(1, -1)
    .split("L")
    .map((p) => p.split(" ").map(Number) as Point);

/** How wide the ink is at each point of the line */
function widths(d: string): number[] {
  const all = points(d);
  const half = all.length / 2;
  return all.slice(0, half).map(([x, y], i) => {
    const [u, v] = all[all.length - 1 - i]!;
    return Math.hypot(x - u, y - v);
  });
}

describe("penLine", () => {
  it("draws the same line the same way each time", () => {
    expect(penLine(straight, false, 2)).toBe(penLine(straight, false, 2));
  });

  it("presses more and less, and thins at both ends", () => {
    const w = widths(penLine(straight, false, 2));
    const middle = w.slice(8, -8);
    expect(Math.max(...middle) - Math.min(...middle)).toBeGreaterThan(0.2);
    expect(Math.min(...middle)).toBeGreaterThan(1);
    expect(Math.max(...middle)).toBeLessThan(3.2);
    expect(w[0]).toBeLessThan(1);
    expect(w[w.length - 1]).toBeLessThan(1);
  });

  it("stays close to the line it means to draw", () => {
    for (const [, y] of points(penLine(straight, false, 2))) expect(Math.abs(y)).toBeLessThan(2.1);
    for (const [x, y] of points(penLine(ring, true, 2)))
      expect(Math.abs(Math.hypot(x, y) - 10)).toBeLessThan(2.6);
  });

  it("goes around a shape and on past its start", () => {
    expect(points(penLine(ring, true, 2)).length / 2).toBeGreaterThan(ring.length);
  });
});
