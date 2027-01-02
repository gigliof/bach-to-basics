import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";

// ── Fake Tone transport: records scheduleOnce callbacks so tests can fire them
// in time order, the way Tone would during playback.
type Scheduled = { delay: number; seq: number; cb: () => void; fired: boolean };
const sched = vi.hoisted(() => ({ items: [] as Scheduled[], seq: 0 }));
const transport = vi.hoisted(() => ({
  seconds: 0,
  bpm: { value: 120 },
  state: "started",
  // Like Tone: cancel() drops every pending scheduled event
  cancel: vi.fn(() => sched.items.forEach((s) => (s.fired = true))),
  start: vi.fn(),
  pause: vi.fn(),
  stop: vi.fn(),
  scheduleRepeat: vi.fn(),
  scheduleOnce: vi.fn((cb: () => void, time: string) => {
    sched.items.push({ delay: Number(time.replace("+", "")), seq: sched.seq++, cb, fired: false });
    return sched.items.length;
  }),
}));

vi.mock("tone", () => ({
  getTransport: () => transport,
  start: vi.fn().mockResolvedValue(undefined),
  Synth: class {
    toDestination() {
      return this;
    }
    triggerAttackRelease() {}
  },
}));

vi.mock("../engine/AudioEngine", () => ({
  AudioEngine: class {
    load = vi.fn().mockResolvedValue(undefined);
    wake = vi.fn().mockResolvedValue(undefined);
    suspend = vi.fn().mockResolvedValue(undefined);
    playNote = vi.fn();
    playMidi = vi.fn();
    stopNote = vi.fn();
    stopScheduledNote = vi.fn();
    stopAll = vi.fn();
    setQuiet = vi.fn();
    setInstrument = vi.fn().mockResolvedValue(undefined);
  },
}));

// The engine's frame loop uses requestAnimationFrame, which Node lacks
const raf = vi.hoisted(() => ({ next: 1, live: new Set<number>() }));
vi.stubGlobal("requestAnimationFrame", () => {
  const id = raf.next++;
  raf.live.add(id);
  return id;
});
vi.stubGlobal("cancelAnimationFrame", (id: number) => raf.live.delete(id));

import { syncEngine } from "../engine/SyncEngine";
import bus from "../engine/EventBus";
import { startTestRun } from "../engine/TestRun";
import { startWaitRun } from "../engine/WaitRun";
import { playScore } from "../utils/scoreDocument";

/** Fire every not-yet-fired event due at or before `delay`, in time then insertion order. */
function runUntil(delay: number) {
  const due = sched.items
    .filter((s) => !s.fired && s.delay <= delay + 1e-9)
    .sort((a, b) => a.delay - b.delay || a.seq - b.seq);
  for (const s of due) {
    if (syncEngine.state.status === "waiting") break; // transport paused
    s.fired = true;
    s.cb();
  }
}

const note = (
  id: string,
  midi: number,
  start: number,
  hand: NoteEvent["hand"] = "right",
  dur = 0.5
): NoteEvent => ({
  id,
  midi,
  pitch: "C4",
  startTick: 0,
  durationTick: 480,
  startSeconds: start,
  endSeconds: start + dur,
  hand,
  finger: null,
  velocity: 80,
  channel: 0,
});

const doc = (notes: NoteEvent[]): MusicDocument => ({
  id: "t",
  title: "t",
  sourceType: "midi",
  musicXml: null,
  midiBuffer: null,
  notes,
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 30,
  ppq: 480,
  keySignature: null,
  youtubeId: null,
  youtubeSyncOffset: 0,
  fingeringVersion: "none",
});

type Internals = { _state: { status: string; currentSeconds: number }; onTick(s: number): void };
const eng = syncEngine as unknown as Internals;
const audio = syncEngine.audio as unknown as Record<string, ReturnType<typeof vi.fn>>;

async function setup(notes: NoteEvent[], waitMode = true) {
  await syncEngine.loadDocument(doc(notes));
  syncEngine.setWaitMode(waitMode);
  eng._state.status = "playing";
}

describe("wait mode", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setWaitForHand("both");
    syncEngine.setActiveHands(new Set(["left", "right"]));
    syncEngine.setHandVolume({ left: 1, right: 1 });
    syncEngine.setRequireHeldNotes(false);
    syncEngine.resetLiveInput();
    Object.values(audio).forEach((fn) => fn.mockClear?.());
  });

  it("pauses at each note and resumes when the player hits it", async () => {
    await setup([note("a", 60, 0), note("b", 62, 1), note("c", 64, 2)]);
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(61, 80); // wrong note
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(60, 80);
    expect(syncEngine.state.status).toBe("playing");
    runUntil(1);
    expect(syncEngine.state.status).toBe("waiting"); // next note pauses again
    syncEngine.onMidiInput(62, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("pauses for notes that entered the 5 s lookahead during normal playback", async () => {
    await setup([note("a", 60, 10)]);
    eng.onTick(5); // scheduled 5 s early
    runUntil(4.9);
    expect(syncEngine.state.status).toBe("playing");
    runUntil(5); // playback reaches the onset
    expect(syncEngine.state.status).toBe("waiting");
  });

  it("needs every note of a chord before resuming", async () => {
    await setup([note("c", 60, 0), note("e", 64, 0), note("g", 67, 0)]);
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(60, 80);
    syncEngine.onMidiInput(64, 80);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(67, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("waits for the transposed pitch", async () => {
    await setup([note("a", 60, 0)]);
    syncEngine.setTranspose(2);
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(60, 80);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(62, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("accepts a note hit slightly before the pause point", async () => {
    await setup([note("a", 60, 1)]);
    eng.onTick(0);
    syncEngine.onMidiInput(60, 80); // player is a hair early
    runUntil(1);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("only waits for the selected hand, and still plays the other hand", async () => {
    await setup([note("r", 72, 0, "right"), note("l", 48, 0, "left")]);
    syncEngine.setWaitForHand("right");
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(48, 80); // left-hand note doesn't count
    expect(syncEngine.state.status).toBe("waiting");
    const played = audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).id);
    expect(played).toEqual([]); // transport paused before the group's note-ons
    syncEngine.onMidiInput(72, 80);
    runUntil(0);
    expect(audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).id)).toEqual(["l"]);
  });

  it("doesn't play target notes through the app (the player plays them)", async () => {
    await setup([note("a", 60, 0)]);
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(60, 80);
    runUntil(0);
    expect(audio.playNote).not.toHaveBeenCalled();
  });

  it("resumes when wait mode is turned off while waiting", async () => {
    await setup([note("a", 60, 0)]);
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.setWaitMode(false);
    expect(syncEngine.state.status).toBe("playing");
  });
});

describe("wait mode: require held notes", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setWaitForHand("both");
    syncEngine.setActiveHands(new Set(["left", "right"]));
    syncEngine.resetLiveInput();
    syncEngine.setRequireHeldNotes(true);
  });

  // Left-hand chord held for 2 s while the right hand plays at 0 and 1 s
  const piece = () => [
    note("c", 48, 0, "left", 2),
    note("e", 52, 0, "left", 2),
    note("r1", 72, 0, "right", 0.5),
    note("r2", 74, 1, "right", 0.5),
  ];

  async function playFirstBeat() {
    await setup(piece());
    eng.onTick(0);
    runUntil(0);
    [48, 52, 72].forEach((m) => syncEngine.onMidiInput(m, 80));
    expect(syncEngine.state.status).toBe("playing");
  }

  it("continues when the chord is still held at the next note", async () => {
    await playFirstBeat();
    syncEngine.onMidiInputOff(72);
    runUntil(1);
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("pauses until a chord note released early is pressed again", async () => {
    await playFirstBeat();
    syncEngine.onMidiInputOff(48); // let go of the low C too early
    runUntil(1);
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(48, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("counts a note sustained by the pedal as held", async () => {
    await playFirstBeat();
    syncEngine.onSustainInput(true);
    syncEngine.onMidiInputOff(48);
    syncEngine.onMidiInputOff(52);
    runUntil(1);
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("doesn't ask to hold a note that is about to end", async () => {
    // r2 starts at 0.85, 0.15 s before r1 ends: letting go of r1 is normal phrasing
    await setup([note("r1", 72, 0, "right", 1), note("r2", 74, 0.85, "right", 0.5)]);
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(72, 80);
    syncEngine.onMidiInputOff(72);
    runUntil(0.85);
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("ignores the other hand's notes when waiting for one hand", async () => {
    await setup(piece());
    syncEngine.setWaitForHand("right");
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(72, 80);
    runUntil(1); // left chord is the app's part: nobody is holding it
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("is off by default: releasing early doesn't pause", async () => {
    syncEngine.setRequireHeldNotes(false);
    await playFirstBeat();
    syncEngine.onMidiInputOff(48);
    runUntil(1);
    syncEngine.onMidiInput(74, 80);
    expect(syncEngine.state.status).toBe("playing");
  });
});

describe("test mode", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setActiveHands(new Set(["left", "right"]));
    syncEngine.setHandVolume({ left: 1, right: 1 });
    syncEngine.endTest();
    Object.values(audio).forEach((fn) => fn.mockClear?.());
  });

  it("doesn't play the tested hand, but still plays the other", async () => {
    await setup([note("r", 72, 0, "right"), note("l", 48, 0, "left")], false);
    syncEngine.beginTest(new Set(["right"]), 10);
    eng.onTick(0);
    runUntil(0);
    expect(audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).id)).toEqual(["l"]);
  });

  it("still shows the tested notes (note:on fires for them)", async () => {
    const seen: string[] = [];
    const onNote = (n: NoteEvent) => seen.push(n.id);
    bus.on("note:on", onNote);
    await setup([note("r", 72, 0, "right")], false);
    syncEngine.beginTest(new Set(["right"]), 10);
    eng.onTick(0);
    runUntil(0);
    bus.off("note:on", onNote);
    expect(seen).toEqual(["r"]);
  });

  it("signals the end of the tested section and stops, instead of looping", async () => {
    let finished = 0;
    const onFinished = () => finished++;
    bus.on("test:finished", onFinished);
    await setup([note("a", 60, 0)], false);
    syncEngine.setLoopPoints(0, 2);
    syncEngine.beginTest(new Set(["right"]), 2);
    eng.onTick(1);
    expect(finished).toBe(0);
    eng.onTick(2);
    bus.off("test:finished", onFinished);
    syncEngine.setLoopPoints(null, null);
    expect(finished).toBe(1);
    expect(syncEngine.state.status).toBe("stopped");
  });

  it("goes back for another pass when told where, instead of stopping", async () => {
    await setup([note("a", 60, 4)], false);
    syncEngine.beginTest(new Set(["right"]), 6, 4);
    eng.onTick(6);
    expect(syncEngine.state).toMatchObject({ status: "paused", currentSeconds: 4 });
    // That was all: from here it plays as usual
    eng._state.status = "playing";
    eng.onTick(4);
    runUntil(0);
    expect(audio.playNote).toHaveBeenCalled();
  });

  it("leaves out the first note after the section, sounding just as it ends", async () => {
    await setup([note("a", 60, 0), note("b", 62, 2)], false);
    const onFinish = vi.fn();
    startTestRun({
      hands: new Set(["right"]),
      fromSeconds: 0,
      toSeconds: 2,
      onUpdate: () => {},
      onFinish,
      onCancel: () => {},
    });
    await new Promise((r) => setTimeout(r, 0));
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(60, 80);
    runUntil(2);
    eng.onTick(2);
    await vi.waitFor(() => expect(onFinish).toHaveBeenCalled());
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ correct: 1, missed: 0 });
  });

  it("scores a pass in Wait mode by its wrong keys", async () => {
    await setup([note("r", 72, 0, "right"), note("l", 48, 0, "left"), note("s", 74, 1, "right")]);
    syncEngine.setActiveHands(new Set(["right"]));
    const onFinish = vi.fn();
    startWaitRun({
      hands: new Set(["right"]),
      fromSeconds: 0,
      toSeconds: 2,
      onFinish,
      onCancel: () => {},
    });
    await new Promise((r) => setTimeout(r, 0)); // the instrument "loads"
    eng.onTick(0);
    runUntil(0);
    syncEngine.onMidiInput(48, 80); // the other hand's
    syncEngine.onMidiInput(71, 80);
    syncEngine.onMidiInput(72, 80);
    eng._state.currentSeconds = 1;
    runUntil(1);
    syncEngine.onMidiInput(74, 80);
    eng.onTick(2);
    await new Promise((r) => setTimeout(r, 5));
    // Two notes, two wrong keys
    expect(onFinish).toHaveBeenCalledWith({ score: 50, keys: 4 });
    syncEngine.stop();
  });

  it("announces sustain pedal changes once each, and releases it on device reset", () => {
    const events: boolean[] = [];
    const onSustain = ({ down }: { down: boolean }) => events.push(down);
    bus.on("input:sustain", onSustain);
    syncEngine.onSustainInput(true);
    syncEngine.onSustainInput(true); // repeated CC64 value: no new event
    syncEngine.resetLiveInput();
    syncEngine.resetLiveInput();
    bus.off("input:sustain", onSustain);
    expect(events).toEqual([true, false]);
  });

  it("reads the sustain pedal from control change 64 only", () => {
    const events: boolean[] = [];
    const onSustain = ({ down }: { down: boolean }) => events.push(down);
    bus.on("input:sustain", onSustain);
    syncEngine.onControlChange(67, 127); // soft pedal: ignored
    syncEngine.onControlChange(66, 127); // sostenuto: ignored
    syncEngine.onControlChange(64, 127); // sustain down
    syncEngine.onControlChange(64, 90); // half-pedal values above 63 still "down"
    syncEngine.onControlChange(64, 0); // up
    bus.off("input:sustain", onSustain);
    expect(events).toEqual([true, false]);
  });

  it("announces the left pedal once for each press", () => {
    syncEngine.resetLiveInput();
    const events: boolean[] = [];
    const onSoft = ({ down }: { down: boolean }) => events.push(down);
    bus.on("input:soft", onSoft);
    for (const value of [0, 70, 127, 90, 10, 0]) syncEngine.onControlChange(67, value);
    bus.off("input:soft", onSoft);
    expect(events).toEqual([true, false]);
  });

  it("stopping ends the test", async () => {
    await setup([note("r", 72, 0, "right")], false);
    syncEngine.beginTest(new Set(["right"]), 10);
    syncEngine.stop();
    eng._state.status = "playing";
    eng.onTick(0);
    runUntil(0);
    expect(audio.playNote).toHaveBeenCalled(); // back to normal playback
  });
});

describe("idle power saving", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setWaitForHand("both");
    syncEngine.setActiveHands(new Set(["left", "right"]));
    Object.values(audio).forEach((fn) => fn.mockClear?.());
  });
  const loopRunning = () =>
    (syncEngine as unknown as { animFrameId: number | null }).animFrameId !== null;

  it("stops the frame loop while waiting and restarts it when the note is played", async () => {
    await setup([note("a", 60, 0), note("b", 62, 1)]);
    (syncEngine as unknown as { startAnimLoop(): void }).startAnimLoop();
    expect(loopRunning()).toBe(true);
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
    expect(loopRunning()).toBe(false);
    syncEngine.onMidiInput(60, 80);
    expect(syncEngine.state.status).toBe("playing");
    expect(loopRunning()).toBe(true);
  });

  it("restarts the frame loop when wait mode is switched off while waiting", async () => {
    await setup([note("a", 60, 0)]);
    eng.onTick(0);
    runUntil(0);
    expect(loopRunning()).toBe(false);
    syncEngine.setWaitMode(false);
    expect(loopRunning()).toBe(true);
  });

  it("never runs two frame loops at once", async () => {
    await setup([note("a", 60, 0)], false);
    const start = (syncEngine as unknown as { startAnimLoop(): void }).startAnimLoop.bind(
      syncEngine
    );
    raf.live.clear();
    start();
    start();
    expect(raf.live.size).toBe(1);
  });

  it("suspends audio a while after stopping, not before", async () => {
    vi.useFakeTimers();
    try {
      await setup([note("a", 60, 0)], false);
      syncEngine.stop();
      vi.advanceTimersByTime(7000);
      expect(audio.suspend).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1500);
      expect(audio.suspend).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't suspend audio if playback started again", async () => {
    vi.useFakeTimers();
    try {
      await setup([note("a", 60, 0)], false);
      syncEngine.stop();
      eng._state.status = "playing";
      (syncEngine as unknown as { emitState(s: string): void }).emitState("playing");
      vi.advanceTimersByTime(10000);
      expect(audio.suspend).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("scheduled playback audio", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setHandVolume({ left: 1, right: 1 });
    Object.values(audio).forEach((fn) => fn.mockClear?.());
  });

  it("hand volume 0 is silent", async () => {
    await setup([note("l", 48, 0, "left"), note("r", 72, 0, "right")], false);
    syncEngine.setHandVolume({ left: 0, right: 1 });
    eng.onTick(0);
    runUntil(0);
    expect(audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).id)).toEqual(["r"]);
  });

  it("a transpose change during playback applies to notes already scheduled", async () => {
    await setup([note("a", 60, 0), note("b", 62, 2)], false);
    eng.onTick(0); // both notes scheduled (within the 5 s lookahead)
    runUntil(0); // "a" sounds
    eng.onTick(1); // playback has moved on to 1 s
    syncEngine.setTranspose(3); // user transposes mid-playback
    eng.onTick(1); // next clock tick reschedules from 1 s
    runUntil(10);
    const pitches = audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).midi);
    // "a" already sounded at the old pitch; "b" must use the new one
    expect(pitches).toEqual([60, 65]);
  });

  it("releasing a note doesn't cut off an overlapping note of the same pitch", async () => {
    await setup([note("a", 60, 0, "right", 1), note("b", 60, 0.5, "left", 1)], false);
    eng.onTick(0);
    runUntil(1); // a's release
    const released = audio.stopScheduledNote!.mock.calls.map((c) => (c[0] as NoteEvent).id);
    expect(released).toEqual(["a"]); // only a's own voice
    expect(audio.stopNote).not.toHaveBeenCalled(); // never a pitch-wide stop
  });

  // A quarter note C at 60, with a mordent
  const mordent = async (waitMode: boolean) => {
    const xml = `<score-partwise><part id="P1"><measure><attributes><divisions>1</divisions></attributes><sound tempo="60"/><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><notations><ornaments><mordent/></ornaments></notations></note><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note></measure></part></score-partwise>`;
    await syncEngine.loadDocument(playScore("x", "x", xml));
    syncEngine.setWaitMode(waitMode);
    eng._state.status = "playing";
  };

  it("plays a mordent, one key at a time, in the key it's transposed to", async () => {
    await mordent(false);
    syncEngine.setTranspose(2);
    const lit: string[] = [];
    const on = (n: NoteEvent) => lit.push(`+${n.midi}`);
    const off = (n: NoteEvent) => lit.push(`-${n.midi}`);
    bus.on("ornament:on", on);
    bus.on("ornament:off", off);
    eng.onTick(0);
    runUntil(0.5);
    bus.off("ornament:on", on);
    bus.off("ornament:off", off);
    expect(audio.playNote!.mock.calls.map((c) => (c[0] as NoteEvent).midi)).toEqual([62, 61, 62]);
    expect(audio.stopScheduledNote).toHaveBeenCalledTimes(2); // each lets go of the one before
    expect(lit).toEqual(["+61", "-61"]);
  });

  it("asks only for the written note of a mordent, and never to hold it", async () => {
    await mordent(true);
    syncEngine.setRequireHeldNotes(true);
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(60, 80);
    expect(syncEngine.state.status).toBe("playing");
    runUntil(0.9);
    expect(audio.playNote).not.toHaveBeenCalled(); // the player's to play
    syncEngine.onMidiInputOff(60);
    runUntil(1);
    syncEngine.onMidiInput(64, 80);
    expect(syncEngine.state.status).toBe("playing");
    syncEngine.setRequireHeldNotes(false);
  });
});

describe("wait mode with a microphone", () => {
  beforeEach(() => {
    sched.items.length = 0;
    syncEngine.setTranspose(0);
    syncEngine.setWaitForHand("both");
    syncEngine.setActiveHands(new Set(["left", "right"]));
    syncEngine.setRequireHeldNotes(false);
    syncEngine.resetLiveInput();
    syncEngine.setMicrophone({ sound: false });
    return () => syncEngine.setMicrophone(null);
  });
  const target = () => syncEngine.waitTarget()!;

  it("asks for what it waits for, goes on once it's heard, and asks for what's next", async () => {
    await setup([note("a", 60, 0), note("b", 64, 0), note("c", 67, 1)]);
    eng.onTick(0);
    runUntil(0);
    expect(target()).toMatchObject({ at: 0, due: 0, waiting: true, midis: [60, 64] });
    syncEngine.heardKey(target(), 60);
    expect(target().left).toEqual([64]);
    expect(syncEngine.state.status).toBe("waiting");
    syncEngine.onMidiInput(64, 90); // tapped on the screen
    expect(syncEngine.state.status).toBe("playing");
    expect(target()).toMatchObject({ at: 1, waiting: false, midis: [67] });
  });

  it("doesn't stop at notes heard a little before", async () => {
    await setup([note("a", 60, 0), note("b", 62, 1), note("c", 64, 2)]);
    eng.onTick(0);
    runUntil(0);
    syncEngine.heardKey(target(), 60);
    syncEngine.heardKey(target(), 62);
    runUntil(1);
    expect(syncEngine.state.status).toBe("playing");
    expect(target().midis).toEqual([64]);
    runUntil(2);
    expect(syncEngine.state.status).toBe("waiting");
  });

  it("asks in the key it's played in, and only for the hand that waits", async () => {
    await setup([note("l", 48, 0, "left"), note("r", 60, 0)]);
    syncEngine.setTranspose(2);
    syncEngine.setWaitForHand("right");
    expect(target().midis).toEqual([62]);
  });

  it("leaves out what was heard for another place in the song", async () => {
    await setup([note("a", 60, 0), note("b", 60, 1)]);
    eng.onTick(0);
    runUntil(0);
    const before = target();
    syncEngine.seek(0);
    syncEngine.heardKey(before, 60);
    sched.items.length = 0;
    eng._state.status = "playing";
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.state.status).toBe("waiting");
  });

  it("can't tell how long keys are held, so it doesn't ask for it", async () => {
    await setup([note("long", 48, 0, "left", 4), note("b", 62, 1)]);
    syncEngine.setRequireHeldNotes(true);
    eng.onTick(0);
    runUntil(0);
    syncEngine.heardKey(target(), 48);
    runUntil(1);
    syncEngine.heardKey(target(), 62);
    expect(syncEngine.state.status).toBe("playing");
  });

  it("keeps the app quiet only while it listens, and not with headphones", async () => {
    const quiet = () => audio.setQuiet!.mock.lastCall?.[0];
    await setup([note("a", 60, 0)]);
    eng.onTick(0);
    runUntil(0);
    expect(quiet()).toBe(true);
    syncEngine.setMicrophone({ sound: true });
    expect(quiet()).toBe(false);
    syncEngine.setMicrophone({ sound: false });
    expect(quiet()).toBe(true);
    syncEngine.setWaitMode(false);
    expect(quiet()).toBe(false);
  });

  it("stays out of tests: it can't hear a wrong key", async () => {
    await setup([note("a", 60, 0)]);
    eng.onTick(0);
    runUntil(0);
    expect(syncEngine.waitTarget()).not.toBeNull();
    syncEngine.beginTest(new Set(["right"]), 1);
    expect(syncEngine.waitTarget()).toBeNull();
    syncEngine.endTest();
  });
});
