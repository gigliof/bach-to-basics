import { describe, expect, it } from "vitest";
import { keyboardHeightFor } from "../utils/keyboardSize";

describe("keyboardHeightFor", () => {
  it("keeps the laptop height on wide screens", () => {
    expect(keyboardHeightFor(1440)).toBe(160);
    expect(keyboardHeightFor(1300)).toBe(160);
  });

  it("gets shorter on narrower screens, keeping real key proportions", () => {
    expect(keyboardHeightFor(1024)).toBe(126); // iPad portrait (large)
    expect(keyboardHeightFor(834)).toBe(103); // iPad portrait (11")
    // white key ~6.4x as long as it is wide
    expect(keyboardHeightFor(1024) / (1024 / 52)).toBeCloseTo(6.4, 1);
  });

  it("never gets shorter than 96 px", () => {
    expect(keyboardHeightFor(390)).toBe(96);
    expect(keyboardHeightFor(0)).toBe(96);
  });
});
