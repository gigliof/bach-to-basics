import { describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { computeMeasureSeconds } from "@bach-to-basics/shared";
import { assignHands } from "../hands/assign";
import { isExerciseId } from "../utils/exerciseId";
import { keyFifths } from "../utils/exercises";
import { extractXmlFromMxl } from "../utils/mxlExtract";
import { playScore, scoreDocument } from "../utils/scoreDocument";
import { fixScore } from "../utils/scoreFix";
import { nominal, readScore } from "../utils/scoreXml";
import {
  STUDIES,
  STUDY_LEVELS,
  levelStudies,
  studyFromXml,
  studyId,
  studySummary,
  type Study,
} from "../utils/studies";
import { perform } from "./scoreFixtures";

const FOLDER = "../studies";
const FILES = import.meta.glob<string>("../studies/*.mxl", {
  query: "?url&inline",
  import: "default",
});
const xmlOf = async (s: Study) => {
  const url = await FILES[`${FOLDER}/${s.file}.mxl`]!();
  return extractXmlFromMxl(await (await fetch(url)).arrayBuffer());
};
const find = (file: string) => STUDIES.find((s) => s.file === file)!;

describe("the studies", () => {
  it("each have their own score, and none is left over", () => {
    const files = STUDIES.map((s) => `${s.file}.mxl`);
    expect(new Set(files).size).toBe(files.length);
    expect(Object.keys(FILES).map((f) => f.slice(FOLDER.length + 1))).toEqual(files.sort());
    expect(STUDIES.map(studyId).every(isExerciseId)).toBe(true);
  });

  it("are all in some level, under their collection", () => {
    const shown = STUDY_LEVELS.flatMap((l) => levelStudies(l).flatMap(([, studies]) => studies));
    expect(shown.length).toBe(STUDIES.length);
    expect(levelStudies(3)[1]![0]).toBe("Burgmüller, Op. 100");
    const arabesque = find("burgmuller-op100-02");
    expect(arabesque.name).toBe("No. 2, Arabesque");
    expect(arabesque.title).toBe("Arabesque, Op. 100 No. 2");
    expect(studySummary(arabesque)).toBe("A minor · 2/4 · 33 bars");
  });

  it.each(STUDIES.map((s) => [s.file, s] as const))("%s is what its card says", async (_, s) => {
    const xml = await xmlOf(s);
    const bars = readScore(xml).parts[0]!;
    expect(readScore(xml).parts.length).toBe(1);
    expect(/<work-title>([^<]*)</.exec(xml)?.[1]).toBe(s.title);
    // Two halves of a bar split by a repeat are one, and an upbeat is none
    const whole = bars.reduce((sum, b) => sum + b.length / nominal(b), 0);
    const upbeat = bars[0]!.partial ? bars[0]!.length / nominal(bars[0]!) : 0;
    expect(Math.ceil(whole - upbeat - 0.001)).toBe(s.bars);
    expect(`${bars[0]!.time.beats}/${bars[0]!.time.type}`).toBe(s.metre);
    // (Beyer's No. 38 is in G and writes no sharp: it has no F)
    if (s.file !== "beyer-op101-38") expect(bars[0]!.fifths[0]).toBe(keyFifths(s.tonic, s.mode));
  });

  it.each(STUDIES.map((s) => [s.file, s] as const))("%s plays like alphaTab", async (_, s) => {
    const xml = await xmlOf(s);
    const doc = studyFromXml(s, xml);
    // Grace notes and ornaments are played each program's way
    const plain = xml
      .replace(/<note>(?:(?!<\/note>)[\s\S])*?<grace[\s\S]*?<\/note>/g, "")
      .replace(/<ornaments>[\s\S]*?<\/ornaments>/g, "")
      .replace(/<arpeggiate[^>]*>/g, "");
    const mine = studyFromXml(s, plain);
    const key = (n: { midi: number; startTick: number }) => `${n.startTick}:${n.midi}`;
    // (After a D.C. alphaTab goes on past the Fine)
    const end = xml.includes("al Fine") ? mine.notes.at(-1)!.startTick : Infinity;
    const theirs = perform(plain).filter((n) => n.startTick <= end);
    expect([...new Set(mine.notes.map(key))].sort()).toEqual([...new Set(theirs.map(key))].sort());
    expect(new Set(doc.notes.map((n) => n.hand))).toEqual(new Set(["left", "right"]));
    expect(doc.tempoMap[0]!.tick).toBe(0);
    expect(doc.notes.every((n) => n.endSeconds > n.startSeconds)).toBe(true);
    expect(doc.midiBuffer!.byteLength).toBeGreaterThan(0);
  });
});

describe("assignHands", () => {
  it("finds the hands of the studies from their notes alone", async () => {
    const wrong = await Promise.all(
      STUDIES.map(async (s) => {
        const notes = studyFromXml(s, await xmlOf(s)).notes.map((n) => ({
          midi: n.midi,
          start: n.startSeconds,
          end: n.endSeconds,
          side: n.hand,
          hand: "unknown" as const,
          finger: null,
        }));
        const sides = assignHands(notes);
        return notes.filter((n, i) => n.side !== sides[i]).length / notes.length;
      })
    );
    expect(wrong.reduce((sum, w) => sum + w, 0) / wrong.length).toBeLessThan(0.02);
    // All 65 studies in one go: some 5 s on GitHub's machines
  }, 20_000);
});

describe("a score played without the server", () => {
  const note = (step: string, octave: number, duration: number, more = "", staff = 1) =>
    `<note>${more.includes("<grace") ? "<grace/>" : ""}<pitch><step>${step}</step><octave>${octave}</octave></pitch>` +
    `${more.includes("<grace") ? "" : `<duration>${duration}</duration>`}<voice>1</voice><staff>${staff}</staff>` +
    `${more.replace("<grace/>", "")}</note>`;
  const play = (...bars: string[]): MusicDocument =>
    scoreDocument({
      id: "x",
      title: "x",
      keySignature: null,
      xml:
        `<score-partwise><part-list/><part id="P1">` +
        bars
          .map((b, i) =>
            i
              ? `<measure>${b}</measure>`
              : `<measure implicit="yes"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${b}</measure>`
          )
          .join("") +
        `</part></score-partwise>`,
    });
  const finger = "<notations><technical><fingering>3</fingering></technical></notations>";

  it("follows the tempo and the dynamics, and keeps the fingers", () => {
    const doc = play(
      `<sound tempo="60"/><sound dynamics="50"/>` +
        note("C", 4, 2, finger) +
        `<sound tempo="120"/><sound dynamics="100"/>` +
        note("D", 4, 2)
    );
    expect(doc.notes.map((n) => [n.startSeconds, n.endSeconds, n.velocity, n.finger])).toEqual([
      [0, 2, 45, 3],
      [2, 3, 90, null],
    ]);
    expect(doc.fingeringVersion).toBe("manual");
  });

  it("plays a grace note just before its beat", () => {
    const doc = play(note("C", 4, 1) + note("D", 4, 0, "<grace/>") + note("E", 4, 3));
    expect(doc.notes.map((n) => [n.midi, n.startTick])).toEqual([
      [60, 0],
      [62, 420],
      [64, 480],
    ]);
  });

  it("counts the bars from after an upbeat", () => {
    const doc = play(`<sound tempo="60"/>` + note("C", 4, 1), note("D", 4, 4), note("E", 4, 4));
    const bars = computeMeasureSeconds(doc.timeSignatures, doc.tempoMap, doc.ppq, 8);
    expect(bars).toEqual([0, 1, 5, 9]);
  });

  it("gives the second staff to the left hand", () => {
    const doc = play(
      note("C", 5, 4) + `<backup><duration>4</duration></backup>` + note("C", 3, 4, "", 2)
    );
    expect(doc.notes.map((n) => [n.midi, n.hand])).toEqual([
      [48, "left"],
      [72, "right"],
    ]);
  });

  it("gives a song's voice and piano to the hands that play them, in its key", () => {
    const bar = (notes: string) =>
      `<measure><attributes><divisions>1</divisions><key><fifths>-3</fifths><mode>minor</mode></key></attributes>${notes}</measure>`;
    const doc = playScore(
      "x",
      "x",
      `<score-partwise><part id="P1">${bar(note("G", 5, 4))}</part><part id="P2">${bar(
        note("C", 5, 4) + `<backup><duration>4</duration></backup>` + note("C", 3, 4, "", 2)
      )}</part></score-partwise>`
    );
    expect(doc.notes.map((n) => [n.midi, n.hand])).toEqual([
      [48, "left"],
      [72, "right"],
      [79, "right"],
    ]);
    expect(doc.keySignature).toEqual({ key: "C", scale: "minor" });
  });

  it("still plays a note given to the other hand", async () => {
    for (const file of ["burgmuller-op100-02", "bach-invention-01", "lemoine-op37-27"]) {
      const doc = playScore("x", "x", await xmlOf(find(file)));
      const id = readScore(doc.musicXml!).notes.findIndex((n) => n.pitch && !n.grace);
      const fixed = fixScore(doc, id, { kind: "hand" });
      if ("why" in fixed) throw new Error(fixed.why);
      const played = (d: MusicDocument) =>
        d.notes.map((n) => `${n.midi}@${n.startTick}+${n.durationTick}`).sort();
      expect(played(fixed.doc)).toEqual(played(doc));
      const hands = (d: MusicDocument) => d.notes.filter((n) => n.hand === "left").length;
      expect(hands(fixed.doc)).not.toBe(hands(doc));
    }
  });
});
