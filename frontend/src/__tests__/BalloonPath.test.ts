import { describe, expect, it } from "vitest";
import { balloonPaths } from "../components/Bach/balloonPath";

const points = (path: string) =>
  path
    .slice(1, -1)
    .split("L")
    .map((p) => p.split(" ").map(Number));

describe("balloonPaths", () => {
  it("goes around the whole box", () => {
    for (const tail of ["left", "up"] as const)
      for (const [w, h] of [
        [470, 260],
        [300, 330],
      ]) {
        const paper = points(balloonPaths(w!, h!, tail).paper);
        const xs = paper.map(([x]) => x!);
        const ys = paper.map(([, y]) => y!);
        expect(Math.min(...xs)).toBeLessThan(0);
        expect(Math.max(...xs)).toBeGreaterThan(w!);
        expect(Math.min(...ys)).toBeLessThan(0);
        expect(Math.max(...ys)).toBeGreaterThan(h!);
      }
  });

  it("points its tail at Bach: to the left, or up where he's above", () => {
    const left = points(balloonPaths(470, 260, "left").paper);
    expect(Math.min(...left.map(([x]) => x!))).toBeLessThan(-50);
    const up = points(balloonPaths(300, 330, "up").paper);
    expect(Math.min(...up.map(([, y]) => y!))).toBeLessThan(-30);
  });

  it("is the same each time it's drawn", () => {
    expect(balloonPaths(470, 260, "left")).toEqual(balloonPaths(470, 260, "left"));
  });
});
