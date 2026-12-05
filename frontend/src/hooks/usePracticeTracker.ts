import { useEffect } from "react";
import bus from "../engine/EventBus";
import { useAppStore } from "../store/useAppStore";
import {
  IDLE_AFTER_NOTE_MS,
  addPractice,
  dayKey,
  loadPracticeLog,
  savePracticeLog,
} from "../store/practiceLog";

/** Seconds counted but not saved yet, per day and song */
let pending: { day: string; songId: string; seconds: number }[] = [];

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
    let lastNoteAt = 0;
    let ticks = 0;
    const onNote = ({ audition }: { audition?: boolean }) => {
      // "audition": hearing a note by tapping it on the sheet, not playing
      if (!audition) lastNoteAt = Date.now();
    };
    bus.on("input:note:on", onNote as never);

    const timer = window.setInterval(() => {
      const { document: doc, status } = useAppStore.getState();
      const sinceNote = Date.now() - lastNoteAt;
      const active =
        !!doc &&
        globalThis.document.visibilityState === "visible" &&
        // Wait mode ("waiting") counts like a pause: only while notes come in,
        // so the app held at a wait point with nobody there doesn't add up
        (status === "playing" || sinceNote < IDLE_AFTER_NOTE_MS);
      if (active && doc) {
        const day = dayKey(new Date());
        const last = pending[pending.length - 1];
        if (last && last.day === day && last.songId === doc.id) last.seconds += TICK_MS / 1000;
        else pending.push({ day, songId: doc.id, seconds: TICK_MS / 1000 });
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
      window.clearInterval(timer);
      globalThis.document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushPracticeLog);
      flushPracticeLog();
    };
  }, []);
}
