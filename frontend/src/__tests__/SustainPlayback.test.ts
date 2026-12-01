import { describe, expect, it } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import { pedalReleaseTimes } from "../utils/sustainPlayback";

const note = (id: string, midi: number, start: number, end: number): NoteEvent => ({
  id,
  midi,
  pitch: "",
  startTick: 0,
  durationTick: 0,
  startSeconds: start,
  endSeconds: end,
  hand: "left",
  finger: null,
  velocity: 80,
  channel: 0,
});

describe("the file's sustain pedal in playback", () => {
  const pedal = [{ startSeconds: 0.5, endSeconds: 3 }];

  it("a key let go while the pedal is down rings until the pedal comes up", () => {
    const times = pedalReleaseTimes([note("a", 48, 0, 1)], pedal);
    expect(times.get("a")).toBe(3);
  });

  it("leaves notes let go before the pedal, or held past it, alone", () => {
    const times = pedalReleaseTimes([note("early", 48, 0, 0.4), note("long", 52, 1, 4)], pedal);
    expect(times.size).toBe(0);
  });

  it("striking the same key again stops the old sound", () => {
    const times = pedalReleaseTimes([note("a", 48, 0, 1), note("b", 48, 2, 2.5)], pedal);
    expect(times.get("a")).toBe(2);
    expect(times.get("b")).toBe(3);
  });

  it("a release right as the pedal goes down still counts", () => {
    const times = pedalReleaseTimes([note("a", 48, 0, 0.497)], pedal);
    expect(times.get("a")).toBe(3);
  });

  it("does nothing without pedal", () => {
    expect(pedalReleaseTimes([note("a", 48, 0, 1)], undefined).size).toBe(0);
    expect(pedalReleaseTimes([note("a", 48, 0, 1)], []).size).toBe(0);
  });
});
