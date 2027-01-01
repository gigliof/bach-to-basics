import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import type { TestResult } from "../engine/TestScorer";

// The passes themselves are played by the engine: here they end when told to
interface Run {
  kind: "wait" | "timed";
  fromSeconds: number;
  toSeconds: number;
  hands: Set<string>;
  onFinish: (r: { score: number; missedNotes?: string[]; wrongKeys?: [] }) => void;
  onCancel: () => void;
}
const runs = vi.hoisted(() => ({ list: [] as Run[] }));
const start = vi.hoisted(() => (kind: "wait" | "timed") => (run: Run) => {
  runs.list.push({ ...run, kind });
  return () => run.onCancel();
});
vi.mock("../engine/WaitRun", () => ({ startWaitRun: start("wait") }));
vi.mock("../engine/TestRun", () => ({ startTestRun: start("timed") }));

import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";
import { usePractiseBars } from "../store/practiseBars";
import { useScoreFix } from "../store/scoreFix";
import { useAppStore } from "../store/useAppStore";

const notes = Array.from({ length: 32 }, (_, beat) => ({
  id: `n${beat}`,
  midi: 72,
  startTick: beat * 480,
  durationTick: 480,
  startSeconds: beat / 2,
  endSeconds: beat / 2 + 0.5,
  hand: beat % 2 ? "left" : "right",
})) as NoteEvent[];
const doc = {
  id: "song",
  title: "Song",
  notes,
  ppq: 480,
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 16,
} as unknown as MusicDocument;
const missedNotes = ["n8", "n10", "n12", "n28"];
const result = {
  correct: 28,
  missed: 4,
  wrong: 0,
  score: 88,
  missedNotes,
  wrongKeys: [],
  offTime: [],
  byHand: { left: { correct: 16, total: 16 }, right: { correct: 12, total: 16 } },
} as TestResult;

const app = () => useAppStore.getState();
const session = () => usePractiseBars.getState().session;
const last = () => runs.list[runs.list.length - 1];
/** A pass with this score, with some keys played in it or none */
const passWith = (score: number, keys = 1) => {
  const run = last();
  for (let i = 0; i < keys; i++) bus.emit("input:note:on", { midi: 72, velocity: 90 });
  run!.onFinish({ score });
};

vi.spyOn(syncEngine, "seek").mockImplementation(() => {}); // (no audio clock here)

describe("practising the hardest bars", () => {
  beforeEach(() => {
    usePractiseBars.getState().end();
    runs.list = [];
    useAppStore.setState({ document: doc, testReview: { docId: "song", result }, testState: null });
    app().setLoopPoints(null, null);
    app().setTempoMultiplier(0.9);
    app().setWaitMode(false);
    app().setActiveHands(new Set(["left", "right"]));
    app().setMidiDevice("Piano");
    usePractiseBars.getState().begin();
  });

  it("starts with the notes, waiting, in the hand that needs it", () => {
    expect(last()).toMatchObject({ kind: "wait", fromSeconds: 4, toSeconds: 8 });
    expect([...last()!.hands]).toEqual(["right"]);
    expect(app()).toMatchObject({ waitMode: true, loopStart: 4, loopEnd: 8 });
  });

  it("moves on after two clean passes, and plays again after one that isn't", () => {
    passWith(100);
    expect(session()).toMatchObject({ step: 0, passes: { clean: 1 } });
    passWith(100);
    expect(session()?.step).toBe(1);
    expect(last()!.kind).toBe("timed");
    expect(app().tempoMultiplier).toBeCloseTo(0.63); // 70% of the test's speed
    passWith(50);
    expect(session()).toMatchObject({ step: 1, passes: { clean: 0, misses: 1 } });
    expect(runs.list).toHaveLength(4);
    passWith(50);
    passWith(50);
    expect(app().tempoMultiplier).toBeCloseTo(0.54);
  });

  it("doesn't count a pass nobody played, and waits for Play", () => {
    usePractiseBars.getState().next();
    const before = runs.list.length;
    passWith(0, 0);
    expect(session()?.passes.last).toBeNull();
    expect(runs.list).toHaveLength(before);
    app().play();
    expect(runs.list).toHaveLength(before + 1);
    // Without a keyboard it goes on by itself
    app().setMidiDevice(null);
    passWith(0, 0);
    expect(runs.list).toHaveLength(before + 2);
  });

  it("ignores a pass that was left", () => {
    const old = last();
    usePractiseBars.getState().next();
    old!.onFinish({ score: 100 });
    expect(session()).toMatchObject({ step: 1, passes: { clean: 0 } });
  });

  it("says how it went, with everything as it was, and goes on to the next bars", () => {
    for (let i = 0; i < 4; i++) usePractiseBars.getState().next();
    expect(last()).toMatchObject({ fromSeconds: 2, toSeconds: 10 });
    passWith(94);
    passWith(97);
    expect(session()?.done).toEqual({ score: 97 });
    expect(app()).toMatchObject({ waitMode: false, loopStart: null, loopEnd: null });
    expect(app().tempoMultiplier).toBeCloseTo(0.9);
    expect(app().settings.activeHands.size).toBe(2);
    usePractiseBars.getState().begin(1);
    expect(session()).toMatchObject({ index: 1, step: 0, done: null });
    expect(last()).toMatchObject({ fromSeconds: 14, toSeconds: 16 });
  });

  it("ends, putting everything back, on End and with another piece", () => {
    usePractiseBars.getState().end();
    expect(session()).toBeNull();
    expect(app()).toMatchObject({ waitMode: false, loopStart: null });
    usePractiseBars.getState().begin();
    expect(app().loopStart).toBe(4);
    useAppStore.setState({ document: { ...doc, id: "other" } });
    expect(session()).toBeNull();
    expect(app().loopStart).toBeNull();
    expect(app().settings.activeHands.size).toBe(2);
  });
});

describe("playing from memory", () => {
  const chapters = [
    { from: 0, to: 3, start: 0, end: 8 },
    { from: 4, to: 7, start: 8, end: 16 },
  ];
  const memory = () => session()!.memory!;
  const playPass = (score: number, missed: string[] = []) => {
    bus.emit("input:note:on", { midi: 72, velocity: 90 });
    last()!.onFinish({ score, missedNotes: missed, wrongKeys: [] });
  };

  beforeEach(() => {
    usePractiseBars.getState().end();
    runs.list = [];
    useAppStore.setState({ document: doc, testReview: null, testState: null });
    app().updateSettings({ layoutMode: "falling" });
    app().setLoopPoints(null, null);
    app().setTempoMultiplier(1);
    app().setWaitMode(true);
    app().setActiveHands(new Set(["left", "right"]));
    app().setMidiDevice("Piano");
    usePractiseBars.getState().learn(chapters, 0, ["right"]);
  });

  it("plays on the sheet, with nothing that shows the notes, and puts it all back", () => {
    expect(app()).toMatchObject({ fromMemory: true, waitMode: false, loopEnd: 8 });
    expect(app().settings.layoutMode).toBe("sheet");
    // The app plays the other hand
    expect([...last()!.hands]).toEqual(["right"]);
    expect(app().settings.activeHands.size).toBe(2);
    usePractiseBars.getState().end();
    expect(app()).toMatchObject({ fromMemory: false, waitMode: true, loopEnd: null });
    expect(app().settings.layoutMode).toBe("falling");
  });

  it("brings a forgotten bar back until it's played right", () => {
    usePractiseBars.getState().learn(chapters, 0, ["right"], true); // from memory
    expect(session()!.steps[session()!.step]!.hidden).toEqual([0, 1, 2, 3]);
    playPass(80, ["n4", "n6"]); // the right hand's in bar 2
    expect(memory()).toMatchObject({ back: [1], forgotten: [1] });
    playPass(100); // read, so not yet from memory
    expect(memory()).toMatchObject({ back: [], covered: true });
    expect(session()!.passes.clean).toBe(0);
    playPass(100);
    playPass(100);
    expect(session()!.done).toEqual({ score: 100 });
    expect(memory().forgotten).toEqual([1]);
    expect(app().fromMemory).toBe(false);
  });

  it("counts a bar looked at as forgotten", () => {
    usePractiseBars.getState().learn(chapters, 0, ["right"], true);
    usePractiseBars.getState().peek(2);
    expect(memory().peeking).toBe(2);
    usePractiseBars.getState().peek(null);
    playPass(100);
    expect(memory()).toMatchObject({ back: [2], peeked: [] });
    expect(session()!.passes.clean).toBe(0);
  });

  it("ends when the score is being fixed or another piece opens", () => {
    useScoreFix.setState({ fixing: true });
    expect(session()).toBeNull();
    useScoreFix.setState({ fixing: false });
    usePractiseBars.getState().learn(chapters, 0, ["right"]);
    useAppStore.setState({ document: { ...doc, id: "other" } });
    expect(session()).toBeNull();
    expect(app().fromMemory).toBe(false);
  });
});
