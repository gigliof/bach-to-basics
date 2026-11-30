import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import { computeFingerCues, cueSignature } from "../utils/fingerCues";

const n = (
  id: string,
  midi: number,
  start: number,
  hand: NoteEvent["hand"],
  finger: number | null,
  dur = 0.5
): NoteEvent =>
  ({
    id,
    midi,
    pitch: "",
    startTick: 0,
    durationTick: 0,
    startSeconds: start,
    endSeconds: start + dur,
    hand,
    finger,
    velocity: 80,
    channel: 0,
  }) as NoteEvent;

const both = new Set<"left" | "right">(["left", "right"]);
const opts = { transpose: 0, activeHands: both };
const asObj = (m: Map<number, { finger: number; hand: string }>) => Object.fromEntries(m);

// Right hand: C4(1) at 0, D4(2) at 1, E4(3) at 2. Left hand: C3 chord (5+1 on C3/G3) at 0, F3(2) at 2.
const piece = [
  n("l1", 48, 0, "left", 5, 2),
  n("l2", 55, 0, "left", 1, 2),
  n("r1", 60, 0, "right", 1),
  n("r2", 62, 1, "right", 2),
  n("l3", 53, 2, "left", 2),
  n("r3", 64, 2, "right", 3),
];

describe("computeFingerCues", () => {
  it("before playing, shows each hand's first notes", () => {
    expect(asObj(computeFingerCues(piece, -0.01, opts))).toEqual({
      48: { finger: 5, hand: "left" },
      55: { finger: 1, hand: "left" },
      60: { finger: 1, hand: "right" },
    });
  });

  it("shows notes still sounding plus each hand's next group", () => {
    // t=0.6: r1 ended, left chord still held; next right = D4, next left = F3
    expect(asObj(computeFingerCues(piece, 0.6, opts))).toEqual({
      48: { finger: 5, hand: "left" },
      55: { finger: 1, hand: "left" },
      62: { finger: 2, hand: "right" },
      53: { finger: 2, hand: "left" },
    });
  });

  it("at the moment a note starts, it counts as sounding (e.g. wait mode paused on it)", () => {
    const cues = computeFingerCues(piece, 1.0, opts);
    expect(cues.get(62)).toEqual({ finger: 2, hand: "right" });
    expect(cues.get(64)).toEqual({ finger: 3, hand: "right" }); // and the next one
  });

  it("skips notes without a finger, and hands that are switched off", () => {
    const noFinger = [n("a", 60, 0, "right", null), n("b", 48, 0, "left", 5)];
    expect([...computeFingerCues(noFinger, -0.01, opts).keys()]).toEqual([48]);
    const rightOnly = computeFingerCues(piece, -0.01, { ...opts, activeHands: new Set(["right"]) });
    expect([...rightOnly.keys()]).toEqual([60]);
  });

  it("applies transposition to the key", () => {
    expect([...computeFingerCues(piece, -0.01, { ...opts, transpose: 2 }).keys()].sort()).toEqual([
      50, 57, 62,
    ]);
  });

  it("handles single-hand pieces, the end of the piece and an empty piece", () => {
    const solo = [n("a", 60, 0, "unknown", 1), n("b", 62, 1, "unknown", 2)];
    expect(asObj(computeFingerCues(solo, 0.6, opts))).toEqual({
      62: { finger: 2, hand: "unknown" },
    });
    expect(computeFingerCues(piece, 10, opts).size).toBe(0);
    expect(computeFingerCues([], 0, opts).size).toBe(0);
  });

  it("gives a stable signature for unchanged cues", () => {
    const a = cueSignature(computeFingerCues(piece, 0.6, opts));
    const b = cueSignature(computeFingerCues(piece, 0.7, opts));
    expect(a).toBe(b);
    expect(cueSignature(computeFingerCues(piece, 1.2, opts))).not.toBe(a);
  });
});
