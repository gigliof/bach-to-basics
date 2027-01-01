/** What must hold for the hands whatever they play: scales, leaps, chords and nonsense */
import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import { assignFingers, assignHands, withoutDoubles } from "../hands/assign";
import { chordsOf, type HandNote } from "../hands/chords";
import { fingerSong } from "../hands/fingering";
import { keyX } from "../hands/geometry";
import { FINGERS } from "../hands/kinematics";
import { keyTravel } from "../hands/fingertips";
import { SIDES, frameAt, planHands, planMotions, viewAt } from "../hands/plan";

type Hand = HandNote["hand"];
const note = (midi: number, start: number, length: number, hand: Hand): HandNote => ({
  midi,
  start,
  end: start + length,
  hand,
  finger: null,
});

/** Always the same numbers from 0 to 1 for a seed */
function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Two hands wandering over the keys, with chords, rests and leaps, as no composer would */
function nonsense(seed: number, hands: [Hand, Hand] = ["left", "right"]): HandNote[] {
  const roll = dice(seed);
  const notes: HandNote[] = [];
  for (const [h, middle] of [
    [0, 48],
    [1, 72],
  ]) {
    let at = middle;
    for (let t = roll(); t < 8; t += 0.1 + roll() * 0.6) {
      at = Math.max(21, Math.min(100, at! + Math.round((roll() - 0.5) * (roll() < 0.1 ? 40 : 9))));
      const size = roll() < 0.7 ? 1 : 2 + Math.floor(roll() * 3);
      for (let i = 0; i < size; i++)
        notes.push(note(Math.min(108, at + i * 3), t, 0.05 + roll(), hands[h!]!));
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

const SCALE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];
const pieces: [string, HandNote[]][] = [
  ["a scale", SCALE.map((m, i) => note(m, i * 0.2, 0.19, "right"))],
  ["leaps", [36, 60, 38, 62, 36, 60].map((m, i) => note(m, i * 0.4, 0.3, "left"))],
  ["a pause", [note(60, 0, 1, "right"), note(84, 6, 1, "right")]],
  ...[1, 2, 3, 4].map((n): [string, HandNote[]] => [`nonsense ${n}`, nonsense(n * 7919)]),
];

describe.each(pieces)("the hands playing %s", (_, notes) => {
  const motions = planMotions(notes);

  it("play each note about when it sounds, no finger on two keys at once", () => {
    for (const side of SIDES) {
      const played = motions[side]?.notes ?? [];
      for (const n of played) {
        expect(Math.abs(n.down - n.start)).toBeLessThan(0.15);
        expect(n.up).toBeGreaterThan(n.down);
        expect(n.up).toBeLessThan(n.end + 0.2);
      }
      for (const f of FINGERS) {
        const own = played.filter((n) => n.finger === f).sort((a, b) => a.down - b.down);
        own.slice(1).forEach((n, i) => expect(own[i]!.up).toBeLessThanOrEqual(n.down + 0.05));
      }
    }
  });

  it("never jump, bend too far or get lost", () => {
    const end = Math.max(...notes.map((n) => n.end)) + 2;
    for (const side of SIDES) {
      const motion = motions[side];
      if (!motion) continue;
      let last = motion.at(-1);
      for (let t = -1; t < end; t += 1 / 60) {
        const pose = motion.at(t);
        const { x, y, z, yaw, roll, pitch } = pose.wrist;
        expect([x, y, z, yaw, roll, pitch].every(Number.isFinite)).toBe(true);
        expect(Math.abs(yaw)).toBeLessThan(0.7);
        expect(Math.abs(roll)).toBeLessThan(0.5);
        expect(x).toBeGreaterThan(keyX(21) - 0.15);
        expect(x).toBeLessThan(keyX(108) + 0.15);
        // The width of a hand in a frame would be seen as a jump
        expect(Math.hypot(x - last.wrist.x, z - last.wrist.z)).toBeLessThan(0.08);
        for (const f of FINGERS) expect(pose.press[f]).toBeGreaterThanOrEqual(0);
        last = pose;
      }
    }
  });
});

describe("joined notes under one hand", () => {
  it("keep each key down until the next one, also when they're slow", () => {
    for (const line of [SCALE, [60, 62], [60, 62, 60, 62], [60, 62, 64, 65, 67, 65, 64, 62, 60]])
      for (const gap of [0.25, 0.5]) {
        const notes = line.map((m, i) => note(m, i * gap, gap, "right"));
        const played = planMotions(notes).right!.notes;
        played.slice(1).forEach((n, i) => expect(played[i]!.up).toBeCloseTo(n.down, 1));
      }
  });
});

describe("the two hands", () => {
  it("are each other's mirror image", () => {
    // The keyboard is symmetrical around D
    const mirror = (n: HandNote): HandNote => ({ ...n, midi: 124 - n.midi, hand: "left" });
    for (const line of [SCALE, [62, 66, 69, 74, 78, 81], [60, 61, 63, 60, 67, 64]]) {
      const right = line.map((m, i) => note(m, i * 0.3, 0.28, "right"));
      expect(assignFingers(chordsOf(right.map(mirror)), "left")).toEqual(
        assignFingers(chordsOf(right), "right")
      );
    }
  });

  it("share out every note, whether the song says who plays it or not", () => {
    for (const hands of [
      ["left", "right"],
      ["unknown", "unknown"],
      ["right", "right"],
    ] as [Hand, Hand][]) {
      const notes = nonsense(4242, hands);
      const sides = assignHands(notes);
      expect(sides).toHaveLength(notes.length);
      expect(sides.every((s) => s === "left" || s === "right")).toBe(true);
    }
  });

  it("don't both play the same key at once", () => {
    const both = [note(60, 0, 0.5, "left"), note(60, 0.01, 2, "right"), note(60, 1, 1, "left")];
    expect(withoutDoubles(both).map((n) => [n.start, n.end])).toEqual([
      [0, 2.01],
      [1, 2],
    ]);
  });
});

describe("a key under a finger", () => {
  it("goes down and up once, without a step", () => {
    const n = { down: 1, up: 2 };
    const at = (t: number) => keyTravel(n, t);
    expect([at(0.9), at(1.5), at(2.2)]).toEqual([0, 1, 0]);
    for (let t = 0.9; t < 2.2; t += 0.004) {
      const step = at(t + 0.004) - at(t);
      expect(Math.abs(step)).toBeLessThan(0.15);
      if (t < 1.5) expect(step).toBeGreaterThanOrEqual(0);
      else expect(step).toBeLessThanOrEqual(0);
    }
  });
});

describe("the stored plan", () => {
  const plan = planHands(nonsense(99));

  it("has only real numbers, and an answer for any moment", () => {
    for (const side of SIDES) {
      expect(plan.hands[side]!.frames.every(Number.isFinite)).toBe(true);
      expect(frameAt(plan, side, -5)!.wrist).toEqual(frameAt(plan, side, 0)!.wrist);
      expect(Number.isFinite(frameAt(plan, side, 999)!.wrist.x)).toBe(true);
    }
    expect([...plan.middle, ...plan.width].every(Number.isFinite)).toBe(true);
  });

  it("moves the view slowly", () => {
    for (let t = 0; t < 9; t += 1 / 60) {
      const step = viewAt(plan, t + 1 / 60).middle - viewAt(plan, t).middle;
      expect(Math.abs(step)).toBeLessThan(0.01);
    }
  });
});

describe("fingers for a whole song", () => {
  it("change nothing else about its notes, also in nonsense", () => {
    const song = nonsense(31337).map(
      (n, i) =>
        ({
          id: `${i}`,
          midi: n.midi,
          startSeconds: n.start,
          endSeconds: n.end,
          hand: n.hand,
          finger: null,
        }) as NoteEvent
    );
    const fingered = fingerSong(song);
    expect(fingered.map(({ fingerHand: _, ...n }) => ({ ...n, finger: null }))).toEqual(song);
    const without = fingered.filter((n) => !n.finger).length;
    expect(without / song.length).toBeLessThan(0.02);
  });
});
