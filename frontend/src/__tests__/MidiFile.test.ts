import { Midi } from "@tonejs/midi";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";

type Answer = { ok: true; doc: MusicDocument } | { ok: false; error: string };
const worker = {
  onmessage: null as ((e: { data: unknown }) => void) | null,
  postMessage: vi.fn<(answer: Answer) => void>(),
};

function open(bytes: Uint8Array): Answer {
  worker.onmessage!({ data: { buffer: bytes.slice().buffer, id: "a", title: "A" } });
  return worker.postMessage.mock.lastCall![0];
}

function song(): Uint8Array {
  const midi = new Midi();
  const track = midi.addTrack();
  track.addNote({ midi: 60, time: 0, duration: 0.5 });
  track.addNote({ midi: 62, time: 0.5, duration: 0.5 });
  return midi.toArray();
}

describe("opening a MIDI file", () => {
  beforeAll(async () => {
    vi.stubGlobal("self", worker);
    await import("../workers/midi.worker");
  });
  afterAll(() => vi.unstubAllGlobals());

  it("reads its notes", () => {
    const answer = open(song());
    expect(answer.ok && answer.doc.notes.map((n) => n.midi)).toEqual([60, 62]);
    expect(answer.ok && answer.doc.totalDuration).toBeCloseTo(1);
  });

  it("leaves out a note that no piano has", () => {
    const bytes = song();
    bytes[bytes.indexOf(60, 22)] = 181;
    const answer = open(bytes);
    expect(answer.ok && answer.doc.notes.every((n) => n.midi <= 127)).toBe(true);
  });

  it("refuses one that doesn't say how long its beats are", () => {
    const bytes = song();
    bytes[12] = bytes[13] = 0;
    expect(open(bytes).ok).toBe(false);
  });
});
