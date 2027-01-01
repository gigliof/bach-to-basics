import { describe, expect, it } from "vitest";
import {
  drops,
  GLOW_OUT,
  glowLevel,
  moteAt,
  puffs,
  ripple,
  strokeLength,
} from "../components/FallingNotes/impactEffects";

describe("the strokes around a key", () => {
  it("open, settle shorter while the note is held, and shut once it's let go", () => {
    expect(strokeLength(0, null)).toBe(0);
    expect(strokeLength(150, null)).toBeCloseTo(1);
    expect(strokeLength(3000, null)).toBeCloseTo(0.62, 2);
    expect(strokeLength(3000, 0)).toBeCloseTo(strokeLength(3000, null));
    expect(strokeLength(3160, 160)).toBe(0);
  });

  it("never jump from one frame to the next", () => {
    for (let t = 0; t < 1500; t += 16) {
      const at = (ms: number) => strokeLength(ms, ms < 400 ? null : ms - 400);
      expect(Math.abs(at(t + 16) - at(t))).toBeLessThan(0.36);
    }
  });
});

describe("the glow", () => {
  it("comes up, stays while the note is held, and goes out", () => {
    expect(glowLevel(0, null)).toBe(0);
    expect(glowLevel(5000, null)).toBeCloseTo(0.7);
    expect(glowLevel(5000, GLOW_OUT)).toBe(0);
  });

  it("never jumps, also when the note is let go early", () => {
    for (const held of [110, 400, 2000]) {
      const at = (t: number) => glowLevel(t, t < held ? null : t - held);
      for (let t = 0; t < 2600; t += 16) expect(Math.abs(at(t + 16) - at(t))).toBeLessThan(0.15);
    }
  });
});

describe("drops of ink and puffs", () => {
  it("start and end at nothing, so they never pop in or out", () => {
    for (const mote of [...drops(100, 200, 22, 0), ...puffs(100, 200, 22, 0)]) {
      expect(moteAt(mote, 0).size).toBeCloseTo(0);
      expect(moteAt(mote, mote.life).size).toBeCloseTo(0);
      expect(moteAt(mote, mote.life / 4).size).toBeGreaterThan(mote.size * 0.6);
    }
  });

  it("slow down on the way", () => {
    for (const mote of [...drops(100, 200, 22, 0), ...puffs(100, 200, 22, 0)]) {
      const x = (age: number) => moteAt(mote, age).x;
      expect(Math.abs(x(200) - x(100))).toBeLessThan(Math.abs(x(100) - x(0)));
    }
  });

  it("go to both sides alike", () => {
    for (const thrown of [drops(100, 200, 22, 0), puffs(100, 200, 22, 0)])
      expect(thrown.reduce((sum, m) => sum + Math.sign(m.vx), 0)).toBe(0);
  });

  it("a drop points the way it flies: up at first, then down", () => {
    const [drop] = drops(100, 200, 22, 0);
    expect(Math.sin(moteAt(drop!, 0).angle)).toBeLessThan(0);
    expect(Math.sin(moteAt(drop!, 500).angle)).toBeGreaterThan(0);
  });
});

describe("the ripple", () => {
  it("opens slower and slower, and is gone at the end", () => {
    const ring = ripple(100, 200, 22, 0, 0);
    const size = (age: number) => moteAt(ring, age).size;
    expect(size(200) - size(100)).toBeLessThan(size(100) - size(0));
    expect(moteAt(ring, 0).alpha).toBe(0);
    expect(moteAt(ring, ring.life).alpha).toBe(0);
  });

  it("is fainter among others", () => {
    expect(ripple(0, 0, 22, 0, 12).strength).toBeLessThan(ripple(0, 0, 22, 0, 0).strength! / 2);
  });
});
