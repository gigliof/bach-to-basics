import type { NoteEvent } from "@bach-to-basics/shared";
import type { MidiOut } from "./MidiOut";
import { withSampleFallback } from "../utils/sampleStorage";

/** smplr's note scheduler (type only: smplr itself is loaded lazily) */
type Scheduler = ReturnType<typeof import("smplr").Scheduler>;

// ── Instrument catalogue ──────────────────────────────────────────────────────

export type InstrumentId =
  | "grand" // Splendid Grand Piano (SplendidGrandPiano)
  | "bright" // Bright Acoustic Piano (Soundfont)
  | "electric" // CP80 Electric Grand (ElectricPiano)
  | "harpsichord" // Harpsichord (Soundfont)
  | "honkytonk"; // Honky-Tonk Piano (Soundfont)

export const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  grand: "Grand",
  bright: "Bright",
  electric: "E-Piano",
  harpsichord: "Harpsi",
  honkytonk: "Honky",
};

// Minimal common interface shared by all smplr players. Exported so the
// MP3 export pipeline can type the offline-rendering player the same way.
export type Player = {
  /** Resolves once the samples are loaded and the instrument can play */
  ready: Promise<void>;
  /** `time` (seconds, relative to ctx.currentTime) + `duration` enable
   *  offline batch rendering - if omitted, the note plays immediately. */
  start(opts: {
    note: number;
    velocity?: number;
    stopId?: number | string;
    time?: number;
    duration?: number;
  }): unknown;
  stop(opts?: { stopId?: number | string }): void;
};

/**
 * Build a smplr player for the given instrument against any AudioContext-like.
 *
 * smplr is imported DYNAMICALLY here (not at module top level) so it lands in
 * its own lazy chunk instead of the main bundle. The piano keyboard (PixiJS),
 * falling notes, and sheet music don't need smplr to render, so keeping it out
 * of the critical path lets the first paint happen much sooner. smplr only
 * loads on the first audio interaction (pre-warm on mount, or first note).
 *
 * Accepts `BaseAudioContext` (the common parent of both AudioContext and
 * OfflineAudioContext) so callers can pass an offline context for batch
 * rendering. The smplr instruments accept either.
 */
export async function createPlayer(
  id: InstrumentId,
  ctx: BaseAudioContext,
  options: { scheduler?: Scheduler } = {}
): Promise<Player> {
  const { SplendidGrandPiano, Soundfont, ElectricPiano, HttpStorage } = await import("smplr");
  // Missing or broken sample files fall back to a neighbouring sample
  const common = { storage: withSampleFallback(HttpStorage), ...options };
  switch (id) {
    case "grand":
      return SplendidGrandPiano(ctx, common);
    case "bright":
      return Soundfont(ctx, {
        instrument: "bright_acoustic_piano",
        ...common,
      });
    case "electric":
      return ElectricPiano(ctx, { instrument: "CP80", ...common });
    case "harpsichord":
      return Soundfont(ctx, { instrument: "harpsichord", ...common });
    case "honkytonk":
      return Soundfont(ctx, { instrument: "honkytonk_piano", ...common });
  }
}

// ── AudioEngine ───────────────────────────────────────────────────────────────

/** A note played by the app for you to hear, not part of the open song */
export interface PhraseNote {
  midi: number;
  /** Seconds from the start of the phrase */
  at: number;
  duration: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private player: Player | null = null;
  private _currentId: InstrumentId = "grand";
  private _loaded = false;
  // Dedup: all callers await the same promise so we never create two AudioContexts
  private _loadPromise: Promise<void> | null = null;
  /** The MIDI piano connected, if it can play, and whether it's to play for the app */
  private midiOut: MidiOut | null = null;
  private onPiano = false;
  private quiet = false;

  /** The piano that plays the notes now; null: the app's own instrument does */
  private get piano() {
    return this.onPiano ? this.midiOut : null;
  }

  /** Nothing is heard from now on, but for ear training's phrases */
  setQuiet(on: boolean) {
    if (on === this.quiet) return;
    this.quiet = on;
    if (on) this.stopAll();
  }

  setMidiOut(out: MidiOut | null) {
    this.changeSound(() => (this.midiOut = out));
  }

  setOnPiano(on: boolean) {
    if (on !== this.onPiano) this.changeSound(() => (this.onPiano = on));
  }

  private changeSound(change: () => void) {
    this.stopAll(); // nothing is left ringing on the one before
    change();
    // Back to the app's instrument, perhaps in the middle of a song
    if (!this.piano && this.ctx) this.load().catch(() => {});
  }

  async load() {
    if (this._loaded || this.piano) return;
    if (this._loadPromise) return this._loadPromise;
    this._loadPromise = (async () => {
      try {
        if (!this.ctx) this.ctx = new AudioContext();
        this.player = await createPlayer(this._currentId, this.ctx);
        await this.player.ready;
        this._loaded = true;
      } catch (err) {
        // Reset the cached promise so the next call can retry. Without this,
        // a one-time failure (CDN hiccup, blocked sample fetch, etc.) would
        // leave _loaded=false and ALL audio permanently silent.
        this._loadPromise = null;
        this.player = null;
        console.error("AudioEngine.load failed:", err);
        throw err;
      }
    })();
    return this._loadPromise;
  }

  /**
   * Switch to a different instrument. If the AudioContext already exists the
   * new instrument is pre-loaded immediately so the next note plays without delay.
   */
  async setInstrument(id: InstrumentId): Promise<void> {
    if (id === this._currentId && this._loaded) return;
    this._currentId = id;
    this._loaded = false;
    this._loadPromise = null;
    // Silence any ongoing audio before swapping the player
    try {
      this.player?.stop?.();
    } catch {
      /* ignore */
    }
    this.player = null;
    // Pre-load the new instrument if an AudioContext already exists
    if (this.ctx) await this.load();
  }

  get loaded() {
    return this._loaded;
  }

  /**
   * Resume the AudioContext after a user gesture. Safe to call repeatedly.
   *
   * Browsers' autoplay policy keeps a freshly-created AudioContext in
   * "suspended" state until a real user gesture. Our `load()` is invoked on
   * mount (before any gesture) so the context exists but produces no sound
   * until this is called from a click/keydown handler.
   */
  /** Pause the audio context (saves battery while nothing plays); wake() resumes it. */
  async suspend() {
    this.piano?.stopAll(); // (it has no end of its own, as a sampled note has)
    if (this.ctx?.state === "running") {
      try {
        await this.ctx.suspend();
      } catch {
        /* ignore */
      }
    }
  }

  /** Whether it can be heard: a browser waits for a press on the screen first */
  get awake() {
    return this.ctx?.state === "running";
  }

  async wake() {
    if (!this.ctx) this.ctx = new AudioContext();
    // ("interrupted" on an iPhone or iPad, after a call or the lock screen)
    if (this.ctx.state !== "running") {
      try {
        await this.ctx.resume();
      } catch {
        /* ignore */
      }
    }
  }

  playNote(note: NoteEvent) {
    if (this.quiet) return;
    if (this.piano) return this.piano.start(note.id, note.midi, note.velocity);
    if (!this.player || !this._loaded) return;
    // Resume in case the AudioContext was created before a user gesture (browser
    // autoplay policy starts it suspended). Fire-and-forget, resolves quickly.
    this.ctx?.resume().catch(() => {});
    // stopId = the note's own id (not its pitch) so releasing this note can't
    // cut off another, overlapping note of the same pitch (e.g. both hands on
    // one key, or legato repeats in audio transcriptions).
    this.player.start({ note: note.midi, velocity: note.velocity, stopId: note.id });
  }

  /** Release one scheduled note started by playNote(). */
  stopScheduledNote(note: NoteEvent) {
    if (this.piano) return this.piano.stop(note.id);
    if (!this.player || !this._loaded) return;
    this.player.stop({ stopId: note.id });
  }

  /** Play a single MIDI note by number - for virtual keyboard clicks. */
  playMidi(midi: number, velocity = 90) {
    if (this.quiet) return;
    if (this.piano) return this.piano.start(`key-${midi}`, midi, velocity);
    if (!this.player || !this._loaded) return;
    // Resume in case the AudioContext was created before a user gesture.
    this.ctx?.resume().catch(() => {});
    this.player.start({ note: midi, velocity, stopId: midi });
  }

  /** Notes to hear, `at` and `duration` in seconds from now. stopPhrase() cancels the rest */
  playPhrase(notes: PhraseNote[]) {
    if (this.piano) return this.piano.playPhrase(notes);
    if (!this.player || !this._loaded || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const { midi, at, duration } of notes)
      this.player.start({ note: midi, velocity: 85, time: now + at, duration, stopId: "phrase" });
  }

  stopPhrase() {
    if (this.piano) return this.piano.stopPhrase();
    this.player?.stop({ stopId: "phrase" });
  }

  stopNote(midi: number) {
    if (this.piano) return this.piano.stop(`key-${midi}`);
    if (!this.player || !this._loaded) return;
    this.player.stop({ stopId: midi });
  }

  stopAll() {
    this.piano?.stopAll();
    try {
      this.player?.stop?.();
    } catch {
      /* ignore */
    }
  }
}
