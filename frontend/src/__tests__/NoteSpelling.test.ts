import { describe, expect, it } from "vitest";
import { isBlackKey, midiToNoteName } from "@bach-to-basics/shared";
import { flatPitches, isFlat } from "../utils/noteSpelling";
import { EXERCISE_LEVELS, exerciseNotes, levelExercises, type MinorForm } from "../utils/exercises";

type Scale = "major" | "minor";
const BLACK = [61, 63, 66, 68, 70];
const names = (key: string | null, scale: Scale = "major", semitones = 0, useFlats = false) => {
  const flats = flatPitches(key ? { key, scale } : null, semitones, useFlats);
  return BLACK.map((midi) => midiToNoteName(midi, isFlat(flats, midi))).join(" ");
};
const SHARPS = "C# D# F# G# A#";
const FLATS = "D♭ E♭ G♭ A♭ B♭";

describe("flatPitches", () => {
  it("follows the key, whatever the setting", () => {
    for (const useFlats of [false, true]) {
      expect(names("Bb", "major", 0, useFlats)).toBe(FLATS);
      expect(names("E", "major", 0, useFlats)).toBe(SHARPS);
      expect(names("E", "minor", 0, useFlats)).toBe(SHARPS);
    }
  });

  it("leaves it to the setting without a key and in C major", () => {
    for (const key of [null, "C"]) {
      expect(names(key)).toBe(SHARPS);
      expect(names(key, "major", 0, true)).toBe(FLATS);
    }
  });

  it("keeps the raised notes of minor keys as sharps", () => {
    expect(names("D", "minor")).toBe("C# E♭ F# G# B♭");
    expect(names("G", "minor")).toBe("C# E♭ F# A♭ B♭");
    expect(names("A", "minor", 0, true)).toContain("G#");
  });

  it("uses the key it's transposed to", () => {
    expect(names("C", "major", 5)).toBe(FLATS); // F major
    expect(names("F", "major", 2)).toBe(SHARPS); // G major
    expect(names("G", "major", -1, true)).toBe(FLATS); // G♭ rather than F♯
    expect(names("D", "minor", 2)).toBe(SHARPS); // E minor
  });

  it("names the black keys of every scale and arpeggio as they're written", () => {
    for (const level of EXERCISE_LEVELS)
      for (const minorForm of ["harmonic", "melodic", "natural"] as MinorForm[]) {
        const options = { octaves: 1, hands: "both", minorForm } as const;
        const { scales, arpeggios } = levelExercises(level, options);
        for (const spec of [...scales, ...arpeggios]) {
          if (spec.kind === "chromatic") continue;
          const flats = flatPitches({ key: spec.tonic, scale: spec.mode }, 0, false);
          for (const n of exerciseNotes(spec, "right"))
            if (isBlackKey(n.midi))
              expect(isFlat(flats, n.midi), `${spec.tonic} ${spec.kind} ${n.midi}`).toBe(
                n.alter < 0
              );
        }
      }
  });
});
