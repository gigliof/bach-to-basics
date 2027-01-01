import { describe, expect, it } from "vitest";
import DEMO from "../../public/demo.musicxml?raw";
import { extractXmlFromMxl } from "../utils/mxlExtract";
import { readScore } from "../utils/scoreXml";
import { transposeKeySignature } from "../utils/sheetTranspose";
import { STUDIES } from "../utils/studies";
import { transposeMusicXml } from "../utils/transposeXml";

const FILES = import.meta.glob<string>("../studies/*.mxl", {
  query: "?url&inline",
  import: "default",
});
const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const note = (step: string, octave: number, alter = 0, more = "") =>
  `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>1</duration>${more}</note>`;
const score = (notes: string, attributes = "<key><fifths>0</fifths></key>") =>
  `<score-partwise><part-list><score-part id="P1"/></part-list><part id="P1"><measure number="1">` +
  `<attributes><divisions>1</divisions>${attributes}</attributes>${notes}</measure></part></score-partwise>`;

/** Each note as "F#4" */
const spelled = (xml: string) =>
  readScore(xml).notes.flatMap(({ pitch }) =>
    pitch
      ? [
          pitch.step +
            (pitch.alter > 0 ? "#" : "b").repeat(Math.abs(pitch.alter)) +
            String(pitch.octave),
        ]
      : []
  );
const heights = (xml: string) =>
  readScore(xml).notes.flatMap(({ pitch: p }) =>
    p ? [p.octave * 12 + SEMITONES[p.step] + p.alter] : []
  );
const keys = (xml: string) => [...xml.matchAll(/<fifths>(-?\d+)/g)].map((m) => Number(m[1]));
const accidentals = (xml: string) => [...xml.matchAll(/<accidental>([^<]*)/g)].map((m) => m[1]);
/** What's left when all that depends on the key is taken out */
const rest = (xml: string) =>
  xml.replace(
    /<pitch>[\s\S]*?<\/pitch>|<(key|harmony)[\s>][\s\S]*?<\/\1>|(<accidental[^>]*>)[^<]*/g,
    "$2"
  );

describe("transposeMusicXml", () => {
  it("moves the notes and the key, up and down", () => {
    const c = score(["C", "D", "E", "F"].map((s) => note(s, 4)).join("") + note("B", 4));
    const up = transposeMusicXml(c, 2, false);
    expect(keys(up)).toEqual([2]);
    expect(spelled(up)).toEqual(["D4", "E4", "F#4", "G4", "C#5"]);
    const down = transposeMusicXml(c, -1, false);
    expect(keys(down)).toEqual([5]);
    expect(spelled(down)).toEqual(["B3", "C#4", "D#4", "E4", "A#4"]);
    expect(spelled(transposeMusicXml(c, 12, false))).toEqual(["C5", "D5", "E5", "F5", "B5"]);
  });

  it("follows the flats setting between F sharp and G flat", () => {
    const c = score(note("C", 4) + note("B", 3));
    expect(spelled(transposeMusicXml(c, 6, false))).toEqual(["F#4", "E#4"]);
    expect(spelled(transposeMusicXml(c, 6, true))).toEqual(["Gb4", "F4"]);
  });

  it("writes the accidentals the new notes need, where they were", () => {
    const xml = score(
      note("F", 4, 1, "<accidental>sharp</accidental>") +
        note("F", 4, 0, '<accidental parentheses="yes">natural</accidental>') +
        note("B", 4, -1, "<accidental>flat</accidental>")
    );
    const up = transposeMusicXml(xml, 3, false); // E flat major
    expect(spelled(up)).toEqual(["A4", "Ab4", "Db5"]);
    expect(up).toContain("<accidental>natural</accidental>");
    expect(up).toContain('<accidental parentheses="yes">flat</accidental>');
  });

  it("moves an ornament's accidental and the chords over the staff", () => {
    const trill = `<notations><ornaments><trill-mark/><accidental-mark>flat</accidental-mark></ornaments></notations>`;
    const chord = `<harmony><root><root-step>B</root-step><root-alter>-1</root-alter></root><kind>major</kind><bass><bass-step>D</bass-step></bass></harmony>`;
    const up = transposeMusicXml(score(chord + note("A", 4, 0, trill)), 2, false);
    expect(up).toContain("<accidental-mark>natural</accidental-mark>"); // B with a C natural
    expect(up).toContain("<root-step>C</root-step></root>");
    expect(up).toContain("<bass-step>E</bass-step></bass>");
  });

  it("gives a key to a score without one, and leaves drums alone", () => {
    const up = transposeMusicXml(score(note("E", 4), ""), 2, false);
    expect(up).toContain("<divisions>1</divisions><key><fifths>2</fifths></key>");
    expect(spelled(up)).toEqual(["F#4"]);
    const drums = score(
      note("C", 2),
      "<key><fifths>0</fifths></key><clef><sign>percussion</sign></clef>"
    );
    expect(spelled(transposeMusicXml(drums, 2, false))).toEqual(["C2"]);
  });

  it("changes nothing else in the demo and the studies", async () => {
    const all = await Promise.all(
      STUDIES.map(async ({ file }) =>
        extractXmlFromMxl(
          await (await fetch(await FILES[`../studies/${file}.mxl`]!())).arrayBuffer()
        )
      )
    );
    [DEMO, ...all].forEach((xml, i) => {
      const by = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 12][i % 12]!;
      const moved = transposeMusicXml(xml, by, false);
      expect(heights(moved)).toEqual(heights(xml).map((h) => h + by));
      expect(keys(moved)).toEqual(keys(xml).map((k) => transposeKeySignature(k, by, false)));
      expect(rest(moved)).toBe(rest(xml));
      expect(accidentals(moved)).toHaveLength(accidentals(xml).length);
      // An accidental says what its note is
      expect(accidentals(transposeMusicXml(moved, -by, false))).toEqual(
        accidentals(xml).map((a) =>
          a!.replace("natural-", "").replace("sharp-sharp", "double-sharp")
        )
      );
    });
  }, 20_000);
});
