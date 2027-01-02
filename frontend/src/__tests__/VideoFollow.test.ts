import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";

const transport = vi.hoisted(() => ({
  seconds: 0,
  bpm: { value: 120 },
  state: "stopped",
  cancel: vi.fn(),
  start: vi.fn(),
  pause: vi.fn(),
  stop: vi.fn(),
  scheduleRepeat: vi.fn(),
  scheduleOnce: vi.fn(),
}));
vi.mock("tone", () => ({
  getTransport: () => transport,
  start: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../engine/AudioEngine", () => ({
  AudioEngine: class {
    load = vi.fn().mockResolvedValue(undefined);
    wake = vi.fn().mockResolvedValue(undefined);
    suspend = vi.fn().mockResolvedValue(undefined);
    playNote = vi.fn();
    stopScheduledNote = vi.fn();
    stopAll = vi.fn();
    setQuiet = vi.fn();
  },
}));
const raf = vi.hoisted(() => ({ next: 1, live: new Map<number, () => void>() }));
vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
  raf.live.set(raf.next, cb);
  return raf.next++;
});
vi.stubGlobal("cancelAnimationFrame", (id: number) => raf.live.delete(id));

import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";

const note = (id: string, start: number, hand: NoteEvent["hand"] = "right"): NoteEvent => ({
  id,
  midi: 60,
  pitch: "C4",
  startTick: 0,
  durationTick: 480,
  startSeconds: start,
  endSeconds: start + 0.5,
  hand,
  finger: null,
  velocity: 80,
  channel: 0,
});
const doc = {
  id: "t",
  title: "t",
  notes: [note("a", 0), note("b", 1, "left"), note("c", 2), note("d", 8)],
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 10,
} as unknown as MusicDocument;

/** The piece starts 5 s into the video, at half its speed */
const map = {
  toPiece: (t: number) => (t - 5) / 2,
  toVideo: (s: number) => s * 2 + 5,
};
const video = {
  time: 0,
  play: vi.fn(),
  pause: vi.fn(),
  seek: vi.fn((s: number) => void (video.time = s)),
  setRate: vi.fn(),
};
const audio = syncEngine.audio as unknown as Record<string, ReturnType<typeof vi.fn>>;

let log: string[] = [];
bus.on("note:on", (n) => log.push(`+${n.id}`));
bus.on("note:off", (n) => log.push(`-${n.id}`));

/** The video gets to here, and a frame is drawn */
function frameAt(time: number) {
  video.time = time;
  const frames = [...raf.live.values()];
  raf.live.clear();
  frames.forEach((cb) => cb());
}

describe("following a video", () => {
  beforeEach(async () => {
    syncEngine.followVideo(null);
    syncEngine.setLoopPoints(null, null);
    syncEngine.setTempoMultiplier(1);
    syncEngine.setActiveHands(new Set(["left", "right"]));
    syncEngine.setVideoPiano(false);
    await syncEngine.loadDocument(doc);
    vi.clearAllMocks();
    video.time = 0;
    syncEngine.followVideo(video);
    syncEngine.setVideoMap(map);
    log = [];
  });

  const start = async () => {
    await syncEngine.play();
    syncEngine.onVideoPlaying();
  };

  it("starts a little before the first bar, and waits for it", async () => {
    expect(video.seek).toHaveBeenLastCalledWith(4);
    await start();
    expect(video.play).toHaveBeenCalled();
    expect(transport.start).not.toHaveBeenCalled();
    frameAt(4.5);
    expect(log).toEqual([]);
    frameAt(5.01);
    expect(log).toEqual(["+a"]);
    expect(syncEngine.state.currentSeconds).toBeCloseTo(0.005);
  });

  it("is playing only once the video is", async () => {
    await syncEngine.play();
    expect(syncEngine.state.status).toBe("stopped");
    syncEngine.onVideoPlaying();
    expect(syncEngine.state.status).toBe("playing");
    syncEngine.onVideoPaused();
    expect(syncEngine.state.status).toBe("paused");
    expect(raf.live.size).toBe(0);
  });

  it("shows the notes, and keeps the app's piano silent unless asked", async () => {
    await start();
    for (const t of [5, 6.1, 7]) frameAt(t);
    expect(log).toEqual(["+a", "-a", "+b"]);
    expect(audio.playNote).not.toHaveBeenCalled();
    syncEngine.setVideoPiano(true);
    for (const t of [8, 9]) frameAt(t);
    expect(audio.playNote).toHaveBeenCalledTimes(1);
  });

  it("leaves out a hand that's off", async () => {
    syncEngine.setActiveHands(new Set(["right"]));
    await start();
    for (const t of [5, 7, 8.9, 9.1]) frameAt(t);
    expect(log).toEqual(["+a", "-a", "+c"]);
  });

  it("goes where the video is taken, without playing what's in between", async () => {
    await start();
    frameAt(5);
    frameAt(20.9);
    expect(syncEngine.state.currentSeconds).toBeCloseTo(7.95);
    frameAt(21.1);
    expect(log).toEqual(["+a", "+d"]);
    frameAt(9);
    expect(log).toEqual(["+a", "+d", "+c"]);
  });

  it("doesn't play a note twice when the time is corrected a little", async () => {
    await start();
    for (const t of [5, 6, 7.02, 6.98, 7.03]) frameAt(t);
    expect(log.filter((l) => l === "+b")).toHaveLength(1);
  });

  it("takes the video along on a seek, a loop and a change of speed", async () => {
    syncEngine.seek(3);
    expect(video.seek).toHaveBeenLastCalledWith(11);
    syncEngine.setTempoMultiplier(0.6);
    expect(video.setRate).toHaveBeenLastCalledWith(0.6);
    syncEngine.setLoopPoints(1, 4);
    await start();
    frameAt(12.9);
    frameAt(13);
    expect(video.seek).toHaveBeenLastCalledWith(7);
    expect(syncEngine.state.status).toBe("playing");
    log = [];
    frameAt(7);
    expect(log).toEqual(["+b"]);
  });

  it("stops at the end, back at the start", async () => {
    await start();
    for (const t of [24, 24.5, 25]) frameAt(t);
    expect(video.pause).toHaveBeenCalled();
    expect(video.seek).toHaveBeenLastCalledWith(4);
    expect(syncEngine.state).toMatchObject({ status: "stopped", currentSeconds: 0 });
    // The video says it paused: still stopped
    syncEngine.onVideoPaused();
    expect(syncEngine.state.status).toBe("stopped");
    expect(raf.live.size).toBe(0);
  });

  it("stays put until its bars are matched", async () => {
    syncEngine.setVideoMap(null);
    await start();
    expect(syncEngine.state.status).toBe("playing");
    expect(raf.live.size).toBe(0);
    video.seek.mockClear();
    syncEngine.seek(2); // shows the bar to tap next
    expect(video.seek).not.toHaveBeenCalled();
    syncEngine.setVideoMap(map);
    frameAt(9.2);
    expect(syncEngine.state.currentSeconds).toBeCloseTo(2.1);
  });

  it("plays by itself again from there once the video is gone", async () => {
    await start();
    frameAt(5);
    frameAt(6);
    syncEngine.followVideo(null);
    expect(video.pause).toHaveBeenCalled();
    expect(syncEngine.state).toMatchObject({ status: "paused", currentSeconds: 0.5 });
    await syncEngine.play();
    expect(transport.start).toHaveBeenCalled();
    syncEngine.stop();
  });
});
