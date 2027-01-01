/** Both: the score as one long line of music, as large as its band allows */
import type { AlphaTabApi } from "@coderline/alphatab";
import { useAppStore } from "../../store/useAppStore";

/** The scale it starts at, the range it may be fitted into, and the share of the band it takes */
export const STRIP_SCALE = 0.62;
const STRIP_SCALE_MIN = 0.4;
const STRIP_SCALE_MAX = 1.4;
const STRIP_SHARE = 0.94;
/** The room the chord names take above the score (SheetChordLabels) */
const CHORD_NAMES_HEIGHT = 16;
/** The surface's padding, above and below */
const PADDING = 16;

interface StripParts {
  api: Pick<AlphaTabApi, "settings" | "boundsLookup" | "updateSettings" | "render">;
  band: () => HTMLElement | null;
  surface: () => HTMLElement | null;
}

/**
 * Fits the line of music to its band, in the middle of it. A tall score (8va
 * lines, ledger lines, big chords) is shrunk so it's never cut off, a short one
 * enlarged. Checked again when the band changes and after every drawing, where a
 * change under 5% doesn't count, or it would draw for ever.
 */
export function fitStrip({ api, band, surface }: StripParts) {
  // One at a time: a second one in the same frame would measure the drawing
  // from before the first, and the two would redraw the score for ever.
  let frame = 0;
  let redrawing = false; // at another size, not finished yet
  let stopped = false;

  const fit = () => {
    const room = band();
    const sheet = surface();
    const line = api.boundsLookup?.staffSystems?.[0]?.realBounds;
    if (redrawing || !room || !sheet || !(line && line.h > 0)) return;
    const current = Number(api.settings.display.scale);
    const above = useAppStore.getState().settings.sheetChordNames ? CHORD_NAMES_HEIGHT : 0;
    const available = room.clientHeight - PADDING - above;
    // The line of music itself: alphaTab leaves room around it
    // (`top`, as a transform would take the docked toolbars along)
    sheet.style.top = `${Math.round(above + available / 2 - line.y - line.h / 2)}px`;
    const fill = (available * STRIP_SHARE * current) / line.h;
    const target = Math.max(STRIP_SCALE_MIN, Math.min(STRIP_SCALE_MAX, fill));
    if (Math.abs(target - current) / current < 0.05) return;
    api.settings.display.scale = target;
    redrawing = true;
    api.updateSettings();
    api.render();
  };
  const soon = () => {
    if (stopped) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  };

  const watch = new ResizeObserver(soon);
  const room = band();
  if (room) watch.observe(room);
  const stopWatching = useAppStore.subscribe((s, before) => {
    if (s.settings.sheetChordNames !== before.settings.sheetChordNames) soon();
  });
  return {
    scoreDrawn() {
      redrawing = false;
      soon();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      stopWatching();
    },
  };
}
