import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";
import { startTakeRecorder } from "../engine/TakeRecorder";
import { checkedTakes } from "../store/backupCheck";
import { mergeTakes } from "../store/library";
import { useTakes } from "../store/takes";
import { useAppStore } from "../store/useAppStore";
import { playedBars } from "../utils/hardBars";
import {
  barScores,
  compareTakes,
  takeAsNotes,
  takeDate,
  takeFrom,
  takeInfo,
  takeToCompare,
  type Take,
  type TakeLog,
} from "../utils/takes";

// Four bars of four beats, half a second each: C5 right, C4 left on the first beat
const note = (id: string, midi: number, beat: number, hand: string) =>
  ({
    id,
    midi,
    hand,
    startTick: beat * 480,
    durationTick: 480,
    startSeconds: beat / 2,
    endSeconds: beat / 2 + 0.5,
  }) as NoteEvent;
const beats = Array.from({ length: 16 }, (_, i) => i);
const notes = beats.flatMap((b) => [
  note(`r${b}`, 72, b, "right"),
  ...(b % 4 ? [] : [note(`l${b}`, 60, b, "left")]),
]);
const doc = {
  id: "song",
  notes,
  ppq: 480,
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 8,
} as unknown as MusicDocument;

const T0 = 10_000;
const key = (midi: number, seconds: number, speed = 1) => ({
  midi,
  velocity: 80,
  at: T0 + (seconds * 1000) / speed,
  up: T0 + ((seconds + 0.4) * 1000) / speed,
});
const right = (from = 0, to = 16) => beats.slice(from, to).map((b) => key(72, b / 2));
const left = () => [0, 4, 8, 12].map((b) => key(60, b / 2));
const logOf = (keys: TakeLog["keys"], more: Partial<TakeLog> = {}): TakeLog => {
  const { speed = 1, transpose = 0 } = more;
  return {
    song: notes.map((n) => ({
      note: { ...n, midi: n.midi + transpose },
      at: T0 + (n.startSeconds * 1000) / speed,
    })),
    keys: [...keys].sort((a, b) => a.at - b.at),
    pedal: [],
    speed,
    transpose,
    end: T0 + 8000 / speed,
    cut: false,
    ...more,
  };
};
const take = (keys: TakeLog["keys"], more: Partial<TakeLog> = {}, at = "2027-01-01T10:00:00Z") =>
  takeFrom(logOf(keys, more), { id: at, at, version: "original" })!;

describe("putting a take together", () => {
  it("is of both hands when both are played, and of one when only that is", () => {
    expect(take([...right(), ...left()])).toMatchObject({
      hands: ["left", "right"],
      result: { score: 100, correct: 20 },
    });
    expect(take(right())).toMatchObject({ hands: ["right"], result: { score: 100, missed: 0 } });
  });

  it("counts missed notes and wrong keys, at the time and pitch of the song", () => {
    const keys = right().filter((_, i) => i !== 5);
    const t = take([...keys.map((k) => ({ ...k, midi: k.midi + 2 })), key(68, 3.1)], {
      transpose: 2,
    });
    expect(t.result).toMatchObject({ correct: 15, missedNotes: ["r5"], wrong: 1 });
    expect(t.result.wrongKeys).toEqual([{ midi: 66, seconds: 3.1 }]);
    expect(t.notes[0]).toMatchObject({ midi: 72, start: 0, end: 0.4 });
  });

  it("follows the speed it was played at", () => {
    const t = take(
      beats.map((b) => key(72, b / 2, 0.5)),
      { speed: 0.5 }
    );
    expect(t).toMatchObject({ tempoPct: 50, to: 8 });
    expect(t.notes[15]).toMatchObject({ start: 7.5, end: 7.9 });
  });

  it("covers only what was played", () => {
    const late = take(right(4)); // came in at the second bar
    expect(late).toMatchObject({ from: 2, result: { score: 100, correct: 12 } });
    const gaveUp = take(right(0, 6));
    expect(gaveUp.result).toMatchObject({ score: 100, correct: 6 });
    expect(gaveUp.to).toBeCloseTo(2.5);
    // Paused just as a note started: it isn't missed
    const paused = take(right(0, 9), { end: T0 + 4600, cut: true });
    expect(paused.result.missed).toBe(0);
  });

  it("isn't made of a few keys, nor of a count-in", () => {
    expect(takeFrom(logOf(right(0, 3)), { id: "", at: "", version: "original" })).toBeNull();
    const counting = take([{ ...key(50, 0), at: T0 - 900 }, ...right()]);
    expect(counting.notes).toHaveLength(16);
  });

  it("takes a Test's own hands and result", () => {
    const { result } = take(right());
    const t = take(right(0, 4), { test: { hands: ["left"], result: { ...result, score: 42 } } });
    expect(t).toMatchObject({ test: true, hands: ["left"], result: { score: 42 } });
  });
});

describe("looking at takes", () => {
  const bars = playedBars(doc);
  const good = take(right(), {}, "2027-01-01T10:00:00Z");
  const worse = take(
    right().filter((_, i) => i < 4 || i > 5),
    {},
    "2026-12-31T10:00:00Z"
  );

  it("knows each key's hand, and which were wrong", () => {
    const t = take([...right(), ...left(), key(61, 2.2)]);
    const { notes: mine, wrong } = takeAsNotes(t, doc);
    expect(mine.filter((n) => n.midi === 60).every((n) => n.hand === "left")).toBe(true);
    expect([...wrong].map((id) => mine.find((n) => n.id === id)!.midi)).toEqual([61]);
  });

  it("scores each bar, and says which got better", () => {
    expect([...barScores(worse, doc, bars).values()]).toEqual([100, 50, 100, 100]);
    const c = compareTakes(good, worse, doc);
    expect(c).toMatchObject({ then: worse, now: good, improved: 1 });
    expect(c.bars[1]).toEqual({ bar: 1, then: 50, now: 100 });
    const half = take(right(8), {}, "2027-01-02T10:00:00Z");
    expect(compareTakes(half, good, doc).bars[0]).toEqual({ bar: 0, then: 100, now: null });
  });

  it("compares with the one before, or the next when there's none", () => {
    expect(takeToCompare(good, [good, worse])).toBe(worse);
    expect(takeToCompare(worse, [good, worse])).toBe(good);
    expect(takeToCompare(good, [good])).toBeNull();
  });

  it("says when and how it was played", () => {
    const now = new Date(2027, 0, 1, 20);
    expect(takeDate(new Date(2027, 0, 1, 9).toISOString(), now)).toMatch(/^Today, /);
    expect(takeDate(new Date(2026, 11, 31, 9).toISOString(), now)).toMatch(/^Yesterday, /);
    expect(takeInfo(good, doc, bars)).toBe("Right hand · 100% speed");
    expect(takeInfo(take(right(4)), doc, bars)).toBe("Right hand · 100% speed · bars 2-4");
  });

  it("come back from a backup once each, without the damaged ones", () => {
    const back = JSON.parse(JSON.stringify([good, worse])) as Take[];
    expect(checkedTakes(back)).toEqual(back);
    expect(checkedTakes([{ ...good, notes: [{ midi: "x" }] }, { ...good, hands: [] }, 3])).toEqual(
      []
    );
    expect(checkedTakes(undefined)).toEqual([]);
    expect(mergeTakes([good], back).map((t) => t.at)).toEqual([worse.at, good.at]);
  });
});

describe("writing down what's played", () => {
  const logs: TakeLog[] = [];
  let wanted = true;
  let clock = 0;
  const state = (status: "playing" | "paused" | "stopped") => {
    (syncEngine.state as { status: string }).status = status;
    bus.emit("transport:stateChange", { status, seconds: 0 });
  };
  const press = (midi: number) => bus.emit("input:note:on", { midi, velocity: 80 });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    logs.length = 0;
    clock = 1000;
    wanted = true;
    const stop = startTakeRecorder({
      wanted: () => wanted,
      transpose: () => 0,
      total: () => 8,
      onLog: (l) => logs.push(l),
    });
    return () => {
      stop();
      (syncEngine.state as { status: string }).status = "stopped";
      vi.useRealTimers();
      vi.restoreAllMocks();
    };
  });

  it("goes from Play to a pause, with the keys and the pedal", () => {
    press(50); // before Play
    state("playing");
    bus.emit("note:on", notes[0]!);
    bus.emit("input:note:on", { midi: 72, velocity: 80, audition: true }); // only heard
    press(72);
    bus.emit("input:sustain", { down: true });
    clock = 1400;
    bus.emit("input:note:off", { midi: 72 });
    state("paused");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      keys: [{ midi: 72, at: 1000, up: 1400 }],
      pedal: [{ at: 1000, up: null }],
      end: 1400,
      cut: true,
    });
    bus.emit("input:sustain", { down: false });
  });

  it("waits a moment for the last notes of the song", () => {
    state("playing");
    bus.emit("note:on", notes[19]!); // 7.5 s in
    clock = 1450;
    state("stopped");
    expect(logs).toHaveLength(0);
    clock = 1500;
    press(72);
    vi.advanceTimersByTime(300);
    expect(logs[0]).toMatchObject({ cut: false, end: 1450, keys: [{ at: 1500 }] });
  });

  it("starts again when a loop goes round, with a key pressed just before", () => {
    state("playing");
    bus.emit("note:on", notes[0]!);
    press(72);
    clock = 1950;
    press(60);
    clock = 2000;
    bus.emit("transport:seek", { seconds: 0 });
    bus.emit("note:on", notes[0]!);
    clock = 2500;
    state("paused");
    expect(logs.map((l) => l.keys.map((k) => k.midi))).toEqual([[72, 60], [60]]);
  });

  it("writes nothing when it isn't wanted, or nobody plays", () => {
    wanted = false;
    state("playing");
    bus.emit("note:on", notes[0]!);
    press(72);
    state("paused");
    wanted = true;
    state("playing");
    bus.emit("note:on", notes[0]!);
    state("paused");
    expect(logs).toEqual([]);
  });
});

describe("listening to a take", () => {
  const app = () => useAppStore.getState();
  const mine = take(right(0, 12));

  beforeEach(() => {
    vi.spyOn(syncEngine, "seek").mockImplementation(() => {});
    const play = vi.spyOn(syncEngine, "play").mockResolvedValue();
    const instead = vi.spyOn(syncEngine, "playInstead");
    useAppStore.setState({ document: doc, testState: null, testReview: null, videoOn: false });
    app().setLoopPoints(1, 3);
    app().setTempoMultiplier(0.8);
    app().setWaitMode(true);
    useTakes.setState({ last: mine, kept: [] });
    useTakes.getState().listen(mine);
    return () => {
      useTakes.getState().close();
      play.mockRestore();
      instead.mockRestore();
      vi.restoreAllMocks();
    };
  });

  it("plays it at its speed, with the mistakes marked, and puts everything back", () => {
    expect(app()).toMatchObject({ tempoMultiplier: 1, loopStart: null, waitMode: false });
    expect(app()).toMatchObject({ reviewOpen: true, testReview: { docId: "song" } });
    expect(vi.mocked(syncEngine.playInstead).mock.lastCall![0]).toHaveLength(12);
    useTakes.getState().close();
    expect(app()).toMatchObject({ tempoMultiplier: 0.8, loopStart: 1, loopEnd: 3, waitMode: true });
    expect(app()).toMatchObject({ reviewOpen: false, testReview: null });
    expect(vi.mocked(syncEngine.playInstead).mock.lastCall![0]).toBeNull();
  });

  it("plays the song or both instead", () => {
    useTakes.getState().setHear("song");
    expect(vi.mocked(syncEngine.playInstead).mock.lastCall![0]).toBeNull();
    useTakes.getState().setHear("both");
    expect(vi.mocked(syncEngine.playInstead).mock.lastCall![0]).toHaveLength(12 + notes.length);
  });

  it("is kept, deleted, and left behind with the song", async () => {
    await useTakes.getState().keep();
    expect(useTakes.getState()).toMatchObject({ last: null, kept: [mine] });
    expect(useTakes.getState().listening).not.toBeNull();
    await useTakes.getState().remove(mine.id);
    expect(useTakes.getState()).toMatchObject({ kept: [], listening: null });
    useTakes.setState({ last: mine });
    useAppStore.setState({ document: { ...doc, id: "other" } });
    expect(useTakes.getState().last).toBeNull();
  });
});
