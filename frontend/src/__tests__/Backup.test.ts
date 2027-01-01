import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BACKUP_APP,
  backupFileName,
  backupFromJson,
  backupToJson,
  decodeBinary,
  encodeBinary,
  mergeBestScores,
  mergePracticeLogs,
  restoreBackup,
  type Backup,
} from "../store/backup";
import { checkedBest, checkedDays } from "../store/backupCheck";
import DEMO from "../../public/demo.musicxml?raw";
import { bestEarRound, saveEarRound } from "../utils/earTraining";
import { bestRound, saveRound } from "../utils/noteReading";
import { buildExercise, EXERCISE_LEVELS, levelExercises } from "../utils/exercises";
import { playScore } from "../utils/scoreDocument";
import { fixScore } from "../utils/scoreFix";
import { readScore } from "../utils/scoreXml";
import { openVersion } from "../utils/versions";
import { safeType } from "../utils/originalFile";

describe("binary data in a backup", () => {
  it("survives the trip through JSON, nested anywhere", () => {
    const midi = new Uint8Array([77, 84, 104, 100, 0, 255]).buffer;
    const value = {
      doc: { midiBuffer: midi, original: { data: new Uint8Array([1, 2, 3]) } },
      n: 1,
    };
    const back = decodeBinary(JSON.parse(JSON.stringify(encodeBinary(value)))) as typeof value;
    expect(new Uint8Array(back.doc.midiBuffer)).toEqual(new Uint8Array([77, 84, 104, 100, 0, 255]));
    expect(new Uint8Array(back.doc.original.data as unknown as ArrayBuffer)).toEqual(
      new Uint8Array([1, 2, 3])
    );
    expect(back.n).toBe(1);
  });

  it("handles a big buffer", () => {
    const big = new Uint8Array(300_000).map((_, i) => i % 251);
    const back = decodeBinary(JSON.parse(JSON.stringify(encodeBinary(big.buffer)))) as ArrayBuffer;
    expect(new Uint8Array(back)).toEqual(big);
  });
});

describe("reading a backup file", () => {
  const backup: Backup = {
    app: BACKUP_APP,
    version: 1,
    exportedAt: "2026-12-07T10:00:00Z",
    storage: { "b2b-theme": "dark" },
    songs: [],
    lastSongId: null,
  };

  it("reads its own backups", () => {
    expect(backupFromJson(backupToJson(backup))).toEqual(backup);
  });

  it("says when a file isn't one, or is from a newer app", () => {
    expect(() => backupFromJson("not json")).toThrow(/isn't a Bach to Basics backup/);
    expect(() => backupFromJson('{"app":"other"}')).toThrow(/isn't a Bach to Basics backup/);
    expect(() => backupFromJson(JSON.stringify({ ...backup, version: 99 }))).toThrow(/newer/);
  });

  it("names the file by the day", () => {
    expect(backupFileName(new Date(2026, 11, 7))).toBe("Bach to Basics backup 2026-12-07.json");
  });
});

describe("merging with what's already here", () => {
  it("keeps the better best score", () => {
    const a = {
      x: { score: 80, tempoPct: 100, date: "a" },
      y: { score: 50, tempoPct: 100, date: "a" },
    };
    const b = {
      x: { score: 70, tempoPct: 100, date: "b" },
      y: { score: 90, tempoPct: 80, date: "b" },
      z: { score: 10, tempoPct: 100, date: "b" },
    };
    expect(mergeBestScores(a, b)).toEqual({ x: a.x, y: b.y, z: b.z });
  });

  it("merges practice time without counting it twice", () => {
    const here = { "2026-12-06": { a: 300 }, "2026-12-07": { a: 60 } };
    const backup = { "2026-12-06": { a: 300, b: 120 }, "2026-12-05": { a: 900 } };
    expect(mergePracticeLogs(here, backup)).toEqual({
      "2026-12-06": { a: 300, b: 120 },
      "2026-12-07": { a: 60 },
      "2026-12-05": { a: 900 },
    });
    expect(mergePracticeLogs(here, here)).toEqual(here);
  });
});

describe("the best rounds of note reading and ear training", () => {
  afterEach(() => vi.unstubAllGlobals());
  const device = () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    return kept;
  };
  const restore = (storage: Record<string, string>) =>
    restoreBackup({
      app: BACKUP_APP,
      version: 1,
      exportedAt: "2027-01-01T10:00:00Z",
      storage,
      songs: [],
      lastSongId: null,
    });

  it("come back on a new device", async () => {
    const old = device();
    saveRound(0, "treble", { right: 18, total: 20, ms: 1400 });
    saveEarRound("intervals", 2, 9);
    device();
    expect(bestRound(0, "treble")).toBeNull();
    await restore(Object.fromEntries(old));
    expect(bestRound(0, "treble")).toEqual({ right: 18, total: 20, ms: 1400 });
    expect(bestEarRound("intervals", 2)).toBe(9);
  });

  it("don't replace better ones, and damaged ones stay out", async () => {
    device();
    saveRound(0, "treble", { right: 18, total: 20, ms: 1400 });
    saveRound(1, "treble", { right: 18, total: 20, ms: 1400 });
    saveEarRound("intervals", 2, 9);
    await restore({
      "b2b-note-reading": JSON.stringify({
        "0:treble": { right: 18, total: 20, ms: 2000 },
        "1:treble": { right: 18, total: 20, ms: 1000 },
        "2:treble": { right: 30, total: 20, ms: 1 },
        "3:treble": "x",
      }),
      "b2b-ear-training": JSON.stringify({ "intervals:2": 7, "intervals:3": 99, "chords:0": 4 }),
    });
    expect(bestRound(0, "treble")?.ms).toBe(1400);
    expect(bestRound(1, "treble")?.ms).toBe(1000);
    expect(bestRound(2, "treble")).toBeNull();
    expect(bestRound(3, "treble")).toBeNull();
    expect(bestEarRound("intervals", 2)).toBe(9);
    expect(bestEarRound("intervals", 3)).toBeNull();
    expect(bestEarRound("chords", 0)).toBe(4);
  });

  it("stay as they are with a backup that has none", async () => {
    device();
    saveEarRound("intervals", 2, 9);
    await restore({ "b2b-note-reading": "not json" });
    expect(bestEarRound("intervals", 2)).toBe(9);
  });
});

describe("a backup damaged, or made by someone else", () => {
  const note = {
    id: "n0",
    midi: 60,
    pitch: "C4",
    startTick: 0,
    durationTick: 480,
    startSeconds: 0,
    endSeconds: 0.5,
    hand: "right",
    finger: null,
    velocity: 80,
    channel: 0,
  };
  const doc = {
    id: "a",
    title: "Minuet",
    sourceType: "musicxml",
    musicXml: "<score-partwise/>",
    midiBuffer: new Uint8Array([77, 84]).buffer,
    notes: [note],
    tempoMap: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }],
    totalDuration: 0.5,
    ppq: 480,
    keySignature: { key: "G", scale: "major" },
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: "none",
    annotations: [
      { id: "i", tool: "pen", color: "red", bar: 0, size: 0.1, points: [0, 0, 1] },
      { id: "s", tool: "stamp", stamp: "pp", color: "ink", bar: 0, x: 0, y: 0, size: 0.1 },
    ],
    original: { name: "a.pdf", type: "application/pdf", data: new Uint8Array([1]).buffer },
  };
  const entry = {
    id: "a",
    fingerprint: "f",
    title: "Minuet",
    composer: "Petzold",
    keySignature: { key: "G", scale: "major" },
    totalDuration: 0.5,
    sourceType: "musicxml",
    addedAt: "2026-12-01T10:00:00.000Z",
    openedAt: "2026-12-02T10:00:00.000Z",
    playedAt: null,
    favorite: true,
    practice: {
      transposeSemitones: 2,
      tempoMultiplier: 0.8,
      loopStart: 1,
      loopEnd: null,
      video: { id: "jNQXAC9IVRw", taps: [1, 2], offset: 0, piano: true },
    },
    level: 2,
  };
  const read = (...songs: unknown[]) =>
    backupFromJson(
      backupToJson({
        app: BACKUP_APP,
        version: 1,
        exportedAt: "2026-12-07T10:00:00Z",
        storage: {},
        songs,
        lastSongId: null,
      } as Backup)
    );

  it("keeps a good song as it was", () => {
    expect(read({ entry, doc })).toMatchObject({ songs: [{ entry, doc }] });
    expect(read({ entry, doc }).damaged).toBeUndefined();
  });

  it("keeps what the app itself makes: exercises, versions and fixes", () => {
    const demo = playScore("demo", "Demo", DEMO);
    const id = readScore(DEMO).notes.find((n) => n.pitch)!.id;
    const fixed = fixScore(demo, id, { kind: "step", by: 1 });
    if ("why" in fixed) throw new Error(fixed.why);
    expect(fixed.doc.scoreSnapshot).toBeDefined();
    const easy = openVersion(fixed.doc, "easy", demo);
    const { scales, arpeggios } = levelExercises(EXERCISE_LEVELS[0]!, {
      octaves: 1,
      hands: "both",
      minorForm: "harmonic",
    });
    const docs = [demo, fixed.doc, easy, ...[...scales, ...arpeggios].map(buildExercise)];
    const { songs, damaged } = read(
      ...docs.map((d) => ({ entry: { ...entry, id: d.id }, doc: d }))
    );
    expect(damaged).toBeUndefined();
    songs.forEach((s, i) => expect(s.doc).toEqual(docs[i]));
  });

  it("can't bring markup into the Library", () => {
    const thumbnail = '<img src=x onerror="alert(1)">';
    expect(read({ entry: { ...entry, thumbnail }, doc }).songs[0]!.entry).not.toHaveProperty(
      "thumbnail"
    );
  });

  it("leaves out the songs the app can't use, and says how many", () => {
    const bad = [
      null,
      7,
      {},
      { entry },
      { entry: { ...entry, id: 5 }, doc },
      { entry: { ...entry, title: null }, doc },
      { entry, doc: { ...doc, notes: [] } },
      { entry, doc: { ...doc, notes: [{ ...note, midi: "60" }] } },
      { entry, doc: { ...doc, notes: [{ ...note, startSeconds: null }] } },
      { entry, doc: { ...doc, tempoMap: [{ tick: 0, bpm: null }] } },
      { entry, doc: { ...doc, ppq: 0 } },
    ];
    const { songs, damaged } = read(...bad, { entry, doc });
    expect(songs).toHaveLength(1);
    expect(damaged).toBe(bad.length);
  });

  it("keeps a song without its damaged parts", () => {
    const [song] = read({
      entry: {
        ...entry,
        openedAt: 5,
        level: 99,
        practice: { ...entry.practice, tempoMultiplier: 0, video: { id: "../evil", taps: [] } },
      },
      doc: { ...doc, annotations: [{ tool: "pen" }], original: { name: 1 }, midiBuffer: "x" },
    }).songs;
    expect(song!.doc.annotations).toBeUndefined();
    expect(song!.doc.original).toBeUndefined();
    expect(song!.doc.midiBuffer).toBeNull();
    expect(song!.entry.level).toBeUndefined();
    expect(Date.parse(song!.entry.openedAt)).toBeGreaterThan(0);
    expect(song!.entry.practice).toMatchObject({ tempoMultiplier: 1, video: null });
  });

  it("can't have a web page opened as the original", () => {
    expect(safeType({ name: "score.pdf", type: "text/html" })).toBe("application/pdf");
    expect(safeType({ name: "photo.jpg", type: "image/svg+xml" })).toBe("image/png");
    expect(safeType({ name: "photo.jpg", type: "image/jpeg" })).toBe("image/jpeg");
  });

  it("brings only real scores and practice time", () => {
    const best = { score: 90, tempoPct: 100, date: "2026-12-01T10:00:00Z" };
    expect(checkedBest({ a: best, b: 5, c: { score: "x" } })).toEqual({ a: best });
    expect(
      checkedDays({ "2026-12-01": { a: 60, b: "x" }, bad: { a: 1 }, "2026-12-02": 3 })
    ).toEqual({ "2026-12-01": { a: 60 } });
  });
});
