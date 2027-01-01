import { describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import {
  DEFAULT_PRACTICE,
  composerFromMusicXml,
  entryFromDocument,
  estimateLevel,
  keyAccidentals,
  formatDuration,
  relativeDay,
  visibleSongs,
  type SongEntry,
} from "../store/library";
import { bestForSong, songFingerprint } from "../utils/bestScores";
import { compactSvg } from "../utils/sheetThumbnail";

const doc = (over: Partial<MusicDocument> = {}): MusicDocument => ({
  id: "song-1",
  title: "Minuet",
  sourceType: "musicxml",
  musicXml:
    '<score-partwise><identification><creator type="composer">J. S. Bach &amp; C. Petzold</creator></identification></score-partwise>',
  midiBuffer: null,
  notes: [
    {
      id: "n1",
      midi: 62,
      pitch: "D4",
      startTick: 0,
      durationTick: 480,
      startSeconds: 0,
      endSeconds: 0.5,
      hand: "right",
      finger: null,
      velocity: 80,
      channel: 0,
    },
  ],
  tempoMap: [],
  timeSignatures: [],
  totalDuration: 96.5,
  ppq: 480,
  keySignature: { key: "G", scale: "major" },
  youtubeId: null,
  youtubeSyncOffset: 0,
  fingeringVersion: "none",
  ...over,
});

const entry = (over: Partial<SongEntry>): SongEntry => ({
  ...entryFromDocument(doc(), null, DEFAULT_PRACTICE, new Date("2026-12-01T10:00:00Z")),
  ...over,
});

describe("composerFromMusicXml", () => {
  it("reads the composer creator, decoding entities", () => {
    expect(composerFromMusicXml(doc().musicXml)).toBe("J. S. Bach & C. Petzold");
    expect(
      composerFromMusicXml(
        '<creator type="lyricist">Someone</creator><creator type="composer">  Erik\n Satie </creator>'
      )
    ).toBe("Erik Satie");
  });

  it("is null without one", () => {
    expect(composerFromMusicXml(null)).toBeNull();
    expect(composerFromMusicXml('<creator type="composer"></creator>')).toBeNull();
    expect(composerFromMusicXml("<score-partwise/>")).toBeNull();
  });
});

describe("entryFromDocument", () => {
  const now = new Date("2026-12-05T12:00:00Z");

  it("makes a new card from the song", () => {
    const practice = { ...DEFAULT_PRACTICE, transposeSemitones: 2 };
    const e = entryFromDocument(doc(), null, practice, now);
    expect(e).toMatchObject({
      id: "song-1",
      title: "Minuet",
      composer: "J. S. Bach & C. Petzold",
      keySignature: { key: "G", scale: "major" },
      totalDuration: 96.5,
      addedAt: now.toISOString(),
      openedAt: now.toISOString(),
      playedAt: null,
      favorite: false,
      practice,
    });
    expect(e.fingerprint).toBe(songFingerprint(doc().notes));
  });

  it("keeps what the user set on an existing card", () => {
    const old = entry({ title: "My minuet", favorite: true, playedAt: "2026-12-02T00:00:00Z" });
    const e = entryFromDocument(doc({ title: "file name" }), old, DEFAULT_PRACTICE, now);
    expect(e.title).toBe("My minuet");
    expect(e.favorite).toBe(true);
    expect(e.addedAt).toBe(old.addedAt);
    expect(e.playedAt).toBe(old.playedAt);
    expect(e.practice).toBe(old.practice);
  });

  it("keeps a known composer when the sheet music has none yet", () => {
    const old = entry({ composer: "Satie" });
    expect(entryFromDocument(doc({ musicXml: null }), old, DEFAULT_PRACTICE, now).composer).toBe(
      "Satie"
    );
  });
});

describe("visibleSongs", () => {
  const songs = [
    entry({
      id: "a",
      title: "Gymnopédie No. 1",
      composer: "Erik Satie",
      openedAt: "2026-12-03",
      addedAt: "2026-11-01",
    }),
    entry({
      id: "b",
      title: "Für Elise",
      composer: "Beethoven",
      openedAt: "2026-12-05",
      addedAt: "2026-11-20",
      favorite: true,
    }),
    entry({
      id: "c",
      title: "Minuet in G",
      composer: "Bach",
      openedAt: "2026-12-01",
      addedAt: "2026-12-01",
    }),
  ];
  const ids = (list: SongEntry[]) => list.map((s) => s.id);

  it("sorts by last opened, title or date added", () => {
    expect(ids(visibleSongs(songs))).toEqual(["b", "a", "c"]);
    expect(ids(visibleSongs(songs, { sort: "title" }))).toEqual(["b", "a", "c"]);
    expect(ids(visibleSongs(songs, { sort: "added" }))).toEqual(["c", "b", "a"]);
  });

  it("searches title and composer, every word, ignoring case", () => {
    expect(ids(visibleSongs(songs, { query: "satie" }))).toEqual(["a"]);
    expect(ids(visibleSongs(songs, { query: "minuet bach" }))).toEqual(["c"]);
    expect(ids(visibleSongs(songs, { query: "chopin" }))).toEqual([]);
  });

  it("filters favourites, and doesn't change the list it was given", () => {
    expect(ids(visibleSongs(songs, { favoritesOnly: true }))).toEqual(["b"]);
    expect(ids(songs)).toEqual(["a", "b", "c"]);
  });
});

describe("relativeDay / formatDuration", () => {
  const now = new Date(2026, 11, 5, 15, 0);
  it("says when, in words", () => {
    expect(relativeDay(new Date(2026, 11, 5, 9, 0).toISOString(), now)).toBe("today");
    expect(relativeDay(new Date(2026, 11, 4, 23, 0).toISOString(), now)).toBe("yesterday");
    expect(relativeDay(new Date(2026, 11, 2).toISOString(), now)).toBe("3 days ago");
    expect(relativeDay(new Date(2026, 10, 27).toISOString(), now)).toBe("last week");
    expect(relativeDay(new Date(2026, 10, 18).toISOString(), now)).toBe("2 weeks ago");
    expect(relativeDay(new Date(2026, 5, 1).toISOString(), now)).toMatch(/Jun|jun/);
  });

  it("formats durations", () => {
    expect(formatDuration(96.5)).toBe("1:37");
    expect(formatDuration(5)).toBe("0:05");
    expect(formatDuration(409.3)).toBe("6:49");
  });
});

describe("bestForSong", () => {
  const store = (data: Record<string, unknown>) => ({
    getItem: () => JSON.stringify(data),
    setItem: () => {},
  });

  it("takes the best whole-piece score, for any hands", () => {
    const s = store({
      "fp|left|piece": { score: 70, tempoPct: 100, date: "x" },
      "fp|left+right|piece": { score: 89, tempoPct: 80, date: "x" },
      "fp|left+right|0.00-12.00": { score: 99, tempoPct: 100, date: "x" }, // a loop
      "other|left+right|piece": { score: 100, tempoPct: 100, date: "x" },
    });
    expect(bestForSong("fp", s)).toMatchObject({ score: 89, tempoPct: 80 });
    expect(bestForSong("none", s)).toBeNull();
  });
});

describe("difficulty level", () => {
  const note = (midi: number, start: number, hand: "left" | "right" = "right", dur = 0.4) => ({
    ...doc().notes[0]!,
    id: `${hand}${midi}@${start}`,
    midi,
    hand,
    startSeconds: start,
    endSeconds: start + dur,
  });

  it("counts sharps and flats in the key", () => {
    expect(keyAccidentals({ key: "G", scale: "major" })).toBe(1);
    expect(keyAccidentals({ key: "E", scale: "minor" })).toBe(1);
    expect(keyAccidentals({ key: "Bb", scale: "major" })).toBe(2);
    expect(keyAccidentals({ key: "C#", scale: "minor" })).toBe(4);
    expect(keyAccidentals({ key: "Db", scale: "major" })).toBe(5);
    expect(keyAccidentals(null)).toBe(0);
  });

  it("rates a slow one-hand tune 1 and a fast, wide, chordal piece higher", () => {
    const slow = Array.from({ length: 20 }, (_, i) => note(60 + (i % 5), i));
    expect(estimateLevel({ notes: slow, keySignature: { key: "C", scale: "major" } })).toBe(1);
    const busy = Array.from({ length: 160 }, (_, i) => [
      note(36 + (i % 24), i * 0.12, "left"),
      note(64 + (i % 30), i * 0.12),
      note(67 + (i % 30), i * 0.12),
      note(71 + (i % 30), i * 0.12),
      note(74 + (i % 30), i * 0.12),
    ]).flat();
    expect(estimateLevel({ notes: busy, keySignature: { key: "Db", scale: "major" } })).toBe(5);
    expect(estimateLevel({ notes: [], keySignature: null })).toBe(1);
  });

  it("sorts easiest first, songs not rated yet last", () => {
    const list = [entry({ id: "a", level: 3 }), entry({ id: "b" }), entry({ id: "c", level: 1 })];
    delete list[1]!.level;
    expect(visibleSongs(list, { sort: "level" }).map((s) => s.id)).toEqual(["c", "a", "b"]);
  });
});

describe("compactSvg", () => {
  it("rounds coordinates and crops to the drawing with a viewBox", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="867px" height="135px" class="at-surface-svg"><rect x="12.3456" y="7.0001"/></svg>';
    expect(compactSvg(svg, { x: 10.2, y: 4.6, width: 300.4, height: 120 })).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="8 3 304 124"><rect x="12.3" y="7.0"/></svg>'
    );
  });
});
