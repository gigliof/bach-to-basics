import { describe, expect, it } from "vitest";
import { barsAndBeats } from "../utils/easier";
import { canMoveBars } from "../utils/scoreBars";
import { withScore } from "../utils/scoreFix";
import { barSpan, barStarts, nominal, readScore } from "../utils/scoreXml";
import {
  PLAIN_DEMO,
  PPQ,
  SCORE,
  back,
  fixed,
  heard,
  note,
  open,
  perform,
  written,
} from "./scoreFixtures";

const song = (time: string, ...bars: string[]) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars
    .map(
      (b, i) =>
        `<measure number="${i + 1}">${i ? "" : `<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>${time.split("/")[0]}</beats><beat-type>${time.split("/")[1]}</beat-type></time></attributes>`}${b}</measure>`
    )
    .join("")}</part></score-partwise>`;
const move = (doc: ReturnType<typeof open>, by: 1 | -1, from: number | null = null) =>
  fixed(doc, null, { kind: "bars", from, by }).doc;
const bars = (xml: string) => readScore(xml).parts[0].map((_, i) => written(xml, i));
const TIE_OUT = { notations: `<tied type="start"/>` };
const TIE_IN = { notations: `<tied type="stop"/>` };

const four = song(
  "4/4",
  note("C5", 4) + note("D5", 4) + note("E5", 4) + note("F5", 4),
  note("G5", 8) + note("A5", 8),
  note("C5", 16)
);

describe("moving the bar lines", () => {
  it("leaves an upbeat, and ties what they cross", () => {
    const later = move(open(four), 1);
    expect(bars(later.musicXml!)).toEqual([
      ["C5 quarter"],
      ["D5 quarter", "E5 quarter", "F5 quarter", "G5 quarter"],
      ["G5 quarter", "A5 half", "C5 quarter"],
      ["C5 half.", "rest quarter"],
    ]);
    expect(later.musicXml).toMatch(/<measure number="0" implicit="yes">/);
    const earlier = move(open(four), -1);
    expect(bars(earlier.musicXml!)[0]).toEqual(["C5 quarter", "D5 quarter", "E5 quarter"]);
  });

  it("is undone by the other way, and by going all the way round", () => {
    const doc = open(four);
    for (const by of [1, -1] as const) {
      expect(bars(move(move(doc, by), by === 1 ? -1 : 1).musicXml!)).toEqual(bars(four));
      let round = doc;
      for (let i = 0; i < 4; i++) round = move(round, by);
      expect(bars(round.musicXml!).slice(-3)).toEqual(bars(four));
    }
  });

  it("changes nothing that's played, only where the bars are counted from", () => {
    const doc = open(four);
    const later = move(doc, 1);
    expect(later.notes).toBe(doc.notes);
    expect(later.tempoMap).toBe(doc.tempoMap);
    expect(heard(perform(later.musicXml!))).toEqual(heard(doc.notes));
    expect(barsAndBeats(later, 9 * PPQ).bars).toEqual([0, PPQ, 5 * PPQ]);
    expect(withScore(later, later.scoreSnapshot!)).toMatchObject({
      musicXml: four,
      timeSignatures: doc.timeSignatures,
      scoreSnapshot: undefined,
    });
  });

  it("from a bar on, gives the bar before it a time of its own", () => {
    const doc = open(four);
    const xml = move(doc, -1, 2).musicXml!;
    expect(bars(xml).slice(0, 3)).toEqual([
      bars(four)[0],
      ["G5 half", "A5 quarter"],
      ["A5 quarter", "C5 half."],
    ]);
    const times = readScore(xml).parts[0].map((b) => `${b.time.beats}/${b.time.type}`);
    expect(times).toEqual(["4/4", "3/4", "4/4", "4/4"]);
    expect(heard(perform(xml))).toEqual(heard(doc.notes));
    const again = move(move(doc, -1, 2), 1, 2).musicXml!;
    expect(bars(again)).toEqual(bars(four));
    expect(again.match(/<time>/g)).toHaveLength(1);
  });

  it("counts 6/8 in dotted beats", () => {
    const xml = song("6/8", note("C5", 12), note("D5", 6) + note("E5", 6));
    expect(bars(move(open(xml), 1).musicXml!)).toEqual([
      ["C5 quarter."],
      ["C5 quarter.", "D5 quarter."],
      ["E5 quarter.", "rest quarter."],
    ]);
  });

  it("splits a triplet's note into the triplet's own values", () => {
    const third = (pitch: string) =>
      note(pitch, 4)
        .replace("<duration>4<", "<duration>8<")
        .replace(
          "</type>",
          "</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
        );
    const xml = song(
      "2/4",
      third("C5") + third("D5") + third("E5"),
      note("F5", 8).replace(">8<", ">24<")
    ).replace("<divisions>4<", "<divisions>12<");
    const doc = open(xml);
    const later = move(doc, 1).musicXml!;
    expect(heard(perform(later))).toEqual(heard(doc.notes));
    expect(later.match(/<type>eighth<\/type><time-mod/g)).toHaveLength(2);
  });

  it("writes the accidentals again where a bar line is between them now", () => {
    const sharp = note("F#5", 4).replace("<staff>", "<accidental>sharp</accidental><staff>");
    const xml = song("4/4", note("C5", 8) + sharp + note("F#5", 4), note("C5", 16));
    const count = (x: string) => x.match(/<accidental>/g)?.length;
    const earlier = move(open(xml), -1);
    expect(count(earlier.musicXml!)).toBe(2);
    expect(count(move(earlier, 1).musicXml!)).toBe(1);
  });

  it("joins a tie over the old bar line, in each voice", () => {
    const low = { voice: 5, staff: 2 };
    const xml = song(
      "4/4",
      note("C5", 8) + note("E5", 8, TIE_OUT) + back(16) + note("C3", 16, low),
      note("E5", 8, TIE_IN) + note("D5", 8) + back(16) + note("rest", 16, low)
    );
    const later = move(open(xml), 1).musicXml!;
    expect(written(later, 1)).toEqual(["C5 quarter", "E5 half."]);
    expect(written(later, 2)).toEqual(["E5 quarter", "D5 half", "rest quarter"]);
    expect(written(later, 1, "5")).toEqual(["C3 half.", "rest quarter"]);
  });

  it("stays where there are repeats", () => {
    expect(canMoveBars(readScore(SCORE))).toBe(false);
    expect(() => move(open(SCORE), 1)).toThrow("repeats");
  });

  it("fits every bar of a whole piece, whatever the steps", () => {
    const xml = PLAIN_DEMO.replace(/<repeat\b[^>]*>/g, "");
    let doc = open(xml);
    const { notes } = doc;
    for (const [by, from] of [
      [1, null],
      [1, 8],
      [-1, null],
      [-1, 8],
      [-1, 8],
      [-1, null],
      [1, 20],
      [1, 8],
    ] as const) {
      doc = move(doc, by, from);
      const label = `${by} from ${from}`;
      expect(heard(perform(doc.musicXml!)), label).toEqual(heard(notes));
      const score = readScore(doc.musicXml!);
      for (const bar of score.parts[0])
        if (!bar.partial)
          expect(bar.length, `${label}: bar ${bar.index}`).toBeCloseTo(nominal(bar), 0);
      const starts = barStarts(
        score,
        score.parts[0].map((b) => b.index)
      ).map((t) => t / 2);
      const end = starts[starts.length - 1] + barSpan(score.parts[0][starts.length - 1]) / 2;
      expect(barsAndBeats(doc, end).bars, label).toEqual(starts);
    }
  });
});
