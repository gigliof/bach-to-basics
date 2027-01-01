import { describe, expect, it } from "vitest";
import { EXERCISE_LEVELS, keyFifths } from "../utils/exercises";
import { isExerciseId } from "../utils/exerciseId";
import { tonicPc } from "../utils/musicTheory";
import {
  buildSight,
  sightFromId,
  sightId,
  sightParts,
  sightPlan,
  sightSummary,
  unreadSight,
  type SightSpec,
} from "../utils/sightReading";

const levels = EXERCISE_LEVELS.map((_, i) => i);
const all: SightSpec[] = levels.flatMap((level) =>
  Array.from({ length: 40 }, (_, i) => i + 1).flatMap((piece) =>
    (["right", "left", "both"] as const).map((hands) => ({
      kind: "sight" as const,
      level,
      piece,
      hands,
    }))
  )
);
const melodyOf = (s: SightSpec) =>
  sightParts(s).parts[0]!.events.flatMap((e) => e.notes.map((n) => n.midi));

describe("sight-reading pieces", () => {
  it("are found again from their ids", () => {
    for (const s of all) expect(sightFromId(sightId(s))).toEqual(s);
    for (const id of ["exercise:study:x", "a-song", "exercise:sight:99:1:both"])
      expect(sightFromId(id)).toBeNull();
  });

  it("go on with the first one not taken, for each grade and hands", () => {
    const of = { level: 2, hands: "both" as const };
    const id = (piece: number, hands: SightSpec["hands"] = "both") =>
      sightId({ kind: "sight", level: 2, piece, hands });
    expect(unreadSight(of, new Set()).piece).toBe(1);
    expect(unreadSight(of, new Set([id(1), id(2), id(4)])).piece).toBe(3);
    expect(unreadSight(of, new Set([id(1, "left")])).piece).toBe(1);
  });

  it("come out the same every time, and differ from each other", () => {
    const s = all[50]!;
    expect(buildSight(s).musicXml).toBe(buildSight(s).musicXml);
    expect(new Set(all.map(sightId)).size).toBe(all.length);
    expect(all.map(sightId).every(isExerciseId)).toBe(true);
    for (const level of levels) {
      const tunes = all
        .filter((x) => x.level === level && x.hands === "right")
        .map((x) =>
          sightParts(x)
            .parts[0]!.events.map((e) => `${e.notes[0]?.midi}:${e.length}`)
            .join()
        );
      expect(new Set(tunes).size, `grade ${level}`).toBeGreaterThanOrEqual(39);
    }
  });

  it("fill every bar, with no note over a bar line and the hands apart", () => {
    for (const s of all) {
      const { metre, bars } = sightPlan(s);
      const eighths = metre === "4/4" ? 8 : 6;
      const { parts } = sightParts(s);
      for (const { events } of parts) {
        let at = 0;
        for (const e of events) {
          expect((at % eighths) + e.length, sightId(s)).toBeLessThanOrEqual(eighths);
          at += e.length;
        }
        expect(at, sightId(s)).toBe(bars * eighths);
      }
      if (parts.length === 2) {
        const [right, left] = parts.map((p) => p.events.flatMap((e) => e.notes.map((n) => n.midi)));
        expect(Math.min(...right!), sightId(s)).toBeGreaterThan(Math.max(...left!));
      }
    }
  });

  it("end on the tonic, in the keys of the grade or the one before", () => {
    for (const s of all) {
      const { tonic, mode } = sightPlan(s);
      expect(melodyOf(s).at(-1)! % 12, sightId(s)).toBe(tonicPc(tonic));
      const keys = [EXERCISE_LEVELS[s.level], EXERCISE_LEVELS[Math.max(0, s.level - 1)]];
      expect(keys.some((l) => (l![mode] as readonly string[]).includes(tonic))).toBe(true);
      expect(Math.abs(keyFifths(tonic, mode))).toBeLessThanOrEqual(6);
    }
  });

  it("stay within a hand and its reach in the first grades", () => {
    for (const s of all) {
      const tune = melodyOf(s);
      const span = Math.max(...tune) - Math.min(...tune);
      const leap = Math.max(...tune.slice(1).map((m, i) => Math.abs(m - tune[i]!)));
      if (s.level <= 1) {
        expect(span, sightId(s)).toBeLessThanOrEqual(7);
        expect(leap, sightId(s)).toBeLessThanOrEqual(7);
      }
      expect(leap, sightId(s)).toBeLessThanOrEqual(12);
      // Something to read: not one note over and over
      expect(new Set(tune).size, sightId(s)).toBeGreaterThanOrEqual(3);
    }
  });

  it("give no fingers", () => {
    const doc = buildSight(all[2]!);
    expect(doc.notes.every((n) => n.finger === null)).toBe(true);
    expect(doc.musicXml).not.toContain("<fingering>");
    expect(sightSummary(all[2]!)).toMatch(/major · [34]\/4 · 4 bars/);
  });
});
