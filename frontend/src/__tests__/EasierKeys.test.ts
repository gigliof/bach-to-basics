import { describe, expect, it } from "vitest";
import { blackShare, easierKeys, keyChoiceLabel, semitonesLabel } from "../utils/easierKeys";
import { extractXmlFromMxl } from "../utils/mxlExtract";
import { STUDIES, studyFromXml } from "../utils/studies";

const FILES = import.meta.glob<string>("../studies/*.mxl", {
  query: "?url&inline",
  import: "default",
});

const scale = (tonic: number, steps = [0, 2, 4, 5, 7, 9, 11, 12]) =>
  steps.map((s) => ({ midi: tonic + s }));

describe("easier keys", () => {
  it("counts the notes on black keys", () => {
    expect(blackShare(scale(60), 0)).toBe(0);
    expect(blackShare(scale(62), 0)).toBeCloseTo(2 / 8);
    expect(blackShare(scale(62), -2)).toBe(0);
    expect(blackShare([], 0)).toBe(0);
  });

  it("offers the easiest within three semitones", () => {
    expect(easierKeys(scale(62))).toEqual([-2]); // D: C
    expect(easierKeys(scale(71))).toEqual([1]); // B: C
    expect(easierKeys(scale(64))).toEqual([1]); // E: F
  });

  it("has none for a piece that's easy already", () => {
    expect(easierKeys(scale(60))).toEqual([]);
    expect(easierKeys([])).toEqual([]);
  });

  it("never moves it off the keyboard", () => {
    // B major up to the last key: C would need one more
    expect(easierKeys([...scale(71), { midi: 108 }])).not.toContain(1);
  });

  it("goes by the notes of the whole piece, not by its key signature", async () => {
    const keysOf = async (title: RegExp) => {
      const s = STUDIES.find((x) => title.test(x.title))!;
      const url = await FILES[`../studies/${s.file}.mxl`]!();
      const xml = await extractXmlFromMxl(await (await fetch(url)).arrayBuffer());
      return easierKeys(studyFromXml(s, xml).notes);
    };
    // E♭ major: F, and C further away
    expect(await keysOf(/Two-Part Invention No\. 5$/)).toEqual([2, -3]);
    // C minor, but its middle in C major would get three sharps
    expect(await keysOf(/Ballade/)).toEqual([]);
  });

  it("names them", () => {
    const eFlat = { key: "Eb", scale: "major" as const };
    expect([0, 2, -3].map((t) => keyChoiceLabel(eFlat, t, false))).toEqual([
      "E♭ major",
      "F major",
      "C major",
    ]);
    expect(keyChoiceLabel(null, 0, false)).toBe("As written");
    expect(keyChoiceLabel(null, -3, false)).toBe("3 down");
    expect(semitonesLabel(1)).toBe("1 semitone up");
    expect(semitonesLabel(-2)).toBe("2 semitones down");
  });
});
