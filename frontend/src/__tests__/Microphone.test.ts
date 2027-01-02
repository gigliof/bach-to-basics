import { describe, expect, it, vi } from "vitest";
import { MicWait, type Waiter } from "../engine/MicWait";
import type { WaitTarget } from "../engine/SyncEngine";
import { HOP } from "../engine/micNotes";
import { SOUND_RATE } from "../engine/hearSound";

vi.mock("../engine/SyncEngine", () => ({}));

/** A room with a made-up piano in it */
class Room {
  private struck: { midi: number; from: number }[] = [];
  private at = 0;
  private seed = 7;
  get now() {
    return this.at / SOUND_RATE;
  }
  strike(...midis: number[]) {
    for (const midi of midis) {
      this.struck = this.struck.filter((s) => s.midi !== midi);
      this.struck.push({ midi, from: this.at });
    }
  }
  block() {
    const block = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++, this.at++) {
      this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
      let x = (this.seed / 2 ** 32 - 0.5) * 0.002;
      for (const { midi, from } of this.struck) {
        const t = (this.at - from) / SOUND_RATE;
        const f = 440 * 2 ** ((midi - 69) / 12);
        for (let h = 1; h <= 8 && f * h < 5500; h++)
          x +=
            (0.08 / h) *
            Math.min(1, t / 0.004) *
            Math.exp(-t * (1 + h * 0.5)) *
            Math.sin(2 * Math.PI * f * h * t);
      }
      block[i] = x;
    }
    return block;
  }
}

/** Waits for these, one group after the other, as the engine does in Wait mode */
function listen(groups: number[][]) {
  const room = new Room();
  let at = 0;
  let left = [...(groups[0] ?? [])];
  let round = 0;
  let due = 0;
  const target = (after?: number): WaitTarget | null => {
    const i = after === undefined ? at : after + 1;
    const midis = groups[i];
    if (!midis) return null;
    return { at: i, due, waiting: due === 0, round, midis, left: i === at ? left : midis };
  };
  const engine: Waiter = {
    waitTarget: target,
    heardKey: (_, midi) => {
      left = left.filter((m) => m !== midi);
      if (!left.length) left = [...(groups[++at] ?? [])];
    },
  };
  const keys: number[] = [];
  const done: boolean[] = [];
  let missing: number[] = [];
  const mic = new MicWait(engine, {
    onKey: (midi) => keys.push(midi),
    onDone: (all) => done.push(all),
    onMissing: (midis) => (missing = midis),
  });
  const wait = (seconds: number) => {
    for (const until = room.now + seconds; room.now < until;) mic.push(room.block(), room.now);
  };
  wait(1);
  return {
    room,
    wait,
    keys,
    done,
    at: () => at,
    missing: () => missing,
    tap: (midi: number) => engine.heardKey(target()!, midi),
    jump: () => round++,
    setDue: (seconds: number) => (due = seconds),
  };
}

describe("wait mode by microphone", () => {
  it("hears nothing in a quiet room", () => {
    const { keys, missing, wait } = listen([[60]]);
    wait(4);
    expect(keys).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it("goes from one note to the next as they're played, over the ones still ringing", () => {
    const { room, wait, keys, at } = listen([[60], [64], [67], [72]]);
    for (const midi of [60, 64, 67, 72]) {
      room.strike(midi);
      wait(0.5);
    }
    expect(keys).toEqual([60, 64, 67, 72]);
    expect(at()).toBe(4);
  });

  it("doesn't take another key for it", () => {
    for (const wrong of [59, 61, 62, 65]) {
      const { room, wait, keys } = listen([[60]]);
      room.strike(wrong);
      wait(0.8);
      expect(keys).toEqual([]);
    }
  });

  it("hears a chord, and the same key struck again", () => {
    const { room, wait, at, done } = listen([[60, 64, 67], [60]]);
    room.strike(60, 64, 67);
    wait(0.8);
    expect(at()).toBe(1); // (one strike doesn't count twice)
    expect(done).toEqual([true]);
    room.strike(60);
    wait(0.8);
    expect(at()).toBe(2);
  });

  it("says which keys it didn't hear, until they come", () => {
    const { room, wait, missing, keys, at } = listen([[60, 66]]);
    room.strike(60);
    wait(0.8);
    expect(missing()).toEqual([]); // not at once
    wait(2.5);
    expect(missing()).toEqual([66]);
    room.strike(66);
    wait(0.5);
    expect(at()).toBe(1);
    expect(keys.sort()).toEqual([60, 66]);
    expect(missing()).toEqual([]);
  });

  it("doesn't miss a key nobody has played yet", () => {
    const { room, wait, missing, at } = listen([[59, 79], [67]]);
    room.strike(59, 79);
    wait(5);
    expect(at()).toBe(1);
    expect(missing()).toEqual([]);
  });

  it("counts a key tapped on the screen", () => {
    const { room, wait, tap, at } = listen([[60, 66]]);
    tap(66);
    wait(0.1);
    room.strike(60);
    wait(0.5);
    expect(at()).toBe(1);
  });

  it("only listens close to the moment of the notes", () => {
    const { room, wait, setDue, at } = listen([[60]]);
    setDue(2);
    wait(0.1);
    room.strike(60);
    wait(0.8);
    expect(at()).toBe(0);
    setDue(0.3);
    room.strike(60);
    wait(0.5);
    expect(at()).toBe(1);
  });

  it("starts over when the music jumps, also to the same place", () => {
    const { room, wait, jump, done } = listen([[60, 66]]);
    room.strike(60);
    wait(0.5);
    jump();
    wait(0.1);
    expect(done).toEqual([false]);
  });
});
