import { describe, expect, it } from "vitest";
import { nextSurprise, REST, SURPRISES, tempoAt, type Pose } from "../components/Bach/poses";

describe("Bach's surprises", () => {
  it("never repeat one of the last few", () => {
    const seen: Pose[] = [];
    for (let i = 0; i < 300; i++) {
      const next = nextSurprise(seen);
      expect(seen.slice(-REST)).not.toContain(next);
      seen.push(next);
    }
    expect(new Set(seen).size).toBe(SURPRISES.length);
  });

  it("leave the conducting for the music", () => {
    expect(SURPRISES).not.toContain("conduct");
    expect(SURPRISES).not.toContain("ready");
  });
});

describe("tempoAt", () => {
  // Two bars of 4 beats at 120 (4 s), then 60
  const map = [
    { tick: 0, bpm: 120 },
    { tick: 8 * 480, bpm: 60 },
  ];
  it("follows the tempo changes of the piece", () => {
    expect(tempoAt(0, map, 480)).toBe(120);
    expect(tempoAt(3.9, map, 480)).toBe(120);
    expect(tempoAt(4, map, 480)).toBe(60);
    expect(tempoAt(60, map, 480)).toBe(60);
  });
  it("has a usual tempo for a piece without one", () => {
    expect(tempoAt(5, [], 480)).toBe(120);
  });
});
