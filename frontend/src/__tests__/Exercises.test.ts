import { describe, expect, it } from "vitest";
import { Midi } from "@tonejs/midi";
import {
  EXERCISE_LEVELS,
  PATTERNS,
  buildExercise,
  chordPositions,
  exerciseId,
  exerciseNotes,
  exerciseTitle,
  fingerSummary,
  keyFifths,
  keyPatterns,
  levelChords,
  levelExercises,
  patternNotes,
  type ExerciseSpec,
  type MinorForm,
  type Octaves,
} from "../utils/exercises";
import { isExerciseId } from "../utils/exerciseId";
import { importedSongs, visibleSongs, type SongEntry } from "../store/library";

const spec = (o: Partial<ExerciseSpec>): ExerciseSpec => ({
  kind: "major",
  tonic: "C",
  mode: "major",
  octaves: 1,
  hands: "both",
  ...o,
});
const minor = (tonic: string, kind: ExerciseSpec["kind"] = "harmonic", o = {}) =>
  spec({ tonic, kind, mode: "minor", ...o });
const names = (s: ExerciseSpec, hand: "right" | "left" = "right") =>
  exerciseNotes(s, hand).map(
    (n) => n.step + (n.alter > 0 ? "#".repeat(n.alter) : "b".repeat(-n.alter))
  );

/** Every exercise the app offers */
const all = EXERCISE_LEVELS.flatMap((level) =>
  ([1, 2, 3] as Octaves[]).flatMap((octaves) =>
    (["harmonic", "melodic", "natural"] as MinorForm[]).flatMap((minorForm) => {
      const { scales, arpeggios } = levelExercises(level, { octaves, hands: "both", minorForm });
      return [...scales, ...arpeggios];
    })
  )
);
const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

describe("exercise notes", () => {
  it("goes up and back down", () => {
    expect(names(spec({}))).toEqual([..."CDEFGABCBAGFEDC"]);
    expect(names(spec({ kind: "arpeggio" }))).toEqual([..."CEGCGEC"]);
  });

  it("spells each key with its own sharps and flats", () => {
    expect(names(spec({ tonic: "F#" })).slice(0, 8)).toEqual("F# G# A# B C# D# E# F#".split(" "));
    expect(names(minor("G#")).slice(0, 8)).toEqual("G# A# B C# D# E F## G#".split(" "));
    expect(names(minor("Eb")).slice(0, 8)).toEqual("Eb F Gb Ab Bb Cb D Eb".split(" "));
  });

  it("raises the melodic minor going up only", () => {
    expect(names(minor("A", "melodic")).join(" ")).toBe("A B C D E F# G# A G F E D C B A");
  });

  it("writes chromatic scales with sharps up and flats down", () => {
    const n = names(spec({ kind: "chromatic" }));
    expect(n.slice(0, 13).join(" ")).toBe("C C# D D# E F F# G G# A A# B C");
    expect(n.slice(13).join(" ")).toBe("B Bb A Ab G Gb F E Eb D Db C");
  });

  it("gives every spelling the pitch it stands for", () => {
    const pc: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    for (const s of all)
      for (const hand of ["right", "left"] as const)
        for (const n of exerciseNotes(s, hand))
          expect((n.octave + 1) * 12 + pc[n.step]! + n.alter, exerciseTitle(s)).toBe(n.midi);
  });

  it("knows the key signatures", () => {
    expect(["C", "G", "F", "F#", "Db"].map((k) => keyFifths(k, "major"))).toEqual([
      0, 1, -1, 6, -5,
    ]);
    expect(["A", "G#", "Eb", "F"].map((k) => keyFifths(k, "minor"))).toEqual([0, 5, -6, -4]);
  });
});

describe("exercise fingering", () => {
  it.each([
    [spec({}), "1 2 3 1 2 3 4 5", "5 4 3 2 1 3 2 1"],
    [spec({ tonic: "F" }), "1 2 3 4 1 2 3 4", "5 4 3 2 1 3 2 1"],
    [spec({ tonic: "B" }), "1 2 3 1 2 3 4 5", "4 3 2 1 4 3 2 1"],
    [spec({ tonic: "Bb" }), "2 1 2 3 1 2 3 4", "3 2 1 4 3 2 1 3"],
    [spec({ tonic: "Eb" }), "3 1 2 3 4 1 2 3", "3 2 1 4 3 2 1 3"],
    [spec({ tonic: "F#" }), "2 3 4 1 2 3 1 2", "4 3 2 1 3 2 1 4"],
    [minor("Bb"), "2 1 2 3 1 2 3 4", "2 1 3 2 1 4 3 2"],
    [spec({ kind: "arpeggio" }), "1 2 3 5", "5 4 2 1"],
    [spec({ kind: "arpeggio", tonic: "D" }), "1 2 3 5", "5 3 2 1"],
    [spec({ kind: "arpeggio", tonic: "Eb" }), "2 1 2 4", "2 1 4 2"],
  ])("is the usual one: %o", (s, right, left) => {
    expect(fingerSummary(s, "right")).toBe(right);
    expect(fingerSummary(s, "left")).toBe(left);
  });

  it("passes the thumb under in the second octave", () => {
    const fingers = exerciseNotes(spec({ octaves: 2 }), "right").map((n) => n.finger);
    expect(fingers.slice(0, 15).join("")).toBe("123123412312345");
  });

  // What no hand can play comfortably, checked for every exercise offered
  it("keeps the thumb off black keys and never repeats a finger", () => {
    for (const s of all) {
      for (const hand of ["right", "left"] as const) {
        const notes = exerciseNotes(s, hand);
        const allBlack = notes.every((n) => isBlack(n.midi));
        const where = `${exerciseTitle(s)} (${hand})`;
        notes.forEach((n, i) => {
          if (!allBlack && n.finger === 1)
            expect(isBlack(n.midi), `${where}, note ${i}`).toBe(false);
          if (i > 0) expect(n.finger, `${where}, note ${i}`).not.toBe(notes[i - 1]!.finger);
        });
      }
    }
  });

  it("moves away from the thumb with higher fingers, or crosses at the thumb", () => {
    for (const s of all) {
      for (const hand of ["right", "left"] as const) {
        const notes = exerciseNotes(s, hand);
        for (let i = 1; i < notes.length; i++) {
          const [a, b] = [notes[i - 1], notes[i]];
          const outward = b!.midi > a!.midi === (hand === "right");
          const natural = outward ? b!.finger > a!.finger : b!.finger < a!.finger;
          const crossing = outward ? b!.finger === 1 : a!.finger === 1;
          expect(natural || crossing, `${exerciseTitle(s)} (${hand}), note ${i}`).toBe(true);
        }
      }
    }
  });
});

describe("levels", () => {
  it("have every major and minor key once", () => {
    const majors = EXERCISE_LEVELS.flatMap((l) => l.major);
    const minors = EXERCISE_LEVELS.flatMap((l) => l.minor);
    expect([majors.length, new Set(majors).size]).toEqual([12, 12]);
    expect([minors.length, new Set(minors).size]).toEqual([12, 12]);
  });
});

describe("buildExercise", () => {
  it("fills whole bars, both hands an octave apart, on the 88 keys", () => {
    for (const s of all) {
      const doc = buildExercise(s);
      const [ts] = doc.timeSignatures;
      const barSeconds = (ts!.numerator * 4) / ts!.denominator;
      expect(doc.totalDuration % barSeconds, exerciseTitle(s)).toBeCloseTo(0);
      const right = doc.notes.filter((n) => n.hand === "right");
      const left = doc.notes.filter((n) => n.hand === "left");
      expect(right.map((n) => n.midi - 12)).toEqual(left.map((n) => n.midi));
      expect(Math.min(...left.map((n) => n.midi))).toBeGreaterThanOrEqual(21);
      expect(Math.max(...right.map((n) => n.midi))).toBeLessThanOrEqual(108);
    }
  });

  it("writes the same notes in the sheet music and the MIDI", () => {
    for (const s of [spec({ octaves: 2 }), minor("G#", "melodic"), spec({ kind: "arpeggio" })]) {
      const doc = buildExercise(s);
      const xmlNotes = doc.musicXml!.match(/<note>/g)!.length;
      const midi = new Midi(doc.midiBuffer!);
      const played = midi.tracks.flatMap((t) => t.notes).length;
      expect([xmlNotes, played]).toEqual([doc.notes.length, doc.notes.length]);
      expect(midi.duration).toBeCloseTo(doc.totalDuration, 2);
    }
  });

  it("has one staff for one hand", () => {
    const doc = buildExercise(spec({ hands: "left" }));
    expect(doc.musicXml).toContain("<staves>1</staves>");
    expect(doc.musicXml).toContain("<sign>F</sign>");
    expect(doc.notes.every((n) => n.hand === "left")).toBe(true);
  });

  it("has an id of its own for each version", () => {
    const ids = all.map(exerciseId);
    // Majors, chromatics and arpeggios come up once per minor form
    expect(new Set(ids).size).toBe((12 + 5 + 24 + 12 * 3) * 3);
    expect(ids.every(isExerciseId)).toBe(true);
  });
});

describe("contrary motion", () => {
  const contrary = EXERCISE_LEVELS.flatMap((level) =>
    ([1, 2, 3] as Octaves[]).flatMap((octaves) =>
      (["harmonic", "melodic", "natural"] as MinorForm[]).flatMap((minorForm) => {
        const g = levelExercises(level, { octaves, hands: "contrary", minorForm });
        return [...g.scales, ...g.arpeggios];
      })
    )
  );

  it("takes the left hand down while the right goes up, on the same scale", () => {
    const s = spec({ tonic: "G", hands: "contrary" });
    expect(names(s, "right").join(" ")).toBe("G A B C D E F# G F# E D C B A G");
    expect(names(s, "left").join(" ")).toBe("G F# E D C B A G A B C D E F# G");
  });

  it("keeps each hand's usual fingers, an octave apart at the start, on the 88 keys", () => {
    for (const s of contrary) {
      const [right, left] = (["right", "left"] as const).map((h) => exerciseNotes(s, h));
      const where = exerciseTitle(s);
      expect(right![0]!.midi - left![0]!.midi, where).toBe(12);
      expect(right!.length, where).toBe(left!.length);
      expect(Math.min(...left!.map((n) => n.midi)), where).toBeGreaterThanOrEqual(21);
      expect(Math.max(...right!.map((n) => n.midi)), where).toBeLessThanOrEqual(108);
      const together = exerciseNotes({ ...s, hands: "both" }, "left").map((n) => n.finger);
      const turn = (together.length - 1) / 2;
      expect(left!.map((n) => n.finger).slice(0, turn + 1), where).toEqual(together.slice(turn));
    }
  });

  it("leaves out what would clash or run off the piano", () => {
    expect(contrary.some((s) => s.octaves === 3 || s.kind === "melodic")).toBe(false);
  });
});

describe("chords", () => {
  const chords = EXERCISE_LEVELS.flatMap((level) =>
    ([1, 2, 3] as Octaves[]).flatMap((octaves) =>
      Object.values(levelChords(level, { octaves, hands: "both" })).flat()
    )
  );
  const written = (s: ExerciseSpec) =>
    chordPositions(s, "right").map((c) =>
      c.map((n) => n.step + (n.alter > 0 ? "#" : n.alter < 0 ? "b" : "")).join(" ")
    );

  it("go through the inversions", () => {
    expect(written(spec({ kind: "triad" }))).toEqual(["C E G", "E G C", "G C E", "C E G"]);
    expect(written(minor("F", "triad"))).toEqual(["F Ab C", "Ab C F", "C F Ab", "F Ab C"]);
    expect(written(spec({ kind: "seventh", tonic: "D" }))[0]).toBe("A C# E G");
    expect(written(minor("A", "seventh"))[1]).toBe("G# B D E");
  });

  it("have the usual fingers", () => {
    expect(fingerSummary(spec({ kind: "triad" }), "right")).toBe("135  125  135");
    expect(fingerSummary(spec({ kind: "triad" }), "left")).toBe("531  531  521");
  });

  it("are named after the key", () => {
    expect(exerciseTitle(spec({ kind: "seventh", tonic: "Eb" }))).toContain("B♭7 in E♭ major");
  });

  it("fill whole bars, both hands an octave apart, on the 88 keys", () => {
    for (const s of chords) {
      const doc = buildExercise(s);
      const [ts] = doc.timeSignatures;
      const where = exerciseTitle(s);
      expect(doc.totalDuration % ((ts!.numerator * 4) / ts!.denominator), where).toBeCloseTo(0);
      const of = (h: string) => doc.notes.filter((n) => n.hand === h).map((n) => n.midi);
      expect(
        of("right").map((m) => m - 12),
        where
      ).toEqual(of("left"));
      expect(Math.min(...of("left"))).toBeGreaterThanOrEqual(21);
      expect(Math.max(...of("right"))).toBeLessThanOrEqual(108);
      expect(doc.musicXml!.match(/<fingering>/g)!.length, where).toBe(doc.notes.length);
    }
    expect(new Set(chords.map(exerciseId)).size).toBe((24 + 24 + 12) * 2);
  });
});

describe("the Library", () => {
  it("leaves the exercises out", () => {
    const entry = (id: string) => ({ id, title: id, openedAt: "" }) as SongEntry;
    const entries = [entry("song"), entry(exerciseId(spec({})))];
    expect(importedSongs(entries).map((e) => e.id)).toEqual(["song"]);
    expect(visibleSongs(entries).map((e) => e.id)).toEqual(["song"]);
  });
});

describe("finger patterns", () => {
  const keys = EXERCISE_LEVELS.flatMap((l) => [
    ...l.major.map((tonic) => ({ tonic, mode: "major" }) as const),
    ...l.minor.map((tonic) => ({ tonic, mode: "minor" }) as const),
  ]);
  const allPatterns = keys.flatMap((key) =>
    ([1, 2] as Octaves[]).flatMap((octaves) => {
      const { five, wide } = keyPatterns(key, { octaves, hands: "both" });
      return [...five, ...wide];
    })
  );

  it("come in every key, each with an id of its own", () => {
    expect(keys).toHaveLength(24);
    expect(allPatterns).toHaveLength(24 * 2 * PATTERNS.length);
    expect(new Set(allPatterns.map(exerciseId)).size).toBe(allPatterns.length);
  });

  it("go up a step a bar, and back down upside down", () => {
    const s = spec({ kind: "pattern", pattern: 7 });
    const text = (hand: "right" | "left") =>
      patternNotes(s, hand)
        .map((n) => n.step + n.finger)
        .join(" ");
    expect(text("right").startsWith("C1 E2 F3 G4 A5 G4 F3 E2 D1 F2")).toBe(true);
    expect(text("right").endsWith("B5 G4 F3 E2 D1 E2 F3 G4 A5 F4 E3 D2 C1 D2 E3 F4 C1")).toBe(true);
    expect(text("left").startsWith("C5 E4 F3 G2 A1 G2 F3 E4")).toBe(true);
    expect(fingerSummary(s, "left")).toBe("5 4 3 2 1 2 3 4");
  });

  it("never repeat a note, and move the fingers the way the notes go", () => {
    for (const s of allPatterns)
      for (const hand of ["right", "left"] as const) {
        const notes = patternNotes(s, hand);
        notes.slice(1).forEach((n, i) => {
          const where = `${exerciseTitle(s)} (${hand}), note ${i + 1}`;
          const before = notes[i]!;
          expect(n.midi, where).not.toBe(before.midi);
          if ((i + 1) % 8 === 0) return; // the hand moves along
          const up = n.midi > before.midi === (hand === "right");
          expect(Math.sign(n.finger - before.finger), where).toBe(up ? 1 : -1);
        });
      }
  });

  it("fill their bars and stay on the piano", () => {
    for (const s of allPatterns) {
      const doc = buildExercise(s);
      expect(doc.totalDuration % 4, exerciseTitle(s)).toBeCloseTo(0);
      expect(Math.min(...doc.notes.map((n) => n.midi))).toBeGreaterThanOrEqual(36);
      expect(Math.max(...doc.notes.map((n) => n.midi))).toBeLessThanOrEqual(96);
    }
  });

  it("have no contrary motion, and go up to two octaves", () => {
    const { five } = keyPatterns({ tonic: "C", mode: "major" }, { octaves: 3, hands: "contrary" });
    expect(five[0]).toMatchObject({ octaves: 2, hands: "both", pattern: 1 });
  });
});
