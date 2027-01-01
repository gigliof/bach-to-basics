import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InkMark, MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { syncEngine } from "../engine/SyncEngine";
import { DEFAULT_PRACTICE, entryFromDocument } from "../store/library";
import { useScoreFix } from "../store/scoreFix";
import { useAppStore } from "../store/useAppStore";
import { saveVersionAsSong, switchVersion } from "../store/versions";
import { songFingerprint } from "../utils/bestScores";
import { makeVersion, versionFacts } from "../utils/easierVersions";
import { sheetOf } from "../utils/midiScore";
import { playOrder } from "../utils/scoreXml";
import { madeVersion, openVersion, originalOf, versionOf } from "../utils/versions";

const Q = 480;
const note = (midi: number, tick: number, length: number, hand: "left" | "right"): NoteEvent => ({
  id: `${hand}${midi}@${tick}`,
  midi,
  pitch: "",
  startTick: tick,
  durationTick: length,
  startSeconds: tick / Q / 2,
  endSeconds: (tick + length) / Q / 2,
  hand,
  finger: 1,
  velocity: 80,
  channel: 0,
});
/** Four bars: 16ths over a chord on each beat */
const notes = Array.from({ length: 16 }, (_, beat) => [
  ...[72, 74, 76, 77].map((m, i) => note(m, beat * Q + (i * Q) / 4, Q / 4, "right")),
  ...[48, 52, 55].map((m) => note(m, beat * Q, Q, "left")),
]).flat();
const song: MusicDocument = {
  id: "song",
  title: "Song",
  sourceType: "musicxml",
  musicXml: '<score><creator type="composer">Someone</creator></score>',
  midiBuffer: new ArrayBuffer(4),
  notes,
  tempoMap: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  totalDuration: 8,
  ppq: Q,
  keySignature: { key: "C", scale: "major" },
  youtubeId: null,
  youtubeSyncOffset: 0,
  fingeringVersion: "manual",
  annotations: [{ id: "mine" } as unknown as InkMark],
};
const hand = (d: Pick<MusicDocument, "notes">, h: string) => d.notes.filter((n) => n.hand === h);

describe("the easier versions", () => {
  const medium = makeVersion(song, "medium", sheetOf);
  const easy = makeVersion(song, "easy", sheetOf);

  it("leave out more each time, at the same moments", () => {
    expect(hand(medium, "right")).toHaveLength(64);
    expect(hand(medium, "left").map((n) => n.midi)).toEqual(Array(16).fill(48));
    // Two notes of the tune a beat, a bass note a bar
    expect(
      hand(easy, "right")
        .slice(0, 4)
        .map((n) => [n.midi, n.startSeconds])
    ).toEqual([
      [72, 0],
      [76, 0.25],
      [72, 0.5],
      [76, 0.75],
    ]);
    expect(hand(easy, "left").map((n) => n.startSeconds)).toEqual([0, 2, 4, 6]);
  });

  it("come with sheet music of as many bars, and the composer", () => {
    for (const v of [medium, easy]) {
      expect(playOrder(v.musicXml!)).toHaveLength(4);
      expect(v.musicXml).toContain("Someone");
    }
  });

  it("say when one is no easier", () => {
    const facts = versionFacts(song);
    expect([facts.original, facts.medium, facts.easy].map((f) => f.notes)).toEqual([112, 80, 36]);
    expect([facts.medium.same, facts.easy.same]).toEqual([false, false]);
    const tune = [72, 74, 76, 77].map((m, i) => note(m, i * Q, Q, "right"));
    const plain = versionFacts({ ...song, notes: tune });
    expect([plain.original.same, plain.medium.same, plain.easy.same]).toEqual([false, true, true]);
  });
});

describe("keeping them in one song", () => {
  const medium = () => openVersion(song, "medium", makeVersion(song, "medium", sheetOf));

  it("gives each its own notes and drawings", () => {
    const open = medium();
    expect(versionOf(open)).toBe("medium");
    expect(open.annotations).toBeUndefined();
    expect(open.fingeringVersion).toBe("none");
    expect(originalOf(open).notes).toBe(notes);

    const drawn = { ...open, annotations: [{ id: "medium" } as unknown as InkMark] };
    const back = openVersion(drawn, "original", madeVersion(drawn, "original")!);
    expect(back).toMatchObject({ version: undefined, annotations: song.annotations });
    expect(back.notes).toBe(notes);
    expect(madeVersion(back, "medium")?.annotations).toEqual([{ id: "medium" }]);
  });

  it("makes one again once the original's notes are fixed, with its drawings", () => {
    const drawn = { ...medium(), annotations: [{ id: "medium" } as unknown as InkMark] };
    const back = openVersion(drawn, "original", madeVersion(drawn, "original")!);
    const fixed = { ...back, notes: notes.map((n, i) => (i ? n : { ...n, midi: 71 })) };
    expect(madeVersion(fixed, "medium")).toBeNull();
    const again = makeVersion(fixed, "medium", sheetOf);
    expect(again.notes[1]!.midi).toBe(71);
    expect(again.annotations).toEqual([{ id: "medium" }]);
  });

  it("keeps the library's card about the original", () => {
    const entry = entryFromDocument(medium(), null, DEFAULT_PRACTICE);
    expect(entry.fingerprint).toBe(songFingerprint(notes));
    expect(entry.composer).toBe("Someone");
  });
});

describe("switching", () => {
  const app = () => useAppStore.getState();
  const replaced = vi.spyOn(syncEngine, "replaceNotes").mockImplementation(() => {});
  const seek = vi.spyOn(syncEngine, "seek").mockImplementation(() => {});
  vi.spyOn(syncEngine, "loadDocument").mockImplementation(async () => {});

  beforeEach(() => {
    replaced.mockClear();
    useAppStore.setState({ document: song, testState: null, testReview: null });
  });

  it("changes the notes in place and drops what was about the others", async () => {
    app().setLoopPoints(2, 4);
    useAppStore.setState({ testReview: { docId: "song", result: {} as never } });
    await switchVersion("easy");
    expect(app().document).toMatchObject({ id: "song", version: "easy" });
    expect(app()).toMatchObject({ testReview: null, loopStart: 2, loopEnd: 4 });
    expect(replaced).toHaveBeenCalledWith(app().document);
    expect(seek).toHaveBeenCalled(); // no key stays lit
    await switchVersion("medium");
    await switchVersion("original");
    expect(app().document!.notes).toBe(notes);
    expect(Object.keys(app().document!.versions!).sort()).toEqual(["easy", "medium"]);
    app().setLoopPoints(null, null);
  });

  it("waits for a test to end, and leaves fixing to the original", async () => {
    useAppStore.setState({ testState: { phase: "running" } as never });
    await switchVersion("easy");
    expect(app().document!.version).toBeUndefined();
    useAppStore.setState({ testState: null });
    await switchVersion("easy");
    useScoreFix.getState().setFixing(true);
    expect(useScoreFix.getState().fixing).toBe(false);
  });

  it("saves one as a song of its own", async () => {
    await saveVersionAsSong();
    expect(app().document).toBe(song);
    await switchVersion("easy");
    const { notes: easy } = app().document!;
    await saveVersionAsSong();
    const own = app().document!;
    expect(own).toMatchObject({ title: "Song (easy)", version: undefined, versions: undefined });
    expect(own.id).not.toBe("song");
    expect(own.notes).toBe(easy);
  });
});
