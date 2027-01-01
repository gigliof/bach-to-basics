import { describe, expect, it } from "vitest";
import {
  PRACTICE_LOG_KEY,
  addPractice,
  bestStreak,
  currentStreak,
  dayKey,
  daysBefore,
  formatPracticeTime,
  lastDays,
  loadPracticeLog,
  savePracticeLog,
  songTotals,
  totalSeconds,
  type PracticeLog,
} from "../store/practiceLog";

const today = new Date(2026, 11, 5, 15, 0); // Sat 5 Dec 2026, local time
const ago = (n: number) => dayKey(daysBefore(today, n));
const logOf = (entries: [number, string, number][]): PracticeLog =>
  entries.reduce((log, [n, song, s]) => addPractice(log, ago(n), song, s), {} as PracticeLog);

describe("dayKey / daysBefore", () => {
  it("uses the local day and steps by calendar days", () => {
    expect(dayKey(today)).toBe("2026-12-05");
    expect(ago(5)).toBe("2026-11-30");
    expect(dayKey(daysBefore(new Date(2026, 2, 30), 1))).toBe("2026-03-29"); // across DST in Europe
  });
});

describe("addPractice and totals", () => {
  it("adds up per day and song without changing the log it was given", () => {
    const a = addPractice({}, "2026-12-05", "minuet", 30);
    const b = addPractice(a, "2026-12-05", "minuet", 45);
    const c = addPractice(b, "2026-12-05", "elise", 60);
    expect(a["2026-12-05"]!.minuet).toBe(30);
    expect(c["2026-12-05"]).toEqual({ minuet: 75, elise: 60 });
    expect(totalSeconds(c)).toBe(135);
    expect(addPractice(c, "2026-12-05", "x", 0)).toBe(c);
  });

  it("gives the last days oldest first, with empty days at 0", () => {
    const log = logOf([
      [0, "a", 120],
      [2, "a", 300],
    ]);
    expect(lastDays(log, 3, today).map((d) => [d.day, d.seconds])).toEqual([
      ["2026-12-03", 300],
      ["2026-12-04", 0],
      ["2026-12-05", 120],
    ]);
  });

  it("ranks songs by total time and keeps their last day", () => {
    const log = logOf([
      [3, "a", 600],
      [1, "b", 900],
      [0, "a", 400],
    ]);
    expect(songTotals(log)).toEqual([
      { songId: "a", seconds: 1000, lastDay: ago(0) },
      { songId: "b", seconds: 900, lastDay: ago(1) },
    ]);
  });
});

describe("streaks", () => {
  it("counts days in a row up to today, a minute a day at least", () => {
    expect(
      currentStreak(
        logOf([
          [0, "a", 90],
          [1, "a", 60],
          [2, "a", 300],
          [4, "a", 600],
        ]),
        today
      )
    ).toBe(3);
    expect(
      currentStreak(
        logOf([
          [0, "a", 30],
          [1, "a", 60],
        ]),
        today
      )
    ).toBe(1); // 30 s today isn't a day yet
  });

  it("isn't broken by today until the day is over", () => {
    expect(
      currentStreak(
        logOf([
          [1, "a", 60],
          [2, "a", 60],
        ]),
        today
      )
    ).toBe(2);
    expect(currentStreak(logOf([[2, "a", 60]]), today)).toBe(0);
    expect(currentStreak({}, today)).toBe(0);
  });

  it("finds the best run, across months", () => {
    const log = logOf([
      [10, "a", 60],
      [9, "a", 60],
      [8, "a", 60],
      [7, "a", 60],
      [3, "a", 60],
      [2, "a", 60],
    ]);
    expect(bestStreak(log)).toBe(4);
    expect(
      bestStreak(
        logOf([
          [5, "a", 60],
          [4, "a", 60],
          [3, "a", 60],
          [2, "a", 60],
          [1, "a", 60],
        ])
      )
    ).toBe(5); // 30 Nov -> 4 Dec
    expect(bestStreak({})).toBe(0);
  });
});

describe("storage", () => {
  it("saves and loads, and ignores what it can't read", () => {
    const data: Record<string, string> = {};
    const store = {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    };
    const log = logOf([[0, "a", 75]]);
    savePracticeLog(log, store);
    expect(JSON.parse(data[PRACTICE_LOG_KEY]!).version).toBe(1);
    expect(loadPracticeLog(store)).toEqual(log);
    data[PRACTICE_LOG_KEY] = "{broken";
    expect(loadPracticeLog(store)).toEqual({});
    expect(loadPracticeLog(null)).toEqual({});
  });
});

describe("formatPracticeTime", () => {
  it("says it in seconds, minutes or hours", () => {
    expect(formatPracticeTime(0)).toBe("0 min");
    expect(formatPracticeTime(45)).toBe("45 s");
    expect(formatPracticeTime(12 * 60 + 20)).toBe("12 min");
    expect(formatPracticeTime(2 * 3600 + 5 * 60)).toBe("2 h 05");
  });
});
