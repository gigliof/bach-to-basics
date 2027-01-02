import { useEffect } from "react";
import bus from "../engine/EventBus";
import { useAppStore } from "../store/useAppStore";
import { useRoutine } from "../store/routine";
import {
  IDLE_AFTER_NOTE_MS,
  addPractice,
  dayKey,
  loadPracticeLog,
  savePracticeLog,
} from "../store/practiceLog";

/** Seconds counted but not saved yet, per day and song */
let pending: { day: string; songId: string; seconds: number }[] = [];

/** When a note was last played (ms); 0: not since the subject changed */
let lastNoteAt = 0;
/** What is being practised instead of the open song */
let subject: string | null = null;

/** Count what's played from now on for this instead of the open song (null: the song again) */
export function setPracticeSubject(id: string | null) {
  subject = id;
  lastNoteAt = 0;
}

/** Write what's been counted to the log (Stats calls it before reading) */
export function flushPracticeLog() {
  if (!pending.length) return;
  let log = loadPracticeLog();
  for (const p of pending) log = addPractice(log, p.day, p.songId, p.seconds);
  pending = [];
  savePracticeLog(log);
}

const TICK_MS = 1000;
const SAVE_EVERY_TICKS = 15;

/**
 * Counts practice time for the open song: while the player runs (in Wait
 * mode only while you keep playing) and while you play with it paused, up
 * to IDLE_AFTER_NOTE_MS after the last note. Mounted once, by the app.
 */
export function usePracticeTracker() {
  useEffect(() => {
    let ticks = 0;
    const onNote = ({ audition }: { audition?: boolean }) => {
      // "audition": hearing a note by tapping it on the sheet, not playing
      if (!audition) lastNoteAt = Date.now();
    };
    const onHeard = () => onNote({});
    bus.on("input:note:on", onNote as never);
    bus.on("input:heard", onHeard);

    const timer = window.setInterval(() => {
      const { document: doc, status } = useAppStore.getState();
      const sinceNote = Date.now() - lastNoteAt;
      const songId = subject ?? doc?.id;
      const active =
        !!songId &&
        globalThis.document.visibilityState === "visible" &&
        // Wait mode ("waiting") counts like a pause: only while notes come in,
        // so the app held at a wait point with nobody there doesn't add up
        (status === "playing" || sinceNote < IDLE_AFTER_NOTE_MS);
      if (active) {
        const day = dayKey(new Date());
        const last = pending[pending.length - 1];
        if (last && last.day === day && last.songId === songId) last.seconds += TICK_MS / 1000;
        else pending.push({ day, songId, seconds: TICK_MS / 1000 });
        useRoutine.getState().count(songId, TICK_MS / 1000);
      }
      if (++ticks % SAVE_EVERY_TICKS === 0) flushPracticeLog();
    }, TICK_MS);

    // Save before the page goes away or to the background (the iPad may kill it)
    const onHide = () => {
      if (globalThis.document.visibilityState === "hidden") flushPracticeLog();
    };
    globalThis.document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushPracticeLog);

    return () => {
      bus.off("input:note:on", onNote as never);
      bus.off("input:heard", onHeard);
      window.clearInterval(timer);
      globalThis.document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushPracticeLog);
      flushPracticeLog();
    };
  }, []);
}
