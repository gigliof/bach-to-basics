import * as Tone from "tone";
import bus from "./EventBus";
import { soundIsFor } from "../utils/soundSession";
import { MidiClock } from "./MidiClock";
import { AudioEngine } from "./AudioEngine";
import type { InstrumentId, PhraseNote } from "./AudioEngine";
import type {
  MusicDocument,
  NoteEvent,
  OrnamentNote,
  PlaybackStatus,
  PlayedNote,
  SustainRange,
} from "@bach-to-basics/shared";
import { countInAt, metronomeClicks, type Click } from "../utils/metronome";
import { ornamentsOf } from "../utils/ornaments";
import { pedalReleaseTimes } from "../utils/sustainPlayback";
import type { VideoMap } from "../utils/videoSync";

/** A video that playback follows; times are in seconds of the video */
export interface VideoPlayer {
  readonly time: number;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setRate(rate: number): void;
}

/** A note of the piece sounding while a video plays */
interface VideoNote {
  note: PlayedNote;
  /** The note of its ornament that's sounding */
  step: number;
  /** When its sound ends (the key goes up at the note's end) */
  soundEnd: number;
  down: boolean;
}

interface SpeedTrainerOpts {
  enabled: boolean;
  startPct: number;
  endPct: number;
  stepPct: number;
  currentPct: number;
}

// How many doc-seconds ahead to emit "note:upcoming" for FallingNotes pre-rendering.
const LOOKAHEAD_DOC_SECONDS = 5.0;
// Wait mode: a key pressed up to this long (wall-clock) before the pause point
// still satisfies the target, so playing slightly ahead of the beat doesn't stall.
const WAIT_EARLY_HIT_MS = 150;
// "Require held notes": letting go this close to a note's written end is normal
// phrasing, not an early release. The larger of the two applies.
const HOLD_TOLERANCE_SECONDS = 0.15;
const HOLD_TOLERANCE_FRACTION = 0.25;
// Following a video: a larger step than this isn't playing on, it's a jump
const VIDEO_JUMP_SECONDS = 1;
// From the start, the video comes in a little before the first bar
const VIDEO_LEAD_SECONDS = 1;
// Audio contexts render (silence) continuously while running, which drains
// tablet batteries; suspend them this long after playback pauses or stops.
const AUDIO_SLEEP_MS = 8000;

/** The metronome's sound */
const createClick = () =>
  new Tone.Synth({
    oscillator: { type: "triangle" },
    envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.02 },
    volume: -8,
  }).toDestination();

export interface SyncEngineState {
  status: PlaybackStatus;
  currentSeconds: number;
  tempoMultiplier: number;
  loopStart: number | null;
  loopEnd: number | null;
  waitMode: boolean;
  activeHands: Set<"left" | "right">;
  metronomeEnabled: boolean;
  handVolume: { left: number; right: number };
  /** Which hand(s) trigger wait-mode pauses. Only relevant when waitMode is on. */
  waitForHand: "left" | "right" | "both";
  /** Wait mode also pauses when a note that should still sound was released early. */
  requireHeldNotes: boolean;
}

/** Keys Wait mode waits for, or will */
export interface WaitTarget {
  /** Where in the piece (seconds) */
  at: number;
  /** In how long, as it plays now (seconds); 0 once it's waiting */
  due: number;
  waiting: boolean;
  /** Another one after each jump, so that the same place counts as new */
  round: number;
  midis: number[];
  /** The ones not played yet */
  left: number[];
}

class SyncEngine {
  private clock = new MidiClock();
  readonly audio = new AudioEngine();

  private doc: MusicDocument | null = null;
  /** Sustain pedal from the file: when pedalled notes' sound stops (see utils/sustainPlayback) */
  private pedalReleases = new Map<string, number>();
  private playFilePedal = true;
  /** What the notes with a trill, mordent or turn play (see utils/ornaments) */
  private ornaments = new Map<string, OrnamentNote[]>();
  private trillFromAbove = false;
  /** Notes played in place of the song's (a take being listened to); null: the song's */
  private instead: { notes: NoteEvent[]; releases: Map<string, number> } | null = null;
  private noteIndex = 0;
  private activeNotes = new Set<string>();

  private _state: SyncEngineState = {
    status: "stopped",
    currentSeconds: 0,
    tempoMultiplier: 1.0,
    loopStart: null,
    loopEnd: null,
    waitMode: false,
    activeHands: new Set(["left", "right"]),
    metronomeEnabled: false,
    handVolume: { left: 1, right: 1 },
    waitForHand: "both",
    requireHeldNotes: false,
  };

  // ── Video ───────────────────────────────────────────────────────────────────
  // While there's a video, it sets the time: the clock above stands still, and
  // notes come from where the video is in the piece (null: not matched yet).
  private video: VideoPlayer | null = null;
  private videoMap: VideoMap | null = null;
  private videoPiano = false;
  private videoNotes: VideoNote[] = [];

  private animFrameId: number | null = null;
  private stateListeners = new Set<(s: SyncEngineState) => void>();

  // Metronome
  private metronome: Tone.Synth | null = null;
  private clicks: Click[] = [];
  private clickIndex = 0;

  // ── Virtual keyboard pending-play tracking ──────────────────────────────────
  // Tracks MIDI notes that are awaiting audio-load before playing.
  // If the user releases a key before the load completes, the entry is removed
  // so the note never fires - preventing stuck/echoing notes.
  private pendingMidiPlays = new Set<number>();

  // ── Wait mode ───────────────────────────────────────────────────────────────
  // Pitches (already transposed) the player still has to hit before playback
  // resumes. Filled when a wait-check event fires at a note group's onset.
  private waitingMidis = new Set<number>();
  // Wall-clock time (performance.now) of each pitch's latest key press, so a
  // note played slightly before the pause point still counts.
  private recentInputs = new Map<number, number>();
  // Live input: keys physically down, and the player's sustain pedal (CC64).
  private heldKeys = new Set<number>();
  private sustainDown = false;
  private softDown = false;
  // "Require held notes": target notes already reached that are still sounding
  // in the score, keyed by note id. Checked at every later wait point.
  private pendingHolds = new Map<string, { note: NoteEvent; midi: number }>();
  /** A microphone listens for the keys; null: none. With `sound`, the app still plays */
  private microphone: { sound: boolean } | null = null;
  /** The last place it waited at, or would have: what's next comes after it */
  private waitedAt = -1;
  private round = 0;
  /** Keys the microphone heard before they were due, and where they belong */
  private heardEarly = { at: -1, midis: new Set<number>() };

  // ── Test Mode ───────────────────────────────────────────────────────────────
  // Hands the player is being tested on (their notes are shown, not played),
  // and where the tested section ends. null = no test running.
  private testHands: Set<"left" | "right"> | null = null;
  private testEndSeconds: number | null = null;
  /** Go back here when it ends (null: a test stops) */
  private testBackTo: number | null = null;

  // ── Practice features ───────────────────────────────────────────────────────
  private renderOffsetMs = 0;
  private transposeSemitones = 0;
  private countInBars: 0 | 1 | 2 = 0;
  private countInTimeouts: ReturnType<typeof setTimeout>[] = [];
  private speedTrainer: SpeedTrainerOpts = {
    enabled: false,
    startPct: 60,
    endPct: 100,
    stepPct: 5,
    currentPct: 60,
  };

  constructor() {
    this.clock.onTick(this.onTick.bind(this));
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /** Notes fixed on the sheet: they can move, come and go, so it goes on from here afresh */
  replaceNotes(doc: MusicDocument) {
    if (this._state.status === "playing") this.pause();
    this.doc = doc;
    this.clicks = metronomeClicks(doc);
    this.updateDocumentNotes(doc.notes);
    this.seekTo(this._state.currentSeconds);
  }

  async loadDocument(doc: MusicDocument) {
    this.stop();
    this.instead = null;
    this.doc = doc;
    this.clicks = metronomeClicks(doc);
    this.clickIndex = 0;
    this.pedalReleases = pedalReleaseTimes(doc.notes, doc.sustainRanges);
    this.findOrnaments();
    this.noteIndex = 0;
    this.activeNotes.clear();
    this.waitingMidis.clear();
    this._state.currentSeconds = 0;
    bus.emit("document:loaded", { id: doc.id, title: doc.title, totalDuration: doc.totalDuration });
    this.emitState("stopped");
  }

  /**
   * Resume both audio contexts (Tone.js + smplr) after a user gesture.
   *
   * Required because browser autoplay policy keeps freshly-created
   * AudioContexts suspended until a real gesture. Our pre-warm in
   * PracticeView creates them on mount (before any gesture), so without
   * this they never produce sound. Call from a click/keydown handler.
   */
  async wakeAudio() {
    soundIsFor("playback");
    try {
      // Start both resumes synchronously: iOS only lets an AudioContext resume
      // inside the user gesture's call stack, not after an await.
      await Promise.all([
        Tone.start(), // Tone.js context
        this.audio.wake(), // smplr context
      ]);
    } catch (err) {
      console.error("SyncEngine.wakeAudio failed:", err);
    }
  }

  private audioSleepTimer: ReturnType<typeof setTimeout> | null = null;

  /** Suspend both audio contexts once playback has been paused/stopped for a while. */
  private scheduleAudioSleep() {
    this.cancelAudioSleep();
    this.audioSleepTimer = setTimeout(() => {
      this.audioSleepTimer = null;
      const s = this._state.status;
      if (s !== "paused" && s !== "stopped") return;
      this.suspendAudio();
    }, AUDIO_SLEEP_MS);
  }

  /** Put both audio contexts to sleep now (e.g. the app went to the background). */
  sleepAudioNow() {
    this.cancelAudioSleep();
    this.suspendAudio();
  }

  private suspendAudio() {
    void this.audio.suspend();
    try {
      const raw = Tone.getContext().rawContext as unknown as AudioContext;
      if (raw.state === "running") void raw.suspend();
    } catch {
      /* no Tone context yet */
    }
  }

  private cancelAudioSleep() {
    if (this.audioSleepTimer !== null) clearTimeout(this.audioSleepTimer);
    this.audioSleepTimer = null;
  }

  /**
   * Swap the document's `notes` array WITHOUT resetting playback state.
   *
   * Used to splice in fingering annotations mid-playback. The new array MUST
   * have the same length, order, and `id`s as the existing one - otherwise
   * `noteIndex` and `activeNotes` would point at stale data.
   *
   * Caveat: notes already scheduled into Tone.js (within ~LOOKAHEAD_DOC_SECONDS
   * of the current position) keep their old `finger` value via closure capture.
   * Notes beyond that window are scheduled fresh on the next tick.
   */
  updateDocumentNotes(notes: NoteEvent[]) {
    if (!this.doc) return;
    this.doc = { ...this.doc, notes };
    this.pedalReleases = pedalReleaseTimes(notes, this.doc.sustainRanges);
    this.findOrnaments();
  }

  /** The notes to play now */
  private get notes(): NoteEvent[] {
    return this.instead?.notes ?? this.doc?.notes ?? [];
  }

  /**
   * Play these notes in place of the song's, from where it is; null: the song's
   * again. Their own pedal holds them, whatever is done with the file's.
   */
  playInstead(notes: NoteEvent[] | null, pedal: SustainRange[] = []) {
    this.instead = notes && { notes, releases: pedalReleaseTimes(notes, pedal) };
    this.rescheduleIfActive();
    if (this._state.status === "paused") this.seekTo(this._state.currentSeconds);
  }

  /** When the pedal lets a note's sound go, if it holds it */
  private pedalEnd({ id }: NoteEvent): number | undefined {
    return (
      this.instead?.releases.get(id) ??
      (this.playFilePedal ? this.pedalReleases.get(id) : undefined)
    );
  }

  private findOrnaments() {
    try {
      this.ornaments = ornamentsOf(this.doc!, this.trillFromAbove);
    } catch (err) {
      // An unusual score still plays, as written
      console.warn("The ornaments couldn't be read:", err);
      this.ornaments = new Map();
    }
  }

  async play(fromSeconds?: number) {
    if (!this.doc) return;
    // Resume audio first, while still inside the click that started playback
    const woke = this.wakeAudio();
    if (this.video) {
      if (fromSeconds !== undefined) this.seek(fromSeconds);
      this.video.play(); // it says when it plays: onVideoPlaying
      return;
    }
    await this.audio.load();
    await woke;

    const startFrom = fromSeconds ?? this._state.currentSeconds;

    // Speed trainer: reset currentPct when starting from the very beginning
    if (this.speedTrainer.enabled && startFrom === 0) {
      this.speedTrainer.currentPct = this.speedTrainer.startPct;
      this._state.tempoMultiplier = this.speedTrainer.startPct / 100;
      this.clock.tempoMultiplier = this._state.tempoMultiplier;
      bus.emit("speedTrainer:stepped", { currentPct: this.speedTrainer.startPct });
    }

    if (this.countInBars > 0) {
      await this._playWithCountIn(startFrom);
    } else {
      this.seekTo(startFrom);
      await this.clock.start(startFrom);
      this.startAnimLoop();
      this.emitState("playing");
    }
  }

  private async _playWithCountIn(startFrom: number) {
    const { beats: beatsPerBar, seconds } = countInAt(this.doc!, startFrom);
    // Beat duration respects current tempo multiplier so count-in matches playback speed
    const beatDurMs = (seconds / this._state.tempoMultiplier) * 1000;
    const totalBeats = this.countInBars * beatsPerBar;

    // Ensure metronome synth exists
    if (!this.metronome) {
      this.metronome = createClick();
    }

    this.emitState("playing"); // Show as playing during count-in

    // Schedule one click per beat
    for (let b = 0; b < totalBeats; b++) {
      const isAccent = b % beatsPerBar === 0;
      const id = setTimeout(() => {
        try {
          this.metronome!.triggerAttackRelease(isAccent ? "C6" : "G5", "32n");
        } catch {
          /* AudioContext not ready */
        }
      }, b * beatDurMs);
      this.countInTimeouts.push(id);
    }

    // After count-in, start actual playback
    const startId = setTimeout(async () => {
      this.countInTimeouts = [];
      this.seekTo(startFrom);
      await this.clock.start(startFrom);
      this.startAnimLoop();
      // status stays "playing"
    }, totalBeats * beatDurMs);
    this.countInTimeouts.push(startId);
  }

  private _cancelCountIn() {
    for (const id of this.countInTimeouts) clearTimeout(id);
    this.countInTimeouts = [];
  }

  pause() {
    this._cancelCountIn();
    this.video?.pause();
    this.releaseVideoNotes();
    this.clock.pause();
    this.stopAnimLoop();
    this.emitState("paused");
  }

  stop() {
    this.endTest(); // a stop always ends a test run
    this._cancelCountIn();
    this.clock.stop();
    this.audio.stopAll();
    this.stopAnimLoop();
    this.noteIndex = 0;
    this.activeNotes.clear();
    this.waitingMidis.clear();
    this.recentInputs.clear();
    this.pendingHolds.clear();
    this._state.currentSeconds = 0;
    this.clickIndex = 0;
    if (this.video) {
      this.video.pause();
      this.releaseVideoNotes();
      this.videoToStart();
    }
    this.emitState("stopped");
    bus.emit("transport:tick", { seconds: 0, tick: 0 });
  }

  seek(seconds: number) {
    if (this.video) {
      if (this.videoMap) this.video.seek(this.videoMap.toVideo(seconds));
      this.jumpTo(seconds);
      this.emitState(this._state.status);
      return;
    }
    const wasPlaying = this._state.status === "playing" || this._state.status === "waiting";
    if (wasPlaying) this.clock.pause();

    // Tell the UI to release all visually-pressed keys before we cancel Tone events.
    // Without this, any note whose note:on fired but note:off was still scheduled
    // (and then cancelled below) leaves the key stuck in a pressed state.
    bus.emit("transport:seek", { seconds });

    // Cancel pending Tone events so notes don't fire from the old position
    Tone.getTransport().cancel();

    this.seekTo(seconds);
    this.audio.stopAll();
    bus.emit("transport:tick", { seconds, tick: 0 });

    if (wasPlaying) {
      // cancel() above killed the scheduleRepeat - rebuild it before resuming
      this.clock.reschedule(seconds);
      this.clock.resume();
      this.startAnimLoop(); // may be stopped if we were waiting
      this._state.status = "playing";
    }
    this.emitState(this._state.status);
  }

  skipBy(delta: number) {
    const total = this.doc?.totalDuration ?? 0;
    const next = Math.max(0, Math.min(total, this._state.currentSeconds + delta));
    this.seek(next);
  }

  setTempoMultiplier(v: number) {
    const clamped = Math.max(0.25, Math.min(2.0, v));
    this._state.tempoMultiplier = clamped;
    // Update clock rate - its setter recalculates _startOffset so currentSeconds
    // stays the same despite the new multiplier.
    this.clock.tempoMultiplier = clamped;
    this.video?.setRate(clamped);

    // If playing, all Tone.js note:on/note:off callbacks were scheduled at the
    // OLD tempo rate and will now fire at the wrong wall-clock time.
    this.rescheduleIfActive();
    this.emitState(this._state.status);
  }

  /**
   * Notes are scheduled into Tone.js up to LOOKAHEAD_DOC_SECONDS ahead with
   * values captured at schedule time (pitch, timing). After a setting that
   * changes those values, cancel the pending events and reschedule from the
   * current position - same as seek() - so the change applies immediately
   * instead of seconds later.
   */
  private rescheduleIfActive() {
    if (this.video) return; // nothing is scheduled ahead
    const isActive = this._state.status === "playing" || this._state.status === "waiting";
    if (!isActive) return;
    const currentSec = this._state.currentSeconds;
    this.clock.pause();
    bus.emit("transport:seek", { seconds: currentSec }); // release pressed keys
    Tone.getTransport().cancel();
    this.audio.stopAll();
    this.seekTo(currentSec); // resets noteIndex + activeNotes
    this.clock.reschedule(currentSec);
    this.clock.resume();
    this.startAnimLoop(); // may be stopped if we were waiting
    this._state.status = "playing";
  }

  setLoopPoints(start: number | null, end: number | null) {
    this._state.loopStart = start;
    this._state.loopEnd = end;
    this.emitState(this._state.status);
  }

  setWaitMode(on: boolean) {
    this._state.waitMode = on;
    // Turning wait mode off while paused on a target must resume playback,
    // otherwise the transport would stay paused with nothing left to wait for.
    if (!on && this._state.status === "waiting") {
      this.waitingMidis.clear();
      this.clock.resume();
      this.startAnimLoop();
      this._state.status = "playing";
    }
    this.emitState(this._state.status);
  }

  /** A microphone listens for the player's keys in Wait mode, or doesn't any more */
  setMicrophone(microphone: { sound: boolean } | null) {
    this.microphone = microphone;
    this.updateQuiet();
  }

  /** What's played comes from the microphone now: not in tests, as it can't tell wrong keys */
  private get listening() {
    const { status, waitMode } = this._state;
    const running = status === "playing" || status === "waiting";
    return !!this.microphone && waitMode && running && !this.testHands && !this.video;
  }

  /** The app would hear itself */
  private updateQuiet() {
    this.audio.setQuiet(this.listening && !this.microphone!.sound);
  }

  /** (Wait may have been off for a while: not what went by meanwhile) */
  private get nextAfter() {
    if (this._state.status === "waiting") return this.waitedAt;
    return Math.max(this.waitedAt, this._state.currentSeconds - WAIT_EARLY_HIT_MS / 1000);
  }

  /** What the microphone is to listen for now, or next after a place */
  waitTarget(after = this.nextAfter): WaitTarget | null {
    if (!this.listening || this.countInTimeouts.length) return null;
    const { currentSeconds, tempoMultiplier, status } = this._state;
    const waiting = status === "waiting" && after === this.waitedAt;
    const { notes } = this;
    let i = 0;
    for (let end = notes.length; i < end;) {
      const middle = (i + end) >> 1;
      const { startSeconds } = notes[middle]!;
      if (waiting ? startSeconds < after : startSeconds <= after) i = middle + 1;
      else end = middle;
    }
    while (i < notes.length && !this.isWaitTarget(notes[i]!)) i++;
    const at = notes[i]?.startSeconds;
    if (at === undefined) return null;
    const midis = new Set<number>();
    for (; notes[i]?.startSeconds === at; i++)
      if (this.isWaitTarget(notes[i]!)) midis.add(this.transposeNote(notes[i]!).midi);
    const due = waiting ? 0 : Math.max(0, (at - currentSeconds) / tempoMultiplier);
    const left = waiting ? [...midis].filter((m) => this.waitingMidis.has(m)) : [...midis];
    return { at, due, waiting, round: this.round, midis: [...midis], left };
  }

  /** The microphone heard a key it was listening for */
  heardKey({ at, round }: WaitTarget, midi: number) {
    if (round !== this.round) return;
    bus.emit("input:heard", { midi });
    if (this._state.status === "waiting" && at === this.waitedAt) return this.reached(midi);
    if (this.heardEarly.at !== at) this.heardEarly = { at, midis: new Set() };
    this.heardEarly.midis.add(midi);
  }

  setMetronome(on: boolean) {
    this._state.metronomeEnabled = on;
    if (on && !this.metronome) {
      // Lazy-create the synth so AudioContext is already started
      this.metronome = createClick();
    }
    this.emitState(this._state.status);
  }

  setActiveHands(hands: Set<"left" | "right">) {
    this._state.activeHands = hands;
    this.emitState(this._state.status);
  }

  setHandVolume(vol: { left: number; right: number }) {
    this._state.handVolume = {
      left: Math.max(0, Math.min(1, vol.left)),
      right: Math.max(0, Math.min(1, vol.right)),
    };
  }

  /** Let the file's sustain pedal hold notes in playback, as a piano would */
  setPlayFilePedal(on: boolean) {
    this.playFilePedal = on;
  }

  /** How trills are played from now on */
  setTrillFromAbove(on: boolean) {
    if (on === this.trillFromAbove) return;
    this.trillFromAbove = on;
    if (this.doc) this.findOrnaments();
  }

  setRequireHeldNotes(on: boolean) {
    this._state.requireHeldNotes = on;
    if (!on) this.pendingHolds.clear();
    this.emitState(this._state.status);
  }

  /**
   * Start scoring a run: the app won't play these hands; ends at `endSeconds`,
   * stopping, or paused at `backTo` for another pass.
   */
  beginTest(hands: Set<"left" | "right">, endSeconds: number, backTo: number | null = null) {
    this.testHands = new Set(hands);
    this.testEndSeconds = endSeconds;
    this.testBackTo = backTo;
  }

  endTest() {
    this.testHands = null;
    this.testEndSeconds = null;
    this.testBackTo = null;
  }

  setWaitForHand(hand: "left" | "right" | "both") {
    this._state.waitForHand = hand;
  }

  async setInstrument(id: InstrumentId): Promise<void> {
    await this.audio.setInstrument(id);
  }

  // ── Video ───────────────────────────────────────────────────────────────────

  /** Play along with a video from here on; null: by itself again, from where it is */
  followVideo(video: VideoPlayer | null) {
    if (this._state.status !== "stopped") this.pause();
    this.video = video;
    this.videoMap = null;
    video?.setRate(this._state.tempoMultiplier);
  }

  /** Where the video is in the piece; null: not known yet, so the sheet stays put */
  setVideoMap(map: VideoMap | null) {
    const matched = !this.videoMap && !!map;
    this.videoMap = map;
    if (!this.video) return;
    if (matched && this._state.status !== "playing") {
      if (this._state.currentSeconds > 0) this.video.seek(map.toVideo(this._state.currentSeconds));
      else this.videoToStart();
    }
    if (this._state.status !== "playing") return;
    if (map) this.startVideoLoop();
    else this.stopAnimLoop();
  }

  /** The app's piano plays along with the video */
  setVideoPiano(on: boolean) {
    this.videoPiano = on;
    if (on) void this.audio.load();
    else this.audio.stopAll();
  }

  /** The video started, from the app's Play or its own */
  onVideoPlaying() {
    if (!this.video || this._state.status === "playing") return;
    if (this.videoMap) this.startVideoLoop();
    this.emitState("playing");
  }

  onVideoPaused() {
    if (!this.video || this._state.status !== "playing") return;
    this.releaseVideoNotes();
    this.stopAnimLoop();
    this.emitState("paused");
  }

  private videoToStart() {
    if (this.videoMap) this.video?.seek(Math.max(0, this.videoMap.toVideo(0) - VIDEO_LEAD_SECONDS));
  }

  /** Be somewhere else in the piece, without playing what's in between */
  private jumpTo(seconds: number) {
    bus.emit("transport:seek", { seconds }); // releases the keys shown as pressed
    this.audio.stopAll();
    this.videoNotes = [];
    this.seekTo(seconds);
    bus.emit("transport:tick", { seconds, tick: 0 });
  }

  private releaseVideoNotes() {
    for (const { note, down } of this.videoNotes) {
      if (down) bus.emit("note:off", note);
      this.audio.stopScheduledNote(note);
    }
    this.videoNotes = [];
  }

  private startVideoLoop() {
    if (this.animFrameId !== null) return;
    let lastStateMs = 0;
    const loop = () => {
      this.animFrameId = requestAnimationFrame(loop);
      this.onVideoFrame();
      const now = performance.now();
      if (this.animFrameId === null || now - lastStateMs < 100) return;
      lastStateMs = now;
      for (const cb of this.stateListeners) cb({ ...this._state });
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  /** Bring the piece to where the video is */
  private onVideoFrame() {
    if (!this.doc || !this.video || !this.videoMap) return;
    const total = this.doc.totalDuration;
    const at = Math.min(total, this.videoMap.toPiece(this.video.time));
    const before = this._state.currentSeconds;
    if (at < 0) {
      if (before > 0) this.jumpTo(0);
      return; // before the first bar
    }
    // The time is estimated between the video's reports: a hair back is no jump
    const step = at - before;
    if (step < -VIDEO_JUMP_SECONDS || step > VIDEO_JUMP_SECONDS) this.jumpTo(at);
    const seconds = Math.max(at, this._state.currentSeconds);
    this._state.currentSeconds = seconds;

    const { loopStart, loopEnd } = this._state;
    const looping = loopStart !== null && loopEnd !== null;
    if (looping && seconds >= loopEnd) {
      this.stepSpeedTrainer();
      this.seek(loopStart);
      return;
    }
    if (!looping && seconds >= total - 0.05) {
      this.stop();
      return;
    }

    for (const v of this.videoNotes) {
      const { ornament, startSeconds } = v.note;
      while (v.down && ornament && startSeconds + (ornament[v.step + 1]?.at ?? Infinity) <= seconds)
        this.playOrnamentStep(v.note, ++v.step, this.videoPiano);
    }
    this.videoNotes = this.videoNotes.filter((v) => {
      if (v.down && v.note.endSeconds <= seconds) {
        bus.emit("note:off", v.note);
        v.down = false;
      }
      if (v.soundEnd > seconds) return true;
      this.audio.stopScheduledNote(v.note);
      return false;
    });
    const { notes } = this.doc;
    for (; (notes[this.noteIndex]?.startSeconds ?? Infinity) <= seconds; this.noteIndex++) {
      const note = notes[this.noteIndex]!;
      if (note.hand !== "unknown" && !this._state.activeHands.has(note.hand)) continue;
      const played = this.transposeNote(note);
      const pedalEnd = this.pedalEnd(note);
      this.videoNotes.push({
        note: played,
        step: 0,
        soundEnd: Math.max(note.endSeconds, pedalEnd ?? 0),
        down: true,
      });
      bus.emit("note:on", played);
      if (played.ornament) {
        this.playOrnamentStep(played, 0, this.videoPiano);
        continue;
      }
      const sounding = this.withHandVolume(played);
      if (this.videoPiano && sounding) this.audio.playNote(sounding);
    }
    bus.emit("transport:tick", { seconds, tick: 0 });
  }

  // ── Practice feature setters ────────────────────────────────────────────────

  setTranspose(semitones: number) {
    const next = Math.round(Math.max(-12, Math.min(12, semitones)));
    if (next === this.transposeSemitones) return;
    this.transposeSemitones = next;
    // Pending notes captured the old pitch (and wait mode's targets with them)
    this.rescheduleIfActive();
    this.emitState(this._state.status);
  }

  setCountInBars(n: 0 | 1 | 2) {
    this.countInBars = n;
  }

  setSpeedTrainer(opts: SpeedTrainerOpts) {
    this.speedTrainer = { ...opts };
  }

  setRenderOffset(ms: number) {
    this.renderOffsetMs = Math.max(-200, Math.min(200, ms));
  }

  // ── MIDI input ──────────────────────────────────────────────────────────────

  /** Called by WebMidi.js, virtual keyboard click, etc. */
  onMidiInput(midi: number, velocity: number, audition = false) {
    bus.emit("input:note:on", { midi, velocity, audition });
    if (audition) return; // only heard: not a key the player played
    this.recentInputs.set(midi, performance.now());
    this.heldKeys.add(midi);

    if (this._state.status === "waiting") this.reached(midi);
  }

  /** Waiting, and this key came: resume only once every pitch of the chord has */
  private reached(midi: number) {
    if (!this.waitingMidis.delete(midi) || this.waitingMidis.size > 0) return;
    this.clock.resume();
    this.startAnimLoop();
    this.emitState("playing");
  }

  /**
   * Play a note through the audio engine immediately: on-screen keys, or
   * (with audition) a note clicked on the sheet just to hear it.
   */
  async playMidi(midi: number, velocity = 90, { audition = false } = {}) {
    // Resume audio synchronously, inside the key press (iOS needs a gesture)
    void this.audio.wake();
    if (this._state.status === "paused" || this._state.status === "stopped") {
      this.scheduleAudioSleep(); // keep it awake a while after on-screen playing
    }
    // Emit input:note:on synchronously so the key lights up with no delay.
    this.onMidiInput(midi, velocity, audition);
    // Register this MIDI as pending. If stopMidi() fires before audio loads
    // (user tapped quickly), the entry is removed and we skip the play call -
    // preventing the "echo" where a note sustains after the key was released.
    this.pendingMidiPlays.add(midi);
    await this.audio.load();
    if (this.pendingMidiPlays.has(midi)) {
      this.pendingMidiPlays.delete(midi);
      this.audio.playMidi(midi, velocity);
    }
  }

  private phrase = 0;

  /**
   * Play notes to be heard and answered (ear training), after clicks at
   * `clicks` (seconds, like the notes). Resolves when they start, once the
   * instrument is ready; false if stopPhrase() or another phrase came first.
   */
  async playPhrase(notes: PhraseNote[], clicks: number[] = []): Promise<boolean> {
    this.stopPhrase();
    const id = ++this.phrase;
    this.cancelAudioSleep();
    // Not awaited: without a press on the screen first, the browser never answers
    void this.wakeAudio();
    await this.audio.load();
    if (id !== this.phrase) return false;
    this.audio.playPhrase(notes);
    if (clicks.length) {
      this.phraseClick = createClick();
      const now = Tone.immediate();
      for (const at of clicks) this.phraseClick.triggerAttackRelease("G5", "32n", now + at);
    }
    // Longer than the usual wait: the phrase itself must not be cut
    const seconds = Math.max(0, ...notes.map((n) => n.at + n.duration), ...clicks);
    this.phraseTimer = setTimeout(() => {
      const { status } = this._state;
      if (status === "paused" || status === "stopped") this.scheduleAudioSleep();
    }, seconds * 1000);
    return true;
  }

  private phraseTimer: ReturnType<typeof setTimeout> | undefined;
  private phraseClick: Tone.Synth | null = null;

  stopPhrase() {
    this.phrase++;
    clearTimeout(this.phraseTimer);
    this.audio.stopPhrase();
    this.phraseClick?.dispose(); // with the clicks still to come
    this.phraseClick = null;
    const { status } = this._state;
    if (status === "paused" || status === "stopped") this.scheduleAudioSleep();
  }

  stopMidi(midi: number) {
    this.pendingMidiPlays.delete(midi); // cancel play if still loading
    this.audio.stopNote(midi);
    this.onMidiInputOff(midi);
  }

  onMidiInputOff(midi: number) {
    this.heldKeys.delete(midi);
    bus.emit("input:note:off", { midi });
  }

  /** A MIDI control change from the player's keyboard (pedals, knobs). */
  onControlChange(controller: number, value: number) {
    // Sustain (damper) pedal is CC64; per the MIDI spec >= 64 means down
    if (controller === 64) this.onSustainInput(value >= 64);
    // Left (soft) pedal: only turns the pages of the sheet
    if (controller === 67 && value >= 64 !== this.softDown) {
      this.softDown = value >= 64;
      bus.emit("input:soft", { down: this.softDown });
    }
  }

  /** Player's sustain pedal (MIDI CC64). A sustained note counts as held. */
  onSustainInput(down: boolean) {
    if (down === this.sustainDown) return;
    this.sustainDown = down;
    bus.emit("input:sustain", { down });
  }

  /** Forget live key/pedal state (device switched or unplugged mid-note). */
  resetLiveInput() {
    this.softDown = false;
    this.heldKeys.clear();
    this.onSustainInput(false);
  }

  onStateChange(cb: (s: SyncEngineState) => void) {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  get state(): Readonly<SyncEngineState> {
    return this._state;
  }

  // ── Private ─────────────────────────────────────────────────────────────────

  /**
   * seekTo positions the note-cursor for doc-time `seconds`.
   * All note.startSeconds are in doc-time (same unit as currentSeconds).
   */
  private seekTo(seconds: number) {
    if (!this.doc) return;
    this._state.currentSeconds = seconds;
    // Pending wait targets and early hits belong to the old position.
    this.waitingMidis.clear();
    this.recentInputs.clear();
    this.pendingHolds.clear();
    this.waitedAt = seconds - 1e-6;
    this.heardEarly = { at: -1, midis: new Set() };
    this.round++;
    this.noteIndex = this.notes.findIndex((n) => n.startSeconds >= seconds);
    if (this.noteIndex === -1) this.noteIndex = this.notes.length;
    this.activeNotes.clear();
    this.clickIndex = this.clicks.findIndex((c) => c.at >= seconds - 0.01);
    if (this.clickIndex === -1) this.clickIndex = this.clicks.length;
  }

  /** In a test, is this note the player's (so the app shows it but doesn't play it)? */
  private isTestNote(note: NoteEvent): boolean {
    if (!this.testHands) return false;
    return note.hand === "unknown" || this.testHands.has(note.hand);
  }

  /** Is this note one the player must play themselves in wait mode? (Read at fire time.) */
  private isWaitTarget(note: NoteEvent): boolean {
    if (!this._state.waitMode) return false;
    const { activeHands, waitForHand } = this._state;
    if (note.hand !== "unknown" && !activeHands.has(note.hand)) return false;
    // When waitForHand restricts to one hand, ignore notes from the other hand
    if (waitForHand !== "both" && note.hand !== "unknown" && note.hand !== waitForHand)
      return false;
    return true;
  }

  /**
   * Fires at a note group's real onset (all notes sharing one startSeconds).
   * Pauses until the player has hit every target pitch, minus any they hit
   * within WAIT_EARLY_HIT_MS just before this moment. With "Require held
   * notes", earlier target notes that should still be sounding must also be
   * held (or sustained by the pedal); any that were let go are re-requested.
   */
  private onWaitCheck(group: { note: NoteEvent; tNote: NoteEvent }[]) {
    if (!this._state.waitMode || this._state.status !== "playing") return;
    const now = performance.now();
    const targets = new Set<number>();
    // (the microphone hears keys go down, not how long they're held)
    const held = this._state.requireHeldNotes && !this.listening;
    if (held && group.length > 0) {
      const at = group[0]!.note.startSeconds;
      for (const [id, h] of this.pendingHolds) {
        const { startSeconds: start, endSeconds: end } = h.note;
        const tolerance = Math.max(HOLD_TOLERANCE_SECONDS, (end - start) * HOLD_TOLERANCE_FRACTION);
        // Drop notes that are (nearly) over, or no longer the player's part
        // (hand or wait-hand setting changed since they started).
        if (end - at <= tolerance || !this.isWaitTarget(h.note)) {
          this.pendingHolds.delete(id);
          continue;
        }
        if (!this.heldKeys.has(h.midi) && !this.sustainDown) targets.add(h.midi);
      }
    }
    for (const { note, tNote } of group) {
      if (!this.isWaitTarget(note)) continue;
      this.waitedAt = note.startSeconds;
      if (this.heardEarly.at === this.waitedAt && this.heardEarly.midis.has(tNote.midi)) continue;
      // (No key of a trill is held: the finger keeps leaving it)
      if (held && !this.ornaments.has(note.id))
        this.pendingHolds.set(note.id, { note, midi: tNote.midi });
      const hitAt = this.recentInputs.get(tNote.midi);
      if (hitAt !== undefined && now - hitAt <= WAIT_EARLY_HIT_MS) {
        this.recentInputs.delete(tNote.midi); // consume the early hit once
        continue;
      }
      targets.add(tNote.midi);
    }
    if (targets.size === 0) return;
    this.waitingMidis = targets;
    this.clock.pause();
    this.emitState("waiting");
  }

  /**
   * Applies transposition to a note, clamping to the 88-key range (A0-C8).
   * Its ornament, if it has one, comes with it. Returns the original note
   * object unchanged if there's neither.
   */
  private transposeNote(note: NoteEvent): PlayedNote {
    const written = this.ornaments.get(note.id);
    if (this.transposeSemitones === 0) return written ? { ...note, ornament: written } : note;
    const move = (midi: number) => Math.max(21, Math.min(108, midi + this.transposeSemitones));
    const ornament = written?.map((o) => ({ ...o, midi: move(o.midi) }));
    return { ...note, midi: move(note.midi), ...(ornament && { ornament }) };
  }

  /** One note of an ornament, in place of the one before it */
  private playOrnamentStep(note: PlayedNote, step: number, heard: boolean) {
    const { midi } = note.ornament![step]!;
    const before = note.ornament![step - 1]?.midi;
    // Its own key stays down in the picture; the others light up in turn
    if (before !== undefined && before !== note.midi)
      bus.emit("ornament:off", { ...note, midi: before });
    if (midi !== note.midi) bus.emit("ornament:on", { ...note, midi, finger: null });
    if (!heard) return;
    if (step > 0) this.audio.stopScheduledNote(note);
    const sounding = this.withHandVolume(note);
    if (sounding) this.audio.playNote({ ...sounding, midi });
  }

  /** The note at its hand's volume; null: that hand is silent */
  private withHandVolume(note: NoteEvent): NoteEvent | null {
    const volume = note.hand === "unknown" ? 1 : this._state.handVolume[note.hand];
    if (volume === 0) return null; // (the velocity would otherwise clamp to 1)
    if (volume === 1) return note;
    return { ...note, velocity: Math.max(1, Math.round(note.velocity * volume)) };
  }

  /** (Read at fire time, so turning the metronome on or off works at once) */
  private click({ at, accent }: Click, time?: number) {
    const { metronomeEnabled, loopEnd } = this._state;
    if (!metronomeEnabled || !this.metronome) return;
    if (this.listening && !this.microphone!.sound) return;
    // The end of a loop is its start again, which has its own click
    if (loopEnd !== null && at >= loopEnd - 0.01) return;
    try {
      this.metronome.triggerAttackRelease(accent ? "C6" : "G5", "32n", time);
    } catch {
      /* AudioContext not ready */
    }
  }

  /** Speed trainer: a step faster on each time round the loop, up to the target */
  private stepSpeedTrainer() {
    const st = this.speedTrainer;
    if (!st.enabled || st.currentPct >= st.endPct) return;
    st.currentPct = Math.min(st.endPct, st.currentPct + st.stepPct);
    // setTempoMultiplier calls emitState internally
    this.setTempoMultiplier(st.currentPct / 100);
    bus.emit("speedTrainer:stepped", { currentPct: st.currentPct });
  }

  /**
   * Called by MidiClock every ~125ms.
   * `docSeconds` is in doc-time (same unit as note.startSeconds).
   *
   * To schedule Tone.js events in real-time:
   *   realDelay = docTimeDiff / tempoMultiplier
   */
  private onTick(docSeconds: number) {
    if (!this.doc) return;
    this._state.currentSeconds = docSeconds;

    // ── Test Mode: end of the tested section (before the loop would wrap) ─────
    if (
      this.testHands &&
      this.testEndSeconds !== null &&
      docSeconds >= this.testEndSeconds - 0.05
    ) {
      const backTo = this.testBackTo;
      this.endTest();
      bus.emit("test:finished", {});
      if (backTo === null) this.stop();
      else {
        this.pause();
        this.seek(backTo);
      }
      return;
    }

    // ── Loop ──────────────────────────────────────────────────────────────────
    const { loopStart, loopEnd, tempoMultiplier } = this._state;
    if (loopStart !== null && loopEnd !== null && docSeconds >= loopEnd) {
      this.stepSpeedTrainer();
      this.seek(loopStart);
      return;
    }

    // ── End of song auto-stop ─────────────────────────────────────────────────
    // When no loop is active and playback reaches the end, stop and reset to 0.
    if ((loopStart === null || loopEnd === null) && docSeconds >= this.doc.totalDuration - 0.05) {
      this.stop();
      return;
    }

    // ── Metronome: scheduled ahead, like the notes, to land with them ─────────
    for (
      ;
      (this.clicks[this.clickIndex]?.at ?? Infinity) <= docSeconds + LOOKAHEAD_DOC_SECONDS;
      this.clickIndex++
    ) {
      const click = this.clicks[this.clickIndex]!;
      const delay = (click.at - docSeconds) / tempoMultiplier - this.renderOffsetMs / 1000;
      Tone.getTransport().scheduleOnce((time) => this.click(click, time), `+${Math.max(0, delay)}`);
    }

    // ── Schedule upcoming notes ───────────────────────────────────────────────
    // Notes sharing an onset form one wait group (a chord = one wait target).
    // Notes with equal startSeconds are always scheduled in the same tick.
    const waitGroups = new Map<number, { note: NoteEvent; tNote: NoteEvent }[]>();
    const { notes } = this;
    while (this.noteIndex < notes.length) {
      const note = notes[this.noteIndex]!;

      // note.startSeconds is in doc-time; compare directly to docSeconds
      if (note.startSeconds > docSeconds + LOOKAHEAD_DOC_SECONDS) break;
      if (this.activeNotes.has(note.id)) {
        this.noteIndex++;
        continue;
      }

      // Apply transposition (creates a new NoteEvent if needed, preserves original id)
      const tNote = this.transposeNote(note);

      bus.emit("note:upcoming", tNote);
      this.activeNotes.add(note.id);

      // Convert doc-time offset to real-time for Tone.js scheduling.
      // renderOffsetMs > 0 means audio plays earlier (compensates for delayed output).
      const offsetSec = this.renderOffsetMs / 1000;
      const onDelay = Math.max(0, (note.startSeconds - docSeconds) / tempoMultiplier - offsetSec);
      const offDelay = Math.max(0, (note.endSeconds - docSeconds) / tempoMultiplier - offsetSec);
      // The file's pedal keeps the sound going after the key is let go
      const pedalEnd = this.pedalEnd(note);
      const soundOffDelay =
        pedalEnd === undefined
          ? offDelay
          : Math.max(0, (pedalEnd - docSeconds) / tempoMultiplier - offsetSec);

      // Wait check for this onset, scheduled BEFORE the group's note-on events
      // so (Tone fires same-time events in insertion order) it runs first.
      let group = waitGroups.get(note.startSeconds);
      if (!group) {
        const newGroup: { note: NoteEvent; tNote: NoteEvent }[] = [];
        group = newGroup;
        waitGroups.set(note.startSeconds, newGroup);
        Tone.getTransport().scheduleOnce(() => this.onWaitCheck(newGroup), `+${onDelay}`);
      }
      group.push({ note, tNote });

      // Read activeHands at fire-time so hand toggles take effect immediately
      // (not at schedule-time, which would lag up to LOOKAHEAD_DOC_SECONDS).
      const isActive = () => note.hand === "unknown" || this._state.activeHands.has(note.hand);
      // In wait mode the player performs target notes themselves - show them,
      // but don't play them (avoids doubling a piano that has its own sound).
      const isHeard = () => !this.isWaitTarget(note) && !this.isTestNote(note);

      Tone.getTransport().scheduleOnce(() => {
        if (!isActive()) return;
        bus.emit("note:on", tNote);
        if (tNote.ornament) return this.playOrnamentStep(tNote, 0, isHeard());
        if (!isHeard()) return;
        // (The volume is also read at fire-time, for instant effect)
        const sounding = this.withHandVolume(tNote);
        if (sounding) this.audio.playNote(sounding);
      }, `+${onDelay}`);

      tNote.ornament?.slice(1).forEach(({ at }, i) => {
        const delay = (note.startSeconds + at - docSeconds) / tempoMultiplier - offsetSec;
        Tone.getTransport().scheduleOnce(
          () => {
            if (isActive()) this.playOrnamentStep(tNote, i + 1, isHeard());
          },
          `+${Math.max(0, delay)}`
        );
      });

      if (soundOffDelay === offDelay) {
        Tone.getTransport().scheduleOnce(() => {
          bus.emit("note:off", tNote);
          this.audio.stopScheduledNote(tNote);
        }, `+${offDelay}`);
      } else {
        Tone.getTransport().scheduleOnce(() => bus.emit("note:off", tNote), `+${offDelay}`);
        Tone.getTransport().scheduleOnce(
          () => this.audio.stopScheduledNote(tNote),
          `+${soundOffDelay}`
        );
      }

      this.noteIndex++;
    }
  }

  // rAF loop: emits transport:tick at 60fps for smooth visuals.
  // State listeners throttled to ~10fps to avoid React re-renders.
  private startAnimLoop() {
    if (this.animFrameId !== null) return; // already running
    let lastStateMs = 0;
    const loop = () => {
      const seconds = this.clock.currentSeconds;
      this._state.currentSeconds = seconds;
      bus.emit("transport:tick", { seconds, tick: 0 });

      const now = performance.now();
      if (now - lastStateMs >= 100) {
        lastStateMs = now;
        for (const cb of this.stateListeners) cb({ ...this._state });
      }

      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  /** Frame loop for playback visuals. Idempotent; stopped while waiting/paused. */
  private stopAnimLoop() {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  private emitState(status: PlaybackStatus) {
    this._state.status = status;
    this.updateQuiet();
    // Waiting in wait mode: time doesn't move, so no frame loop is needed
    // (each way out of waiting restarts it).
    if (status === "waiting") this.stopAnimLoop();
    if (status === "paused" || status === "stopped") this.scheduleAudioSleep();
    else this.cancelAudioSleep();
    bus.emit("transport:stateChange", { status, seconds: this._state.currentSeconds });
    for (const cb of this.stateListeners) cb({ ...this._state });
  }
}

export const syncEngine = new SyncEngine();
export default syncEngine;
