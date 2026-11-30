import { describe, it, expect } from "vitest";
import type { Finger, MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import {
  countFingerEdits,
  editFinger,
  originalFinger,
  revertFingerEdits,
} from "../utils/fingerEdits";

function note(id: string, finger: Finger | null): NoteEvent {
  return {
    id,
    midi: 60,
    pitch: "C4",
    startTick: 0,
    durationTick: 480,
    startSeconds: 0,
    endSeconds: 1,
    hand: "right",
    finger,
    velocity: 80,
    channel: 0,
  };
}

function makeDoc(fingers: (Finger | null)[]): MusicDocument {
  return {
    id: "d",
    title: "t",
    sourceType: "musicxml",
    musicXml: null,
    midiBuffer: null,
    notes: fingers.map((f, i) => note(`n${i}`, f)),
    tempoMap: [],
    timeSignatures: [],
    totalDuration: 1,
    ppq: 480,
    keySignature: null,
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: "auto",
  };
}

describe("finger edits", () => {
  it("remembers the original finger after a change and a clear", () => {
    let doc = makeDoc([3, 1, null]);
    doc = editFinger(doc, "n0", null);
    doc = editFinger(doc, "n2", 4);
    expect(doc.fingeringVersion).toBe("manual");
    expect(originalFinger(doc, "n0")).toBe(3);
    expect(originalFinger(doc, "n2")).toBeNull();
    expect(countFingerEdits(doc)).toBe(2);
  });

  it("a second edit of the same note keeps the first original", () => {
    let doc = makeDoc([3]);
    doc = editFinger(doc, "n0", 1);
    doc = editFinger(doc, "n0", 2);
    expect(originalFinger(doc, "n0")).toBe(3);
  });

  it("reverts every edit and the fingering version", () => {
    let doc = makeDoc([3, 1, null]);
    doc = editFinger(doc, "n0", null);
    doc = editFinger(doc, "n1", 5);
    doc = revertFingerEdits(doc);
    expect(doc.notes.map((n) => n.finger)).toEqual([3, 1, null]);
    expect(doc.fingeringVersion).toBe("auto");
    expect(doc.fingerSnapshot).toBeUndefined();
    expect(countFingerEdits(doc)).toBe(0);
  });

  it("putting a note back by hand leaves nothing to revert", () => {
    let doc = makeDoc([3, 1]);
    doc = editFinger(doc, "n0", 2);
    doc = editFinger(doc, "n0", 3);
    expect(countFingerEdits(doc)).toBe(0);
    expect(doc.fingerSnapshot).toBeUndefined();
    expect(doc.fingeringVersion).toBe("auto");
  });

  it("an edit that changes nothing returns the same doc", () => {
    const doc = makeDoc([3]);
    expect(editFinger(doc, "n0", 3)).toBe(doc);
    expect(editFinger(doc, "missing", 1)).toBe(doc);
  });

  it("without edits the original is the current finger", () => {
    const doc = makeDoc([2]);
    expect(originalFinger(doc, "n0")).toBe(2);
    expect(countFingerEdits(doc)).toBe(0);
  });
});
