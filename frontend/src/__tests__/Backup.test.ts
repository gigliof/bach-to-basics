import { describe, expect, it } from "vitest";
import {
  BACKUP_APP,
  backupFileName,
  backupFromJson,
  backupToJson,
  withoutThumbnail,
  decodeBinary,
  encodeBinary,
  mergeBestScores,
  mergePracticeLogs,
  type Backup,
} from "../store/backup";
import type { SongEntry } from "../store/library";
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

describe("a backup made by someone else", () => {
  it("can't bring markup into the Library", () => {
    const entry = { title: "Minuet", thumbnail: '<img src=x onerror="alert(1)">' } as SongEntry;
    expect(withoutThumbnail(entry)).not.toHaveProperty("thumbnail");
    expect(withoutThumbnail(entry).title).toBe(entry.title);
  });

  it("can't have a web page opened as the original", () => {
    expect(safeType({ name: "score.pdf", type: "text/html" })).toBe("application/pdf");
    expect(safeType({ name: "photo.jpg", type: "image/svg+xml" })).toBe("image/png");
    expect(safeType({ name: "photo.jpg", type: "image/jpeg" })).toBe("image/jpeg");
  });
});
