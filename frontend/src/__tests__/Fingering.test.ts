import type { Finger, Hand, NoteEvent } from "@bach-to-basics/shared";
import { describe, expect, it } from "vitest";
import { fingerSong } from "../hands/fingering";
import { computeFingerCues } from "../utils/fingerCues";
import { EXERCISE_LEVELS, buildExercise, levelChords, levelExercises } from "../utils/exercises";

const note = (
  midi: number,
  start: number,
  end: number,
  hand: Hand = "right",
  finger: Finger | null = null
): NoteEvent => ({
  id: `${midi}@${start}@${hand}`,
  midi,
  pitch: "",
  startTick: Math.round(start * 480),
  durationTick: Math.round((end - start) * 480),
  startSeconds: start,
  endSeconds: end,
  hand,
  finger,
  velocity: 80,
  channel: 0,
});

/** How many notes get the textbook finger, 0-1 */
function matches(songs: NoteEvent[][]): number {
  let same = 0;
  let all = 0;
  for (const notes of songs) {
    const found = fingerSong(notes.map((n) => ({ ...n, finger: null })));
    found.forEach((n, i) => {
      all++;
      if (n.finger === notes[i]!.finger) same++;
    });
  }
  return same / all;
}

describe("generated fingering", () => {
  const options = { octaves: 2, hands: "both", minorForm: "harmonic" } as const;
  const songs = (specs: Parameters<typeof buildExercise>[0][]) =>
    specs.map((s) => buildExercise(s).notes);
  const levels = EXERCISE_LEVELS.map((l) => ({
    ...levelExercises(l, options),
    ...levelChords(l, options),
  }));

  it("is close to the textbook's for scales, arpeggios and chords", () => {
    expect(matches(songs(levels.flatMap((l) => l.scales)))).toBeGreaterThan(0.7);
    expect(matches(songs(levels.flatMap((l) => l.arpeggios)))).toBeGreaterThan(0.65);
    expect(matches(songs(levels.flatMap((l) => l.triad)))).toBeGreaterThan(0.8);
    expect(matches(songs(levels.flatMap((l) => l.broken)))).toBeGreaterThan(0.65);
  });

  it("gives every note of a wide chord a finger, from the hand that can reach it", () => {
    // Like Gymnopédie No. 1: bass, then a chord written with the melody
    const bars = [0, 3, 6, 9].flatMap((t, i) => [
      note(i % 2 ? 38 : 43, t, t + 3, "left"),
      ...[59, 62, 66].map((m) => note(m, t + 1, t + 3)),
      note([78, 81, 79, 78][i]!, t + 1, t + 2),
      note([79, 79, 78, 76][i]!, t + 2, t + 3),
    ]);
    const fingered = fingerSong(bars);
    expect(fingered.every((n) => n.finger)).toBe(true);
    for (const n of fingered) {
      if (n.midi >= 76) expect(n.fingerHand).toBeUndefined();
      if (n.midi >= 59 && n.midi <= 62) expect(n.fingerHand).toBe("left");
      if (n.midi < 50) expect(n.finger).toBe(5);
      expect(n.hand).toBe(n.midi < 50 ? "left" : "right"); // as written
    }
    // The badge on the key takes the colour of the hand that plays it
    const cues = computeFingerCues(fingered, 1.5, {
      transpose: 0,
      activeHands: new Set(["left", "right"]),
    });
    expect(cues.get(59)?.hand).toBe("left");
    expect(cues.get(78)?.hand).toBe("right");
  });

  it("keeps the fingers a song already has", () => {
    const notes = [60, 62, 64, 65].map((m, i) => note(m, i, i + 0.9));
    notes[1]!.finger = 3;
    const fingered = fingerSong(notes);
    expect(fingered[1]!.finger).toBe(3);
    expect(fingered.every((n) => n.finger)).toBe(true);
  });

  it("gives a key both hands play the same finger twice", () => {
    const fingered = fingerSong([note(60, 0, 1), note(60, 0.01, 2, "left")]);
    expect(fingered[0]!.finger).not.toBeNull();
    expect(fingered[1]!.finger).toBe(fingered[0]!.finger);
  });

  it("starts afresh, and copes with a song without notes", () => {
    const old: NoteEvent = { ...note(72, 0, 1), fingerHand: "left" };
    expect(fingerSong([old])[0]!.fingerHand).toBeUndefined();
    expect(fingerSong([])).toEqual([]);
  });
});
