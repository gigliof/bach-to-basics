import { afterEach, describe, expect, it, vi } from "vitest";
import { Matrix4, Vector3 } from "three";
import { assignFingers, assignHands } from "../hands/assign";
import { chordsOf, type HandNote } from "../hands/chords";
import { DIP, KEY, keyCentre, keyX } from "../hands/geometry";
import { FINGERS, createHand, type FingerNumber } from "../hands/kinematics";
import { frameAt, planHands, planMotions, viewAt } from "../hands/plan";
import {
  ALL_KEYS,
  keyWindowAt,
  onKeyWindowChange,
  setKeyWindow,
  windowAround,
} from "../utils/keyWindow";
import { handsKeyboardHeightFor } from "../utils/keyboardSize";

const note = (
  midi: number,
  start: number,
  end = start + 0.4,
  hand: HandNote["hand"] = "right",
  finger: FingerNumber | null = null
): HandNote => ({ midi, start, end, hand, finger });

/** Notes one after the other, `step` seconds apart */
const line = (pitches: number[], step: number, hand: HandNote["hand"] = "right") =>
  pitches.map((m, i) => note(m, i * step, i * step + step * 0.9, hand));

/** The worst distance (mm) between a finger and the key it's holding down */
function worstMiss(notes: HandNote[]) {
  const motions = planMotions(notes);
  let worst = 0;
  for (const side of ["left", "right"] as const) {
    const motion = motions[side];
    if (!motion) continue;
    const hand = createHand(side);
    for (const n of motion.notes) {
      for (let t = n.down + 0.06; t < n.up - 0.06; t += 0.03) {
        const { root, tips } = motion.at(t);
        const tip = tips[n.finger];
        const beside = Math.hypot(tip.x - n.target.x, tip.z - n.target.z);
        worst = Math.max(worst, (hand.misses(root, tips)[n.finger] + beside) * 1000);
      }
    }
  }
  return worst;
}

describe("the keyboard", () => {
  it("puts white keys at their index + 0.5 and black keys between them", () => {
    expect(keyCentre(21)).toBe(0.5); // A0
    expect(keyCentre(60)).toBe(23.5); // C4
    expect(keyCentre(61)).toBe(24); // C#4
    expect(keyX(108)).toBeCloseTo(51.5 * KEY);
  });
});

describe("assignHands", () => {
  it("keeps the song's own hands", () => {
    const notes = [note(40, 0, 1, "left"), note(72, 0, 1, "right"), note(50, 1, 2, "right")];
    expect(assignHands(notes)).toEqual(["left", "right", "right"]);
  });

  it("lets a free hand help with a chord too wide for the other", () => {
    const chord = [59, 62, 66, 78].map((m) => note(m, 1, 2));
    const after = line([72, 74, 76, 74, 72], 0.5).map((n) => note(n.midi, n.start + 2));
    const bass = (t: number) => note(43, t, t + 1, "left");
    const sides = (notes: HandNote[]) => {
      const all = [...notes].sort((a, b) => a.start - b.start);
      const result = assignHands(all);
      return chord.map((n) => result[all.indexOf(n)]);
    };
    expect(sides([bass(0), ...chord, ...after])).toEqual(["left", "left", "right", "right"]);
    // ... but not when it has its own notes just then
    const steady = Array.from({ length: 30 }, (_, i) => note(84, 3 + i, 3.5 + i));
    expect(sides([bass(0.93), bass(1.07), ...chord, ...steady])).toEqual(Array(4).fill("right"));
  });

  it("gives a note on the wrong side of a held one to the hand that's there", () => {
    const held = note(64, 0, 4);
    const chord = [59, 62, 67].map((m) => note(m, 1, 3, "left"));
    expect(assignHands([held, ...chord])).toEqual(["right", "left", "left", "right"]);
  });

  it("splits by pitch when a track is too wide to be one hand", () => {
    const notes = [0, 1, 2].flatMap((t) => [36, 43, 64, 72].map((m) => note(m, t, t + 0.9)));
    const sides = assignHands(notes);
    expect(sides.slice(0, 4)).toEqual(["left", "left", "right", "right"]);
  });

  /** The left hand's keys and the right's, both at once, in quick notes */
  const together = (left: number[], right: number[]) => {
    const notes = left.flatMap((low, i) =>
      [low, right[i]].map((m) => note(m!, i * 0.15, (i + 1) * 0.15, "unknown"))
    );
    return assignHands(notes).filter((side, i) => side !== (i % 2 ? "right" : "left")).length;
  };

  it("keeps two quick lines close together in a hand each", () => {
    // Bach, Prelude in C minor (BWV 847): the hands play sixths and sevenths apart
    const left = [48, 55, 53, 55, 51, 55, 53, 55, 48, 56, 55, 56, 53, 56, 55, 56];
    const right = [72, 63, 62, 63, 60, 63, 62, 63, 68, 65, 64, 65, 60, 65, 64, 65];
    expect(together([...left, ...left], [...right, ...right])).toBe(0);
  });

  it("follows a scale in both hands up and down the keyboard", () => {
    const up = [0, 1, 2, 3].flatMap((o) => [0, 2, 4, 5, 7, 9, 11].map((d) => 36 + 12 * o + d));
    const scale = [...up, 84, ...[...up].reverse()];
    // (the first note may go either way)
    expect(
      together(
        scale,
        scale.map((m) => m + 12)
      )
    ).toBeLessThanOrEqual(1);
  });

  it("leaves quick octaves in one hand", () => {
    const octaves = [70, 70, 69, 69, 70, 70, 74, 74].flatMap((m, i) =>
      [m, m + 12].map((k) => note(k, i * 0.125, (i + 1) * 0.125, "unknown"))
    );
    const bass = [58, 57, 58, 53].map((m, i) => note(m, i * 0.25, i * 0.25 + 0.12, "unknown"));
    const all = [...bass, ...octaves].sort((a, b) => a.start - b.start || a.midi - b.midi);
    expect(assignHands(all)).toEqual(all.map((n) => (n.midi < 60 ? "left" : "right")));
  });

  it("gives an exercise on one staff to one hand", () => {
    expect(new Set(assignHands(line([64, 67, 70, 74, 67, 70, 74, 76], 0.25, "unknown")))).toEqual(
      new Set(["right"])
    );
    expect(new Set(assignHands(line([36, 40, 43, 48], 0.25, "unknown")))).toEqual(
      new Set(["left"])
    );
  });
});

describe("assignFingers", () => {
  const fingers = (notes: HandNote[], side: "left" | "right" = "right") =>
    assignFingers(chordsOf(notes), side).flat();

  it("plays five neighbouring keys with five fingers", () => {
    expect(fingers(line([60, 62, 64, 65, 67], 0.4))).toEqual([1, 2, 3, 4, 5]);
    expect(fingers(line([48, 50, 52, 53, 55], 0.4, "left"), "left")).toEqual([5, 4, 3, 2, 1]);
  });

  it("takes a quick octave with thumb and little finger, not one finger leaping", () => {
    expect(fingers(line([73, 85, 73, 85], 0.09))).toEqual([1, 5, 1, 5]);
  });

  it("holds a long note while other fingers play", () => {
    const notes = [note(64, 0, 5), note(67, 2, 4)];
    const { right } = planMotions(notes);
    const [low, high] = right!.notes;
    expect(high!.finger).toBeGreaterThan(low!.finger);
    expect(low!.up).toBe(5);
  });

  it("keeps the song's own fingers", () => {
    const notes = [note(60, 0, 0.4, "right", 2), note(62, 0.5, 0.9, "right", 3)];
    expect(fingers(notes)).toEqual([2, 3]);
    // Also an unusual one between others
    const edited = line([67, 69, 71, 72], 0.25);
    edited[1]!.finger = 4;
    expect(fingers(edited)[1]).toBe(4);
  });

  it("leaves the notes beyond five in a chord without a finger", () => {
    const chord = [60, 62, 64, 65, 67, 69].map((m) => note(m, 0));
    expect(fingers(chord).filter((f) => f === null)).toHaveLength(1);
  });
});

describe("the motion", () => {
  it("keeps fingers on their keys in scales, leaps and chords", () => {
    expect(worstMiss(line([60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79], 0.2))).toBeLessThan(4);
    expect(worstMiss(line([36, 60, 38, 62, 36, 60], 0.4, "left"))).toBeLessThan(4);
    const octaves = [0, 1, 2, 3].flatMap((i) =>
      [72 + i, 76 + i, 84 + i].map((m) => note(m, i * 0.21, i * 0.21 + 0.2))
    );
    expect(worstMiss(octaves)).toBeLessThan(4);
  });

  it("holds the key while the thumb passes, up and down, in scales and arpeggios", () => {
    const run = (pitches: number[], fingers: number[], hand: "left" | "right") => {
      const up = pitches.map((midi, i) => ({ midi, finger: fingers[i] as FingerNumber }));
      return [...up, ...up.slice(0, -1).reverse()].map(({ midi, finger }, i) =>
        note(midi, i * 0.5, i * 0.5 + 0.5, hand, finger)
      );
    };
    const pieces = [
      run([60, 62, 64, 65, 67, 69, 71, 72], [1, 2, 3, 1, 2, 3, 4, 5], "right"),
      run([48, 50, 52, 53, 55, 57, 59, 60], [5, 4, 3, 2, 1, 3, 2, 1], "left"),
      run([60, 64, 67, 72, 76, 79, 84], [1, 2, 3, 1, 2, 3, 5], "right"),
      // The thumb on black keys
      run([63, 66, 70, 75, 78, 82, 87], [1, 2, 3, 1, 2, 3, 5], "right"),
    ];
    for (const notes of pieces) {
      const motions = planMotions(notes);
      const { notes: played } = (motions.right ?? motions.left)!;
      expect(played).toHaveLength(notes.length);
      for (const n of played) expect(n.up).toBeCloseTo(n.end);
      expect(worstMiss(notes)).toBeLessThan(4);
    }
  });

  it("rolls a chord wider than the hand, from the bottom", () => {
    const tenth = [58, 65, 74].map((m) => note(m, 1, 1.6, "left"));
    const { left } = planMotions(tenth);
    const down = [...left!.notes].sort((a, b) => a.midi - b.midi).map((n) => n.down);
    expect(down[0]).toBeLessThan(1);
    expect(down[2]).toBeGreaterThan(1);
    expect(down[2]! - down[0]!).toBeLessThanOrEqual(0.14);
    expect(worstMiss(tenth)).toBeLessThan(4);
  });

  it("keeps the hands off each other on neighbouring keys", () => {
    const notes = [note(64, 0, 4), ...[53, 57, 62].map((m) => note(m, 1, 3, "left"))];
    const { left, right } = planMotions(notes);
    for (let t = 1.1; t < 2.9; t += 0.1) {
      const lefts = FINGERS.map((f) => left!.at(t).tips[f].x);
      const rights = FINGERS.map((f) => right!.at(t).tips[f].x);
      expect(Math.max(...lefts)).toBeLessThan(Math.min(...rights) - 0.008);
    }
  });

  it("plays an ordinary chord at once", () => {
    const { right } = planMotions([60, 64, 67].map((m) => note(m, 1)));
    expect(right!.notes.map((n) => n.down)).toEqual([1, 1, 1]);
  });

  it("lifts the finger between repeated notes", () => {
    const { right } = planMotions([note(64, 0, 0.5), note(64, 0.5, 1)]);
    const [first] = right!.notes;
    const press = (t: number) => right!.at(t).press[first!.finger];
    expect(press(0.25)).toBeGreaterThan(0.95);
    expect(press(0.44)).toBeLessThan(0.5);
    expect(press(0.6)).toBeGreaterThan(0.95);
  });
});

describe("planHands", () => {
  it("stores frames that match the motion", () => {
    const notes = [...line([60, 64, 67, 72], 0.3), ...line([48, 43, 48, 43], 0.3, "left")];
    const plan = planHands(notes);
    const motion = planMotions(notes).right!;
    for (const t of [0, 0.31, 0.77]) {
      const frame = frameAt(plan, "right", t)!;
      const exact = motion.at(t);
      for (const f of FINGERS)
        expect(frame.tips[f].distanceTo(exact.tips[f])).toBeLessThan(DIP / 5);
    }
    const { middle, width } = viewAt(plan, 0.5);
    expect(middle - width / 2).toBeLessThan(keyX(43));
    expect(middle + width / 2).toBeGreaterThan(keyX(72));
  });

  it("has no hands for an empty song, and only the hand that plays", () => {
    expect(planHands([]).hands).toEqual({ left: null, right: null });
    expect(planHands(line([60, 62], 0.5)).hands.left).toBeNull();
  });
});

describe("the keys in view", () => {
  afterEach(() => setKeyWindow(null));

  it("are all of them unless something follows the hands", () => {
    expect(keyWindowAt(3)).toBe(ALL_KEYS);
    const heard = vi.fn();
    const off = onKeyWindowChange(heard);
    setKeyWindow((t) => ({ left: t, span: 30 }));
    expect(keyWindowAt(3)).toEqual({ left: 3, span: 30 });
    off();
    setKeyWindow(null);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("never go past the ends of the piano", () => {
    expect(windowAround(2, 30).left).toBe(0);
    expect(windowAround(50, 30).left).toBe(22);
    expect(windowAround(26, 80)).toEqual({ left: 0, span: 52 });
  });

  it("get a height that leaves room for the notes", () => {
    expect(handsKeyboardHeightFor(1180, 820, "falling")).toBeLessThan(820 * 0.45);
    expect(handsKeyboardHeightFor(1180, 820, "all")).toBeLessThan(820 * 0.37);
    expect(handsKeyboardHeightFor(400, 900, "falling")).toBe(160);
  });

  it("leave the music most of a phone on its side", () => {
    for (const layout of ["falling", "all"] as const) {
      expect(handsKeyboardHeightFor(844, 390, layout)).toBe(98);
      expect(handsKeyboardHeightFor(667, 375, layout)).toBe(94);
    }
  });
});

describe("the thumb", () => {
  it("moves without jumps as its key goes down, also almost straight", () => {
    const hand = createHand("right");
    const { from, dir, length } = hand.reach[1];
    let last: Vector3 | null = null;
    for (let part = 0.8; part <= 1.02; part += 0.0025) {
      const tips = { ...hand.restTips, 1: from.clone().addScaledVector(dir, length * part) };
      const joint = hand.pose(new Matrix4(), tips).get("thumb-phalanx-proximal")!;
      const at = new Vector3().setFromMatrixPosition(joint);
      if (last) expect(at.distanceTo(last)).toBeLessThan(0.006);
      last = at;
    }
  });
});
