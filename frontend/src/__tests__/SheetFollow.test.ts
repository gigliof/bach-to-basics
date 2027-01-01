/** Where the sheet goes: after the music, to the place it was paused at, or nowhere */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { followMusic } from "../components/SheetMusic/sheetFollow";
import { syncEngine } from "../engine/SyncEngine";
import { useScoreFix } from "../store/scoreFix";
import { useAppStore } from "../store/useAppStore";

/** Waiting frames, run by hand */
let frames: (() => void)[] = [];
const runFrame = () => {
  const now = frames;
  frames = [];
  now.forEach((f) => f());
};

/** alphaTab's ticks for a second at the usual 120 beats a minute */
const SECOND = 1920;
let seconds = 0;

/** A sheet with a beat each second: 100 px further down, or to the right */
function sheet({ horizontal = false, paged = false } = {}) {
  const cursor = { left: 0, top: 0 };
  const area = {
    scrollTop: 0,
    scrollLeft: 0,
    clientHeight: 500,
    clientWidth: 1000,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    scrollTo: vi.fn(({ top }: { top: number }) => (area.scrollTop = top)),
  };
  const host = {
    getBoundingClientRect: () => ({ left: -area.scrollLeft, top: -area.scrollTop }),
    querySelector: () => ({ getBoundingClientRect: () => cursor }),
  };
  const api = {
    tickPosition: 0,
    tracks: [{ index: 0 }],
    tickCache: { findBeat: (_: unknown, tick: number) => ({ beat: { at: tick / SECOND } }) },
    boundsLookup: {
      findBeat: ({ at }: { at: number }) => ({
        onNotesX: at * 100,
        barBounds: { masterBarBounds: { realBounds: { y: at * 100 } } },
      }),
    },
  };
  const follow = followMusic({
    api: api as never,
    host: () => host as never,
    area: () => area as never,
    horizontal,
    ready: () => true,
    paged: () => paged,
  });
  return { api, area, cursor, follow };
}

const song = (id: string) => ({ id, tempoMap: [], ppq: 480 }) as unknown as MusicDocument;

beforeEach(() => {
  frames = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.advanceTimersByTime(1000);
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => (frames[id - 1] = () => {}));
  vi.spyOn(syncEngine, "state", "get").mockImplementation(
    () => ({ currentSeconds: seconds }) as never
  );
  useScoreFix.setState({ fixing: false });
  useAppStore.setState({ document: song("a"), status: "paused", reviewOpen: false });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  useAppStore.setState({ document: null, status: "stopped", reviewOpen: false });
});

describe("a score just drawn", () => {
  it("opens where the music is paused, also when it's drawn twice", () => {
    seconds = 20;
    const { api, area, follow } = sheet();
    follow.scoreRead();
    follow.scoreDrawn();
    expect(api.tickPosition).toBe(20 * SECOND);
    expect(area.scrollTop).toBe(2000 - 150); // 30% from the top
    // Drawn again, to fit its place: the browser kept it at the top
    area.scrollTop = 0;
    follow.forgetPlace();
    follow.scoreDrawn();
    expect(area.scrollTop).toBe(1850);
  });

  it("stays at the top when the music hasn't started", () => {
    seconds = 0;
    const { area, follow } = sheet();
    follow.scoreRead();
    follow.scoreDrawn();
    expect(area.scrollTo).not.toHaveBeenCalled();
  });

  it("isn't taken back to the music once it has arrived", () => {
    seconds = 20;
    const { area, follow } = sheet();
    follow.scoreRead();
    follow.scoreDrawn();
    vi.advanceTimersByTime(1100);
    area.scrollTo.mockClear();
    follow.forgetPlace();
    follow.scoreDrawn(); // the window changed size
    expect(area.scrollTo).not.toHaveBeenCalled();
  });

  it("stays where a note is being fixed, but another song arrives as usual", () => {
    seconds = 20;
    const { api, area, follow } = sheet();
    follow.scoreRead();
    follow.scoreDrawn();
    useScoreFix.setState({ fixing: true });
    area.scrollTo.mockClear();
    follow.forgetPlace();
    follow.scoreRead();
    api.tickPosition = 0;
    follow.goToPausedPlace();
    expect(api.tickPosition).toBe(20 * SECOND); // the cursor does go back
    expect(area.scrollTo).not.toHaveBeenCalled();
    useAppStore.setState({ document: song("b") });
    follow.scoreRead();
    follow.scoreDrawn();
    expect(area.scrollTo).toHaveBeenCalled();
  });

  it("leaves a test's review to choose the place", () => {
    seconds = 20;
    useAppStore.setState({ reviewOpen: true });
    const { api, area, follow } = sheet();
    follow.scoreRead();
    follow.scoreDrawn();
    expect(api.tickPosition).toBe(20 * SECOND);
    expect(area.scrollTo).not.toHaveBeenCalled();
  });
});

describe("the sheet while the music moves", () => {
  it("looks at the cursor a frame later when it plays, a few times a second", () => {
    useAppStore.setState({ status: "playing" });
    const { area, cursor, follow } = sheet();
    cursor.top = 900;
    follow.moveTo(9);
    expect(area.scrollTo).not.toHaveBeenCalled();
    runFrame();
    expect(area.scrollTop).toBe(750);
    cursor.top = 1900;
    follow.moveTo(10);
    runFrame();
    expect(area.scrollTo).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300);
    follow.moveTo(10.3);
    runFrame();
    expect(area.scrollTo).toHaveBeenCalledTimes(2);
  });

  it("goes to a place chosen while it's paused, but not for a line or less", () => {
    const { area, follow } = sheet();
    follow.moveTo(20);
    expect(area.scrollTop).toBe(1850);
    follow.moveTo(20.5);
    expect(area.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("leaves the pages to turn by themselves", () => {
    const { area, follow } = sheet({ paged: true });
    follow.moveTo(20);
    expect(area.scrollTo).not.toHaveBeenCalled();
  });

  it("glides along the line in Both, and rests when it gets there", () => {
    const { area, follow } = sheet({ horizontal: true });
    follow.moveTo(20);
    let last = 0;
    let count = 0;
    while (frames.length && count++ < 500) {
      runFrame();
      expect(area.scrollLeft).toBeGreaterThanOrEqual(last);
      last = area.scrollLeft;
    }
    expect(area.scrollLeft).toBeCloseTo(2000 - 400, 0); // 40% from the left
    expect(count).toBeLessThan(200);
  });

  it("does nothing more once it's stopped", () => {
    useAppStore.setState({ status: "playing" });
    const { area, cursor, follow } = sheet();
    cursor.top = 900;
    follow.moveTo(9);
    follow.stop();
    runFrame();
    expect(area.scrollTo).not.toHaveBeenCalled();
  });
});
