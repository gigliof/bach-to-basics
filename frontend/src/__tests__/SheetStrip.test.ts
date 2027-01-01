/** The line of music in Both: as large as its band, never cut off, never drawn for ever */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STRIP_SCALE, fitStrip } from "../components/SheetMusic/sheetStrip";
import { useAppStore } from "../store/useAppStore";

let frames: (() => void)[] = [];
const runFrame = () => {
  const now = frames;
  frames = [];
  now.forEach((f) => f());
};

/** A band this high, and music this high at full scale */
function strip(height: number, music: number) {
  const band = { clientHeight: height };
  const surface = { style: { top: "" } };
  const api = {
    settings: { display: { scale: STRIP_SCALE } },
    get boundsLookup() {
      const h = music * api.settings.display.scale;
      return { staffSystems: [{ realBounds: { y: 10, h } }] };
    },
    updateSettings: vi.fn(),
    render: vi.fn(),
  };
  const fit = fitStrip({
    api: api as never,
    band: () => band as never,
    surface: () => surface as never,
  });
  /** As alphaTab does: each drawing asked for is finished, and says so */
  const settle = () => {
    let drawn = 0;
    fit.scoreDrawn();
    for (let i = 0; i < 20 && frames.length; i++) {
      runFrame();
      if (api.render.mock.calls.length > drawn) {
        drawn = api.render.mock.calls.length;
        fit.scoreDrawn();
      }
    }
    return drawn;
  };
  return { api, band, surface, fit, settle };
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => (frames[id - 1] = () => {}));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  useAppStore.getState().updateSettings({ sheetChordNames: false });
});
afterEach(() => vi.unstubAllGlobals());

it("fills the band, and is drawn again only once", () => {
  const { api, settle } = strip(216, 200);
  expect(settle()).toBe(1);
  expect(api.settings.display.scale).toBeCloseTo(0.94, 2);
});

it("shrinks tall music, and enlarges low music only so far", () => {
  const tall = strip(216, 400);
  tall.settle();
  expect(tall.api.settings.display.scale).toBeCloseTo(0.47, 2);
  const low = strip(216, 50);
  low.settle();
  expect(low.api.settings.display.scale).toBe(1.4);
});

it("keeps the chord names in sight above the music", () => {
  const { surface, api, settle } = strip(216, 200);
  settle();
  const room = () => parseFloat(surface.style.top) + 10; // the music's own top
  const before = api.settings.display.scale;
  useAppStore.getState().updateSettings({ sheetChordNames: true });
  settle();
  expect(api.settings.display.scale).toBeLessThan(before);
  expect(room()).toBeGreaterThanOrEqual(16);
});

it("leaves a drawing of a closed sheet alone", () => {
  const { api, fit } = strip(216, 200);
  fit.stop();
  fit.scoreDrawn();
  runFrame();
  expect(api.render).not.toHaveBeenCalled();
});
