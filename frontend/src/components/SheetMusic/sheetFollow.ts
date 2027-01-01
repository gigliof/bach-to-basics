/** Keeps the music in sight: the cursor goes to its place, and the sheet scrolls after it */
import type { AlphaTabApi } from "@coderline/alphatab";
import { syncEngine } from "../../engine/SyncEngine";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { secondsToAtTick } from "../../utils/sheetEditing";

/** A new score may be drawn again within this time, to fit its place */
const ARRIVAL_MS = 1000;
/** On a page, the cursor is looked at this often (about 4 times a second) */
const LOOK_MS = 250;
/** ... and the page only moves for more than this, in pixels */
const WORTH_SCROLLING = 80;

interface SheetParts {
  api: Pick<AlphaTabApi, "tracks" | "tickCache" | "boundsLookup" | "tickPosition">;
  /** What alphaTab draws in */
  host: () => HTMLElement | null;
  /** What scrolls */
  area: () => HTMLElement | null;
  /** One long line of music, instead of pages */
  horizontal: boolean;
  /** Whether there's a score with a cursor to move */
  ready: () => boolean;
  /** A page at a time (SheetPages) does its own following */
  paged: () => boolean;
}

export type SheetFollow = ReturnType<typeof followMusic>;

export function followMusic({ api, host, area, horizontal, ready, paged }: SheetParts) {
  let lastTop = -1;
  let lastLook = 0;
  let followFrame = 0;

  // ── The long line glides ──────────────────────────────────────────────────
  // Instead of jumping from bar to bar. The 0.12 is a gentle chase (~0.13 s) that
  // also averages out the ~8 steps a second of the cursor. It stops by itself once
  // the music is paused and it has arrived; the next place to go starts it again.
  let glideTo = 0;
  let glideFrame: number | null = null;
  const glide = () => {
    const el = area();
    let settling = false;
    if (el) {
      const diff = glideTo - el.scrollLeft;
      if (Math.abs(diff) > 0.5) {
        el.scrollLeft += diff * 0.12;
        settling = true;
      }
    }
    glideFrame =
      useAppStore.getState().status === "playing" || settling ? requestAnimationFrame(glide) : null;
  };

  /** Scrolls until this point of the window is where it's read from */
  const scrollToShow = (x: number, y: number) => {
    const el = area();
    if (!el) return;
    const { left, top } = el.getBoundingClientRect();
    if (horizontal) {
      // About 40% from the left, so there's music ahead to read
      glideTo = Math.max(0, x - left + el.scrollLeft - el.clientWidth * 0.4);
      glideFrame ??= requestAnimationFrame(glide);
    } else if (!paged()) {
      // About 30% from the top
      const target = Math.max(0, y - top + el.scrollTop - el.clientHeight * 0.3);
      if (Math.abs(target - lastTop) <= WORTH_SCROLLING) return;
      lastTop = target;
      el.scrollTo({ top: target, behavior: "smooth" });
    }
  };

  const followCursor = () => {
    const cursor =
      host()?.querySelector<HTMLElement>(".at-cursor-beat") ??
      host()?.querySelector<HTMLElement>(".at-cursor-bar");
    if (!cursor) return;
    const { left, top } = cursor.getBoundingClientRect();
    const now = performance.now();
    if (!horizontal && now - lastLook < LOOK_MS) return;
    lastLook = now;
    scrollToShow(left, top);
  };

  const followPlace = (tick: number) => {
    const tracks = new Set(api.tracks.map((t) => t.index));
    const beat = api.tickCache?.findBeat(tracks, tick)?.beat;
    const at = beat && api.boundsLookup?.findBeat(beat);
    const place = host()?.getBoundingClientRect();
    if (!place || !at) return;
    scrollToShow(place.left + at.onNotesX, place.top + at.barBounds.masterBarBounds.realBounds.y);
  };

  const moveTo = (seconds: number, follow = true) => {
    const { document: doc, status } = useAppStore.getState();
    if (!ready() || !doc) return;
    const tick = secondsToAtTick(seconds, doc.tempoMap ?? [], doc.ppq ?? 480);
    try {
      api.tickPosition = tick;
    } catch {
      return;
    }
    if (!follow) return;
    // alphaTab moves its cursor some frames later. Playing, the next tick makes
    // up for that; paused, there's no next one, so look the place up instead.
    const ticking = status === "playing" || status === "waiting";
    cancelAnimationFrame(followFrame); // the last one, not looked at yet
    if (ticking) followFrame = requestAnimationFrame(followCursor);
    else followPlace(tick);
  };

  // ── A score just drawn opens where the music is ───────────────────────────
  let shownSong: string | null = null;
  let arriving = false; // it's being drawn for the first time, maybe more than once
  let arrivalTimer: ReturnType<typeof setTimeout> | undefined;
  /** Just drawn with the music paused halfway: no tick comes to bring the cursor */
  const goToPausedPlace = () => {
    const seconds = syncEngine.state.currentSeconds;
    const { status, reviewOpen } = useAppStore.getState();
    if (seconds <= 0 || status === "playing") return;
    // A note was fixed: the sheet stays where it's being worked on.
    // A test's review goes to the bars that went worst (SheetReview).
    moveTo(seconds, arriving && !reviewOpen);
  };

  return {
    moveTo,
    goToPausedPlace,
    /** alphaTab has read a score, and will draw it */
    scoreRead() {
      const song = useAppStore.getState().document?.id ?? null;
      arriving = song !== shownSong || !useScoreFix.getState().fixing;
      shownSong = song;
    },
    scoreDrawn() {
      if (!arriving) return;
      goToPausedPlace();
      clearTimeout(arrivalTimer);
      arrivalTimer = setTimeout(() => (arriving = false), ARRIVAL_MS);
    },
    /** Something else scrolled the sheet: the next place counts as far away */
    forgetPlace() {
      lastTop = -1000;
    },
    stop() {
      clearTimeout(arrivalTimer);
      cancelAnimationFrame(followFrame);
      if (glideFrame !== null) cancelAnimationFrame(glideFrame);
      glideFrame = null;
    },
  };
}
