import { describe, expect, it } from "vitest";
import { KeyLights } from "../components/PianoKeyboard/keyLights";

const on = { color: "#ff0000", kind: "on" } as const;
const hint = { color: "#ff0000", kind: "hint" } as const;
const lit = (...keys: number[]) => new Map(keys.map((k) => [k, on]));

describe("how a played key moves and glows", () => {
  const look = (k: KeyLights, now: number, midi = 60) => new Map(k.looks(now)).get(midi);

  it("goes down and lights up in a moment, and stays", () => {
    const k = new KeyLights();
    k.update(lit(60), 0);
    expect(look(k, 0)).toMatchObject({ lit: 0, travel: 0 });
    expect(look(k, 30)!.travel).toBeCloseTo(0.5);
    expect(look(k, 5000)).toMatchObject({ lit: 1, travel: 1 });
    expect(look(k, 5000)!.flash).toBeCloseTo(0);
  });

  it("comes up and fades when it's let go, then rests", () => {
    const k = new KeyLights();
    k.update(lit(60), 0);
    k.update(lit(), 1000);
    expect(look(k, 1000)).toMatchObject({ lit: 1, travel: 1 });
    expect(look(k, 1110)!.lit).toBeCloseTo(1 / Math.E);
    expect(look(k, 1110)!.travel).toBeLessThan(0.05);
    expect(look(k, 1700)).toBeUndefined();
  });

  it("goes back from where it is when it's let go halfway", () => {
    const k = new KeyLights();
    k.update(lit(60), 0);
    k.update(lit(), 30);
    expect(look(k, 30)!.travel).toBeCloseTo(0.5);
    const coming = look(k, 50)!.travel;
    expect(coming).toBeLessThan(0.5);
    k.update(lit(60), 50); // ... and pressed again on the way
    expect(look(k, 50)!.travel).toBeCloseTo(coming);
  });

  it("flashes again when a lit key is struck again, and only then", () => {
    const k = new KeyLights();
    k.update(lit(60), 0);
    k.update(lit(60, 64), 1000);
    expect(look(k, 1000)!.age).toBe(1000);
    k.strike(60);
    k.update(lit(60, 64), 2000);
    expect(look(k, 2000)).toMatchObject({ age: 0, lit: 1 });
    expect(look(k, 2000, 64)!.age).toBe(1000);
  });

  it("shows a hint at once, without moving the key", () => {
    const k = new KeyLights();
    k.update(new Map([[60, hint]]), 0);
    expect(look(k, 0)).toMatchObject({ lit: 1, travel: 0, flash: 0 });
    k.update(lit(), 10);
    expect(look(k, 10)).toBeUndefined();
  });

  it("asks for frames only while something changes", () => {
    const k = new KeyLights();
    expect(k.moving(0)).toBe(false);
    k.update(lit(60), 0);
    expect(k.moving(100)).toBe(true);
    expect(k.moving(5000)).toBe(false); // held
    k.update(lit(), 6000);
    expect(k.moving(6100)).toBe(true);
    expect([...k.looks(7000)]).toEqual([]);
    expect(k.moving(7000)).toBe(false);
  });
});
