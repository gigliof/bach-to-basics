import { EventsTicker, Ticker, UPDATE_PRIORITY, type Application } from "pixi.js";

/**
 * Render a PixiJS app only while something is changing.
 *
 * By default a PixiJS Application redraws the whole canvas every animation
 * frame, even when nothing moves - which kept a paused app at ~15% CPU per
 * canvas and made tablets run warm. This stops the app's ticker once it has
 * been quiet for `idleMs`, and returns a `wake()` to call whenever the scene
 * changes (playback ticks, key presses, settings, resize...). While playback
 * runs, its per-frame ticks keep the ticker awake, so animation is unchanged.
 *
 * The idle check runs at UTILITY priority, after the app's own render (LOW),
 * so the last frame is always drawn before the ticker sleeps.
 *
 * Call it after app.init(): it also detaches PixiJS's EventsTicker, which runs
 * on Ticker.system every frame forever to re-fire hover events for objects
 * that move under a still pointer. Our only interactive objects (piano keys)
 * never move, and real pointer moves still produce hover events.
 */
/**
 * Apps currently awake. PixiJS's shared Ticker.system (renderer housekeeping:
 * texture/renderable garbage collection) also runs every frame; it's paused
 * while every app sleeps - nothing is allocated then - and restarted on wake.
 */
const awake = new Set<Ticker>();
function syncSystemTicker() {
  if (awake.size === 0) Ticker.system.stop();
  else if (!Ticker.system.started) Ticker.system.start();
}

export function renderOnDemand(app: Application, idleMs = 400): (forMs?: number) => void {
  EventsTicker.removeTickerListener();
  let awakeUntil = 0;
  const ticker = app.ticker;
  ticker.add(
    () => {
      if (performance.now() > awakeUntil) {
        ticker.stop();
        awake.delete(ticker);
        syncSystemTicker();
      }
    },
    undefined,
    UPDATE_PRIORITY.UTILITY
  );
  return (forMs = idleMs) => {
    awakeUntil = Math.max(awakeUntil, performance.now() + forMs);
    if (!ticker.started) ticker.start();
    awake.add(ticker);
    syncSystemTicker();
  };
}
