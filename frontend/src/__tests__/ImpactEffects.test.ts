import { describe, expect, it } from "vitest";
import { burst, glowLevel, moteAt, speck } from "../components/FallingNotes/impactEffects";

describe("the light where a note lands", () => {
  it("comes on without a jump, settles while held and fades once let go", () => {
    expect(glowLevel(0, null)).toBe(0);
    expect(glowLevel(70, null)).toBeCloseTo(1);
    expect(glowLevel(3000, null)).toBeCloseTo(0.4, 2);
    expect(glowLevel(3000, 0)).toBeCloseTo(glowLevel(3000, null));
    expect(glowLevel(4000, 1000)).toBeLessThan(0.01);
  });

  it("never changes by much from one frame to the next", () => {
    for (let t = 0; t < 1500; t += 16) {
      const at = (ms: number) => glowLevel(ms, ms < 400 ? null : ms - 400);
      expect(Math.abs(at(t + 16) - at(t))).toBeLessThan(0.36);
    }
  });
});

describe("motes", () => {
  it("start and end invisible, and slow down on the way", () => {
    for (const mote of [...burst(100, 200, 22, 0), speck(100, 50, 22, 0)]) {
      expect(moteAt(mote, 0).alpha).toBe(0);
      expect(moteAt(mote, mote.life).alpha).toBeCloseTo(0);
      expect(moteAt(mote, mote.life / 4).alpha).toBeGreaterThan(0.2);
      const x = (age: number) => moteAt(mote, age).x;
      expect(Math.abs(x(200) - x(100))).toBeLessThan(Math.abs(x(100) - x(0)));
    }
  });

  it("are thrown to both sides alike", () => {
    const sides = burst(100, 200, 22, 0).map((m) => Math.sign(m.vx));
    expect(sides.reduce((a, b) => a + b, 0)).toBe(0);
  });
});
