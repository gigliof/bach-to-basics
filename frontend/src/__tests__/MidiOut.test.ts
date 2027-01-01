import type { NoteEvent } from "@bach-to-basics/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "../engine/AudioEngine";
import { channelFor, MidiOut, outputFor } from "../engine/MidiOut";

const sampled = { ready: Promise.resolve(), start: vi.fn(), stop: vi.fn() };
vi.mock("smplr", () => ({
  SplendidGrandPiano: () => sampled,
  Soundfont: vi.fn(),
  ElectricPiano: vi.fn(),
  HttpStorage: {},
}));

const ON = 0x90;
const OFF = 0x80;

/** A piano that writes down what it's told */
function piano() {
  const heard: number[][] = [];
  return { heard, out: new MidiOut({ send: (m) => heard.push(m) }) };
}
const note = (id: string, midi: number, velocity = 80) => ({ id, midi, velocity }) as NoteEvent;

describe("a MIDI piano playing the app's notes", () => {
  it("presses and lets go of the keys", () => {
    const { heard, out } = piano();
    out.start("a", 60, 80);
    out.stop("a");
    out.stop("a"); // already up
    expect(heard).toEqual([
      [ON, 60, 80],
      [OFF, 60, 0],
    ]);
  });

  it("strikes a key again for another note, and holds it until the last lets go", () => {
    const { heard, out } = piano();
    out.start("left", 60, 80);
    out.start("right", 60, 90);
    out.stop("left");
    expect(heard).toEqual([
      [ON, 60, 80],
      [OFF, 60, 0],
      [ON, 60, 90],
    ]);
    out.stop("right");
    expect(heard.at(-1)).toEqual([OFF, 60, 0]);
  });

  it("only sends velocities that sound", () => {
    const { heard, out } = piano();
    [0, 40.6, 200].forEach((v, i) => out.start(`${i}`, 60 + i, v));
    expect(heard.map((m) => m[2])).toEqual([1, 41, 127]);
  });

  it("leaves no key down", () => {
    const { heard, out } = piano();
    out.start("a", 60, 80);
    out.start("b", 64, 80);
    out.stopAll();
    expect(heard.slice(2)).toEqual([
      [OFF, 60, 0],
      [OFF, 64, 0],
    ]);
  });

  it("doesn't stop the app when it's unplugged", () => {
    const out = new MidiOut({
      send: () => {
        throw new Error("InvalidStateError");
      },
    });
    expect(() => {
      out.start("a", 60, 80);
      out.stopAll();
    }).not.toThrow();
  });
});

describe("a phrase to answer, on the piano", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const phrase = [
    { midi: 60, at: 0, duration: 0.5 },
    { midi: 64, at: 0.5, duration: 0.5 },
  ];

  it("is played in time", () => {
    const { heard, out } = piano();
    out.playPhrase(phrase);
    vi.advanceTimersByTime(400);
    expect(heard).toEqual([[ON, 60, 85]]);
    vi.advanceTimersByTime(700);
    expect(heard.slice(1)).toEqual([
      [OFF, 60, 0],
      [ON, 64, 85],
      [OFF, 64, 0],
    ]);
  });

  it("can be cut short, without the rest", () => {
    const { heard, out } = piano();
    out.playPhrase(phrase);
    vi.advanceTimersByTime(100);
    out.stopPhrase();
    vi.advanceTimersByTime(2000);
    expect(heard).toEqual([
      [ON, 60, 85],
      [OFF, 60, 0],
    ]);
  });
});

describe("choosing who makes the sound", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "running";
        resume = () => Promise.resolve();
      }
    );
    sampled.start.mockClear();
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("is the app's instrument, until the piano is connected and chosen", async () => {
    const { heard, out } = piano();
    const audio = new AudioEngine();
    await audio.load();
    audio.setMidiOut(out);
    audio.playNote(note("a", 60));
    expect([sampled.start.mock.calls.length, heard.length]).toEqual([1, 0]);

    audio.setOnPiano(true);
    audio.playNote(note("b", 62));
    audio.playMidi(64);
    audio.stopNote(64);
    expect(sampled.start).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([
      [ON, 62, 80],
      [ON, 64, 90],
      [OFF, 64, 0],
    ]);
  });

  it("is the app's again when the piano is gone, with no key left down", async () => {
    const { heard, out } = piano();
    const audio = new AudioEngine();
    await audio.load();
    audio.setOnPiano(true);
    audio.setMidiOut(out);
    audio.playNote(note("a", 60));
    audio.setMidiOut(null);
    expect(heard.at(-1)).toEqual([OFF, 60, 0]);
    await audio.load();
    audio.playNote(note("b", 62));
    expect(sampled.start).toHaveBeenCalledTimes(1);
  });

  it("doesn't wait for the app's sounds to download", async () => {
    const audio = new AudioEngine();
    audio.setOnPiano(true);
    audio.setMidiOut(piano().out);
    await audio.load();
    expect(audio.loaded).toBe(false);
  });
});

describe("the channel that plays the piano's own sound", () => {
  it.each([
    ["FP-90X", "Roland", 4],
    ["FP-90X MIDI 1 Bluetooth", "", 4],
    ["FP-30", "", 4],
    ["Roland Digital Piano", "", 4],
    ["Digital Piano", "Roland", 4],
    ["Digital Piano", "CASIO", 1],
    ["P-125", "Yamaha", 1],
    ["FP-900", "", 1],
  ])("%s, by %s: %i", (name, manufacturer, channel) => {
    expect(channelFor({ name, manufacturer })).toBe(channel);
  });

  it("is the one the notes go to", () => {
    const heard: number[][] = [];
    const out = new MidiOut({ send: (m) => heard.push(m) }, 4);
    out.start("a", 60, 80);
    out.stop("a");
    expect(heard).toEqual([
      [0x93, 60, 80],
      [0x83, 60, 0],
    ]);
  });
});

describe("finding a piano's output", () => {
  const outputs = ["Synth", "FP-90X", "Stage MIDI OUT", "MIDIOUT2 (Pad)"].map((name) => ({ name }));
  it.each([
    ["FP-90X", "FP-90X"],
    ["Stage MIDI IN", "Stage MIDI OUT"],
    ["MIDIIN2 (Pad)", "MIDIOUT2 (Pad)"],
    ["Knobs only", undefined],
  ])("%s: %s", (input, output) => {
    expect(outputFor(input, outputs)?.name).toBe(output);
  });
});
