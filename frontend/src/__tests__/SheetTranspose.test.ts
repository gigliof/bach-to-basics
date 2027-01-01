import { describe, expect, it } from "vitest";
import {
  applySheetTranspose,
  transposeKeyName,
  transposeKeySignature,
} from "../utils/sheetTranspose";

describe("transposeKeySignature", () => {
  it("keeps the key when not transposed", () => {
    expect(transposeKeySignature(0, 0, false)).toBe(0);
    expect(transposeKeySignature(-3, 12, false)).toBe(-3);
  });

  it("moves round the circle of fifths", () => {
    expect(transposeKeySignature(0, 2, false)).toBe(2); // C -> D
    expect(transposeKeySignature(0, -2, false)).toBe(-2); // C -> B♭
    expect(transposeKeySignature(0, 7, false)).toBe(1); // C -> G
    expect(transposeKeySignature(0, 5, false)).toBe(-1); // C -> F
    expect(transposeKeySignature(-1, -1, false)).toBe(4); // F -> E
    expect(transposeKeySignature(2, -2, false)).toBe(0); // D -> C
    expect(transposeKeySignature(-3, 1, false)).toBe(4); // E♭ -> E
  });

  it("spells with the fewest accidentals", () => {
    expect(transposeKeySignature(0, 1, false)).toBe(-5); // C -> D♭, not C♯
    expect(transposeKeySignature(0, 3, false)).toBe(-3); // C -> E♭
    expect(transposeKeySignature(0, 4, false)).toBe(4); // C -> E
    expect(transposeKeySignature(7, 0, false)).toBe(7); // C♯ as written stays
  });

  it("lets the flats setting pick F♯ or G♭", () => {
    expect(transposeKeySignature(0, 6, false)).toBe(6);
    expect(transposeKeySignature(0, 6, true)).toBe(-6);
    expect(transposeKeySignature(0, -6, true)).toBe(-6);
  });
});

describe("applySheetTranspose", () => {
  const note = () => ({ accidentalMode: 5 });
  const bar = (keySignature: number) => ({
    keySignature,
    voices: [{ beats: [{ notes: [note()] }] }],
  });
  const score = () => ({
    tracks: [
      { staves: [{ isPercussion: false, displayTranspositionPitch: 0, bars: [bar(0), bar(-1)] }] },
    ],
  });

  it("transposes the drawing and restores the score as written", () => {
    const s = score();
    const staff = s.tracks[0]!.staves[0]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    applySheetTranspose(s as any, 2, false);
    expect(staff.displayTranspositionPitch).toBe(-2);
    expect(staff.bars.map((b) => b.keySignature)).toEqual([2, 1]);
    expect(staff.bars[0]!.voices[0]!.beats[0]!.notes[0]!.accidentalMode).toBe(0);

    // Again from the transposed state: computed from the written key, not stacked
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    applySheetTranspose(s as any, -1, false);
    expect(staff.bars.map((b) => b.keySignature)).toEqual([5, 4]); // C -> B, F -> E

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    applySheetTranspose(s as any, 0, false);
    expect(staff.displayTranspositionPitch).toBe(0);
    expect(staff.bars.map((b) => b.keySignature)).toEqual([0, -1]);
    expect(staff.bars[0]!.voices[0]!.beats[0]!.notes[0]!.accidentalMode).toBe(5);
  });
});

describe("transposeKeyName", () => {
  it("names the transposed key", () => {
    expect(transposeKeyName("E", "major", -4, false)).toBe("C");
    expect(transposeKeyName("C", "major", 1, false)).toBe("Db");
    expect(transposeKeyName("C#", "minor", 2, false)).toBe("Eb");
    expect(transposeKeyName("A", "minor", -1, false)).toBe("G#");
    expect(transposeKeyName("C", "major", 6, false)).toBe("F#");
    expect(transposeKeyName("C", "major", 6, true)).toBe("Gb");
    expect(transposeKeyName("Bb", "major", 0, false)).toBe("Bb");
  });
});
