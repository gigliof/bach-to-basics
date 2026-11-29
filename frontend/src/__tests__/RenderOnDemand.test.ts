import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Application } from "pixi.js";
import { renderOnDemand } from "../utils/renderOnDemand";

/** A stand-in for PIXI's app.ticker: records listeners, can run one "frame". */
function fakeApp() {
  const listeners: (() => void)[] = [];
  const ticker = {
    started: true,
    add: vi.fn((fn: () => void) => listeners.push(fn)),
    start: vi.fn(() => (ticker.started = true)),
    stop: vi.fn(() => (ticker.started = false)),
    frame: () => listeners.forEach((fn) => fn()),
  };
  return { app: { ticker } as unknown as Application, ticker };
}

describe("renderOnDemand", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps rendering while woken, then sleeps once quiet", () => {
    const { app, ticker } = fakeApp();
    const wake = renderOnDemand(app, 400);
    wake();
    ticker.frame();
    expect(ticker.started).toBe(true);
    vi.advanceTimersByTime(399);
    ticker.frame();
    expect(ticker.started).toBe(true);
    vi.advanceTimersByTime(2);
    ticker.frame();
    expect(ticker.started).toBe(false);
  });

  it("wakes a sleeping ticker", () => {
    const { app, ticker } = fakeApp();
    const wake = renderOnDemand(app, 400);
    vi.advanceTimersByTime(1);
    ticker.frame(); // nothing pending: goes to sleep
    expect(ticker.started).toBe(false);
    wake();
    expect(ticker.start).toHaveBeenCalled();
    expect(ticker.started).toBe(true);
  });

  it("a longer wake (e.g. a fade-in) isn't cut short by a shorter one", () => {
    const { app, ticker } = fakeApp();
    const wake = renderOnDemand(app, 400);
    wake(1000);
    wake(); // 400 ms
    vi.advanceTimersByTime(700);
    ticker.frame();
    expect(ticker.started).toBe(true);
  });

  it("repeated wakes (playback ticks) keep it awake indefinitely", () => {
    const { app, ticker } = fakeApp();
    const wake = renderOnDemand(app, 400);
    for (let i = 0; i < 100; i++) {
      wake();
      vi.advanceTimersByTime(16);
      ticker.frame();
    }
    expect(ticker.started).toBe(true);
  });
});
