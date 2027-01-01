import { describe, it, expect } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import {
  invertHex,
  PITCH_COLORS_DARK,
  PITCH_COLORS_LIGHT,
  PITCH_COLORS_LIGHT_FILL,
  pitchColor,
  pitchPaletteFor,
  sheetNoteColor,
} from "../utils/pitchColors";
import { applySheetPitchColors } from "../utils/sheetPitchColors";

// WCAG relative luminance and contrast ratio
const luminance = (hex: string) =>
  [16, 8, 0]
    .map((s) => ((parseInt(hex.slice(1), 16) >> s) & 255) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("pitch colours", () => {
  it("every colour stands out from its paper (3:1 or more)", () => {
    // Light: white paper and the light theme's tinted page; dark: the dark page
    for (const c of PITCH_COLORS_LIGHT) {
      expect(contrast(c, "#ffffff")).toBeGreaterThanOrEqual(3);
      expect(contrast(c, "#eef1fa")).toBeGreaterThanOrEqual(3);
    }
    for (const c of PITCH_COLORS_DARK) expect(contrast(c, "#141428")).toBeGreaterThanOrEqual(3);
  });

  it("twelve different colours, the same in every octave", () => {
    expect(new Set(PITCH_COLORS_LIGHT).size).toBe(12);
    expect(new Set(PITCH_COLORS_LIGHT_FILL).size).toBe(12);
    expect(new Set(PITCH_COLORS_DARK).size).toBe(12);
    expect(pitchColor(60, false)).toBe(pitchColor(72, false)); // C4, C5
    expect(pitchColor(60, false)).not.toBe(pitchColor(62, false)); // C, D
  });

  it("the dark theme's inverted sheet gets colours that invert back to the dark set", () => {
    expect(sheetNoteColor(64, "light")).toBe(PITCH_COLORS_LIGHT[4]);
    expect(invertHex(sheetNoteColor(64, "dark-inverted"))).toBe(PITCH_COLORS_DARK[4]);
    expect(invertHex("#000000")).toBe("#FFFFFF");
  });

  it("falling notes and keys follow the setting and the theme", () => {
    expect(pitchPaletteFor({ pitchColors: "off", theme: "dark" })).toBeNull();
    expect(pitchPaletteFor({ pitchColors: "sheet", theme: "dark" })).toBeNull();
    expect(pitchPaletteFor({ pitchColors: "all", theme: "dark" })).toBe("dark");
    expect(pitchPaletteFor({ pitchColors: "all", theme: "light" })).toBe("light");
  });
});

describe("pitch colours on the sheet", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental>flat</accidental></note>
</measure></part></score-partwise>`;
  const load = () =>
    alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      new TextEncoder().encode(xml),
      new alphaTab.Settings()
    );
  const notes = (score: alphaTab.model.Score) =>
    score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats.flatMap((b) => b.notes);
  const { NoteSubElement } = alphaTab.model;
  const hex = (c: alphaTab.model.Color | null | undefined) =>
    c
      ? `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
      : null;

  it("colours each notehead and its accidental, and takes the colours off again", () => {
    const score = load();
    applySheetPitchColors(alphaTab, score, "light");
    const [c4, bb4] = notes(score);
    expect(hex(c4!.style?.colors.get(NoteSubElement.StandardNotationNoteHead))).toBe(
      PITCH_COLORS_LIGHT[0]
    );
    expect(hex(bb4!.style?.colors.get(NoteSubElement.StandardNotationAccidentals))).toBe(
      PITCH_COLORS_LIGHT[10]
    );

    applySheetPitchColors(alphaTab, score, "dark-inverted");
    expect(hex(c4!.style?.colors.get(NoteSubElement.StandardNotationNoteHead))).toBe(
      invertHex(PITCH_COLORS_DARK[0])
    );

    applySheetPitchColors(alphaTab, score, null);
    expect(c4!.style?.colors.has(NoteSubElement.StandardNotationNoteHead)).toBe(false);
  });
});
