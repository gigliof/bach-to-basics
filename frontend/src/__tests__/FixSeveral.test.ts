import { describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { anyCanLast, fixNotes, pitchLabel, type NoteFix } from "../utils/scoreFix";
import { readScore, type ScoreNote } from "../utils/scoreXml";
import { PLAIN_DEMO, Q, SCORE, heard, open, perform } from "./scoreFixtures";

const notesOf = (doc: MusicDocument) => readScore(doc.musicXml!).notes;
const idsOf = (doc: MusicDocument, which: (n: ScoreNote) => boolean) =>
  notesOf(doc).flatMap((n) => (n.pitch && !n.grace && which(n) ? n.id : []));
const labels = (doc: MusicDocument, ids: number[]) =>
  ids.map((id) => pitchLabel(notesOf(doc)[id]!.pitch!));

function fixAll(doc: MusicDocument, ids: number[], fix: NoteFix, only?: number[]) {
  const done = fixNotes(doc, ids, fix, only);
  if ("why" in done) throw new Error(done.why);
  // The notes played are the ones another reader finds in the score
  expect(heard(done.doc.notes)).toEqual(heard(perform(done.doc.musicXml!)));
  return done;
}

describe("fixing several notes at once", () => {
  const doc = open(PLAIN_DEMO);
  const right = idsOf(doc, (n) => n.bar === 1 && n.staff === 0);

  it("moves them all, and back", () => {
    const up = fixAll(doc, right, { kind: "step", by: 1 });
    expect(up.left).toBe(0);
    expect(up.ids).toHaveLength(right.length);
    expect(labels(up.doc, up.ids)).not.toEqual(labels(doc, right));
    const down = fixAll(up.doc, up.ids, { kind: "step", by: -1 });
    expect(labels(down.doc, down.ids)).toEqual(labels(doc, right));
  });

  it("changes a tied note once, however many of its notes are chosen", () => {
    const ties = open(SCORE);
    const all = idsOf(ties, (n) => n.tieStart || n.tieStop);
    expect(all.length).toBeGreaterThan(1);
    const up = fixAll(ties, all, { kind: "step", by: 1 });
    const back = fixAll(up.doc, up.ids, { kind: "step", by: -1 });
    expect(labels(back.doc, back.ids)).toEqual(labels(ties, all));
  });

  it("gives them to the other hand, or only some of them", () => {
    const { doc: moved, ids } = fixAll(doc, right, { kind: "hand" });
    expect(ids.map((id) => notesOf(moved)[id]!.staff)).toEqual(right.map(() => 1));
    const some = fixAll(doc, right, { kind: "hand" }, right.slice(1));
    expect(some.ids).toHaveLength(right.length);
    expect(some.ids.map((id) => notesOf(some.doc)[id]!.staff).sort()).toEqual([
      0,
      ...right.slice(1).map(() => 1),
    ]);
  });

  it("deletes them", () => {
    const { doc: without, ids } = fixAll(doc, right, { kind: "delete" });
    expect(ids).toEqual([]);
    expect(idsOf(without, (n) => n.bar === 1 && n.staff === 0)).toEqual([]);
  });

  it("makes them shorter, and long again into the rests that left", () => {
    const quarters = right.filter((id) => notesOf(doc)[id]!.duration === Q);
    expect(quarters.length).toBeGreaterThan(1);
    const short = fixAll(doc, quarters, { kind: "length", ticks: Q / 2 });
    expect(short.ids.map((id) => notesOf(short.doc)[id]!.duration)).toEqual(
      quarters.map(() => Q / 2)
    );
    const long = fixAll(short.doc, short.ids, { kind: "length", ticks: Q });
    expect(long.left).toBe(0);
    expect(heard(long.doc.notes)).toEqual(heard(doc.notes));
  });

  it("doesn't write one of them over another", () => {
    const eighths = idsOf(doc, (n) => n.bar === 0 && n.staff === 0 && n.duration === Q / 2);
    expect(eighths.length).toBeGreaterThan(2);
    const score = readScore(doc.musicXml!);
    const notes = eighths.map((id) => score.byId.get(id)!);
    expect(anyCanLast(score, notes, Q)).toBe(false);
    expect(fixNotes(doc, eighths, { kind: "length", ticks: Q })).toEqual({
      why: "These notes can't be changed like that.",
    });
  });

  it("says how many it left as they were", () => {
    // The lowest key of the piano can't go down; the note after it can
    const low = open(
      PLAIN_DEMO.replace(
        /<step>\w<\/step>(<alter>-?\d<\/alter>)?\s*<octave>\d<\/octave>/,
        "<step>A</step><octave>0</octave>"
      )
    );
    const [first, second] = idsOf(low, () => true);
    const done = fixNotes(low, [first!, second!], { kind: "step", by: -1 });
    if ("why" in done) throw new Error(done.why);
    expect(done.left).toBe(1);
    expect(done.ids).toEqual([first, second]);
  });

  it("changes every note of a song in one go", () => {
    const all = idsOf(doc, () => true);
    const up = fixAll(doc, all, { kind: "step", by: 1 });
    expect(up.ids).toHaveLength(all.length);
  });
});
