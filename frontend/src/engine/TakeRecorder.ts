/**
 * Writes down what you play along with the song, from the first note to where it
 * stops, pauses or goes elsewhere (a loop going round too). What becomes of it
 * is up to the caller: utils/takes.ts puts it together, store/takes.ts holds it.
 */
import type { PlayedNote } from "@bach-to-basics/shared";
import type { TakeLog } from "../utils/takes";
import bus from "./EventBus";
import { syncEngine } from "./SyncEngine";
import { TEST_WINDOW_MS } from "./TestScorer";

type Keys = TakeLog["keys"];

/** The song is over this close to its end (seconds) */
const AT_END_SECONDS = 0.3;

export interface TakeRecorderOptions {
  /** Whether what's played now is to be written down */
  wanted: () => boolean;
  transpose: () => number;
  /** How long the song is (seconds) */
  total: () => number;
  onLog: (log: TakeLog) => void;
}

/** Starts writing; returns a function that stops it */
export function startTakeRecorder(options: TakeRecorderOptions): () => void {
  const { wanted, transpose, total, onLog } = options;
  let log: TakeLog | null = null;
  let tested = false;
  /** The pedal is down */
  let pedal = false;
  /** The end of the song leaves a moment for its last notes */
  let closing: ReturnType<typeof setTimeout> | null = null;
  const now = () => performance.now();

  const begin = (early: Keys = []) => {
    const at = now();
    log = {
      song: [],
      keys: early,
      pedal: pedal ? [{ at, up: null }] : [],
      speed: syncEngine.state.tempoMultiplier,
      transpose: transpose(),
      end: 0,
      cut: true,
    };
    tested = false;
  };

  /** It ended just now, or a moment ago: the last notes may still come */
  const close = (cut: boolean) => {
    if (closing) clearTimeout(closing);
    closing = null;
    const done = log;
    log = null;
    if (done?.song.length && done.keys.length) onLog({ ...done, end: done.end || now(), cut });
  };

  const onState = ({ status }: { status: string }) => {
    if (status === "playing") {
      if (closing) close(false);
      if (!log && wanted()) begin();
      return;
    }
    if (!log || closing) return;
    const last = log.song[log.song.length - 1];
    const reached = last ? last.note.startSeconds + ((now() - last.at) / 1000) * log.speed : 0;
    const over = tested || (status === "stopped" && reached >= total() - AT_END_SECONDS);
    if (!over) return close(true);
    log.end = now();
    closing = setTimeout(() => close(false), TEST_WINDOW_MS);
  };
  const onLoaded = () => {
    if (closing) clearTimeout(closing);
    closing = null;
    log = null; // another song, so there's nothing to hear it against
  };
  const onTestEnd = () => {
    tested = true;
  };
  const onSeek = () => {
    if (!log || closing) return;
    // A key pressed just before a loop goes round may be for its first note
    const at = now();
    const recent = log.song.filter((n) => at - n.at <= TEST_WINDOW_MS);
    const early = log.keys.filter(
      (k) =>
        k.up === null &&
        at - k.at <= TEST_WINDOW_MS / 2 &&
        !recent.some((n) => n.note.midi === k.midi)
    );
    close(true);
    if (syncEngine.state.status === "playing" && wanted()) begin(early.map((k) => ({ ...k })));
  };

  const onNote = (n: PlayedNote) => {
    if (!log || closing) return;
    const at = now();
    const ms = ((n.endSeconds - n.startSeconds) * 1000) / log.speed;
    const { id, midi, hand, startSeconds } = n;
    log.song.push({
      note: { id, midi, hand, startSeconds },
      at,
      ...(n.ornament && {
        ornament: { midis: new Set(n.ornament.map((o) => o.midi)), until: at + ms },
      }),
    });
  };
  const onKey = (e: { midi: number; velocity: number; audition?: boolean }) => {
    if (e.audition || !log) return;
    onKeyUp(e); // pressed again with no word of it going up
    log.keys.push({ midi: e.midi, velocity: e.velocity, at: now(), up: null });
  };
  const onKeyUp = ({ midi }: { midi: number }) => {
    const key = log?.keys.find((k) => k.midi === midi && k.up === null);
    if (key) key.up = now();
  };
  const onPedal = ({ down }: { down: boolean }) => {
    pedal = down;
    if (!log) return;
    const last = log.pedal[log.pedal.length - 1];
    if (down) log.pedal.push({ at: now(), up: null });
    else if (last && last.up === null) last.up = now();
  };

  const events = [
    ["transport:stateChange", onState],
    ["transport:seek", onSeek],
    ["document:loaded", onLoaded],
    ["test:finished", onTestEnd],
    ["note:on", onNote],
    ["input:note:on", onKey],
    ["input:note:off", onKeyUp],
    ["input:sustain", onPedal],
  ] as const;
  for (const [name, handler] of events) bus.on(name, handler as never);
  return () => {
    if (closing) clearTimeout(closing);
    log = null;
    for (const [name, handler] of events) bus.off(name, handler as never);
  };
}
