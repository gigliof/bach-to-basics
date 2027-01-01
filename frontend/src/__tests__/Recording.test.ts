import { Midi } from "@tonejs/midi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hearNotes, midiOf } from "../engine/Recording";
import { HOP, KEPT, KEYS, momentsIn, RATE, secondsAt, toNotes } from "../utils/heardNotes";
import type { HearAnswer, HearRequest } from "../workers/hearNotes.worker";

const A4 = 69 - 21;

/** What the model says of keys held `from` one moment `to` another */
function model(moments: number, held: [key: number, from: number, to: number, struck?: number][]) {
  const sounding = new Float32Array(moments * KEYS);
  const struck = new Float32Array(moments * KEYS);
  for (const [key, from, to, sure = 0.9] of held) {
    for (let m = from; m < to; m++) sounding[m * KEYS + key] = 0.8;
    struck[from * KEYS + key] = sure;
  }
  return [sounding, struck, moments] as const;
}

describe("toNotes", () => {
  it("finds the keys struck, from when to when and how loud", () => {
    const notes = toNotes(
      ...model(120, [
        [A4, 10, 40],
        [A4 + 4, 20, 60],
      ])
    );
    expect(notes.map((n) => n.midi)).toEqual([69, 73]);
    expect(notes[0]!.start).toBeCloseTo((10 * 256) / RATE);
    expect(notes[0]!.end).toBeCloseTo((40 * 256) / RATE);
    expect(notes[0]!.velocity).toBe(102);
  });

  it("splits a key struck again while it sounds", () => {
    const notes = toNotes(
      ...model(120, [
        [A4, 10, 40],
        [A4, 40, 70],
      ])
    );
    expect(notes).toHaveLength(2);
    expect(notes[0]!.end).toBeCloseTo(notes[1]!.start);
  });

  it("leaves out what's too short, and what the model wasn't sure of", () => {
    expect(toNotes(...model(120, [[A4, 10, 14]]))).toEqual([]);
    const [sounding, struck] = model(120, [[A4, 10, 40]]);
    expect(
      toNotes(
        sounding.map((v) => v / 4),
        struck.map((v) => v / 2),
        120
      )
    ).toEqual([]);
  });

  it("keeps a key that sounds without a sure strike", () => {
    // Another key's rise is the steepest, so this one isn't taken for a strike
    const [sounding, struck] = model(200, [[A4, 10, 40]]);
    for (let m = 100; m < 150; m++)
      sounding[m * KEYS + 20] = 0.4 * Math.min(1, (m - 99) / 10) + 0.1;
    const notes = toNotes(sounding, struck, 200);
    expect(notes.map((n) => n.midi)).toEqual([69, 41]);
  });

  it("hears nothing in silence", () => {
    expect(toNotes(...model(50, []))).toEqual([]);
  });
});

describe("the model's moments", () => {
  it("stay in time through a long recording", () => {
    // Every window starts where the sound for it was cut
    for (const window of [1, 60, 400])
      expect(secondsAt(window * KEPT)).toBeCloseTo((window * HOP) / RATE, 6);
    expect(secondsAt(momentsIn(RATE * 600))).toBeCloseTo(600, 0);
  });
});

describe("midiOf", () => {
  it("writes the notes at their times", () => {
    const { tracks } = new Midi(midiOf([{ midi: 60, start: 1.234, end: 2, velocity: 90 }]));
    const [note] = tracks[0]!.notes;
    expect(note!.midi).toBe(60);
    expect(note!.time).toBeCloseTo(1.234, 2);
    expect(note!.duration).toBeCloseTo(0.766, 2);
    expect(Math.round(note!.velocity * 127)).toBe(90);
  });
});

describe("hearNotes", () => {
  const NOTES = [{ midi: 60, start: 0, end: 1, velocity: 90 }];

  class FakeWorker {
    onmessage: ((e: { data: HearAnswer }) => void) | null = null;
    onerror = null;
    chip = "";
    stopped = false;
    postMessage({ chip }: HearRequest) {
      this.chip = chip;
    }
    terminate() {
      this.stopped = true;
    }
    say(data: HearAnswer) {
      this.onmessage?.({ data });
    }
  }
  let workers: FakeWorker[];
  const listen = (onProgress = (_: number) => {}) =>
    hearNotes(new Float32Array(1), onProgress, () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    });

  beforeEach(() => {
    workers = [];
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("uses the graphics chip alone while it answers", async () => {
    const heard = listen();
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(6000);
      workers[0]!.say({ progress: i / 4 });
    }
    workers[0]!.say({ notes: NOTES });
    expect(await heard).toEqual(NOTES);
    expect(workers.map((w) => w.chip)).toEqual(["webgl"]);
  });

  it("starts the processor too when the graphics chip is silent, and stops both", async () => {
    const seen: number[] = [];
    const heard = listen((p) => seen.push(p));
    vi.advanceTimersByTime(8000);
    expect(workers.map((w) => w.chip)).toEqual(["webgl", "wasm"]);
    workers[1]!.say({ progress: 0.5 });
    workers[0]!.say({ progress: 0 });
    workers[0]!.say({ progress: 0.8 });
    workers[0]!.say({ notes: NOTES });
    expect(await heard).toEqual(NOTES);
    // The bar never goes back
    expect(seen).toEqual([0.5, 0.8]);
    expect(workers.every((w) => w.stopped)).toBe(true);
  });

  it("goes on with the processor when there's no graphics chip", async () => {
    const heard = listen();
    workers[0]!.say({ error: "No webgl here" });
    workers[1]!.say({ notes: NOTES });
    expect(await heard).toEqual(NOTES);
  });

  it("gives up when neither can", async () => {
    const both = listen();
    workers[0]!.say({ error: "no" });
    workers[1]!.say({ error: "no" });
    await expect(both).rejects.toThrow("Couldn't listen");

    workers = [];
    const silent = listen();
    vi.advanceTimersByTime(8000);
    workers[1]!.say({ error: "no" });
    vi.advanceTimersByTime(60_000);
    await expect(silent).rejects.toThrow("Couldn't listen");
  });
});
