/**
 * Practice time, kept on this device: seconds per day and per song.
 *
 * It counts while the player runs (Wait mode included, while you're playing)
 * and while you play the MIDI keyboard with the song paused, up to
 * IDLE_AFTER_NOTE_MS after the last note. The app open with nobody playing
 * doesn't count. Days are local days (where you are, not UTC).
 *
 * Stored in localStorage as { version: 1, days: { "2026-12-05": { songId: s } } }:
 * a few dozen bytes a day, so years fit.
 */

export const PRACTICE_LOG_KEY = "b2b-practice-log";
/** Playing the keyboard with the song paused counts this long after each note */
export const IDLE_AFTER_NOTE_MS = 30_000;
/** A day needs this much practice to keep the streak going */
export const STREAK_MIN_SECONDS = 60;

export type PracticeLog = Record<string, Record<string, number>>;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const defaultStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** The local day of a date, as "YYYY-MM-DD" */
export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/** The day `n` days before `date` (negative: after) */
export function daysBefore(date: Date, n: number): Date {
  // Calendar arithmetic, so a daylight-saving change doesn't skip or repeat a day
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - n, 12);
}

export function loadPracticeLog(store: Storage | null = defaultStorage()): PracticeLog {
  try {
    const raw = store?.getItem(PRACTICE_LOG_KEY);
    const parsed = raw ? (JSON.parse(raw) as { version?: number; days?: PracticeLog }) : null;
    return parsed?.version === 1 && parsed.days ? parsed.days : {};
  } catch {
    return {};
  }
}

export function savePracticeLog(log: PracticeLog, store: Storage | null = defaultStorage()) {
  try {
    store?.setItem(PRACTICE_LOG_KEY, JSON.stringify({ version: 1, days: log }));
  } catch {
    /* storage full or unavailable: practice time isn't worth an error */
  }
}

/** A new log with `seconds` more for `songId` on `day` */
export function addPractice(
  log: PracticeLog,
  day: string,
  songId: string,
  seconds: number
): PracticeLog {
  if (seconds <= 0) return log;
  const songs = { ...(log[day] ?? {}) };
  songs[songId] = (songs[songId] ?? 0) + seconds;
  return { ...log, [day]: songs };
}

export function dayTotal(log: PracticeLog, day: string): number {
  return Object.values(log[day] ?? {}).reduce((a, b) => a + b, 0);
}

/** Seconds per day for the `n` days up to and including `today`, oldest first */
export function lastDays(
  log: PracticeLog,
  n: number,
  today: Date
): { day: string; date: Date; seconds: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const date = daysBefore(today, n - 1 - i);
    const day = dayKey(date);
    return { day, date, seconds: dayTotal(log, day) };
  });
}

export function totalSeconds(log: PracticeLog): number {
  return Object.keys(log).reduce((sum, day) => sum + dayTotal(log, day), 0);
}

const practised = (log: PracticeLog, date: Date) =>
  dayTotal(log, dayKey(date)) >= STREAK_MIN_SECONDS;

/**
 * Days in a row with practice, up to today. Today not practised yet doesn't
 * break it: the streak still counts from yesterday until the day is over.
 */
export function currentStreak(log: PracticeLog, today: Date): number {
  const start = practised(log, today) ? 0 : 1;
  let n = 0;
  while (practised(log, daysBefore(today, start + n))) n++;
  return n;
}

/** The longest run of days in a row with practice */
export function bestStreak(log: PracticeLog): number {
  const days = Object.keys(log)
    .filter((d) => dayTotal(log, d) >= STREAK_MIN_SECONDS)
    .sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const d of days) {
    const [y, m, day] = d.split("-").map(Number);
    const date = new Date(y!, m! - 1, day, 12);
    run = prev && dayKey(daysBefore(date, 1)) === dayKey(prev) ? run + 1 : 1;
    best = Math.max(best, run);
    prev = date;
  }
  return best;
}

/** Each song's total, and the last day it was practised; most practised first */
export function songTotals(
  log: PracticeLog
): { songId: string; seconds: number; lastDay: string }[] {
  const by = new Map<string, { seconds: number; lastDay: string }>();
  for (const day of Object.keys(log).sort()) {
    for (const [songId, s] of Object.entries(log[day]!)) {
      const t = by.get(songId) ?? { seconds: 0, lastDay: day };
      by.set(songId, { seconds: t.seconds + s, lastDay: day });
    }
  }
  return [...by.entries()]
    .map(([songId, t]) => ({ songId, ...t }))
    .sort((a, b) => b.seconds - a.seconds);
}

/** "0 min", "45 s", "12 min", "2 h 05" */
export function formatPracticeTime(seconds: number): string {
  if (seconds <= 0) return "0 min";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}
