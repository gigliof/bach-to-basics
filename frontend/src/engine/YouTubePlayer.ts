/**
 * YouTube's player in a frame, told what to do by messages. That's what
 * YouTube's own script does; without it, nothing of theirs runs in the app.
 */

const ORIGIN = "https://www.youtube-nocookie.com";

/** Ask again until the player answers: it only listens once it has loaded */
const HELLO_MS = 250;
/** After a jump, the player may still tell the time from before it */
const JUMP_SETTLE_MS = 1200;
const JUMP_NEAR_SECONDS = 1;
/** A smaller error than this is eased out instead of jumped over */
const EASE_SECONDS = 0.25;
const EASE = 0.3;

export const embedUrl = (id: string) =>
  `${ORIGIN}/embed/${id}?${new URLSearchParams({
    enablejsapi: "1",
    playsinline: "1",
    rel: "0",
    origin: location.origin,
  })}`;

/**
 * The time in the video between the player's reports, which come about four
 * times a second. Times are in seconds, `now` in milliseconds.
 */
export class VideoTime {
  private at = 0;
  private since = 0;
  private running = false;
  private rate = 1;
  private jumpedAt = -Infinity;

  read(now: number): number {
    return this.at + (this.running ? ((now - this.since) / 1000) * this.rate : 0);
  }

  report(time: number, now: number) {
    const guess = this.read(now);
    const error = time - guess;
    if (now - this.jumpedAt < JUMP_SETTLE_MS && Math.abs(error) > JUMP_NEAR_SECONDS) return;
    this.set(this.running && Math.abs(error) < EASE_SECONDS ? guess + error * EASE : time, now);
  }

  jump(time: number, now: number) {
    this.jumpedAt = now;
    this.set(time, now);
  }

  run(on: boolean, now: number) {
    this.set(this.read(now), now);
    this.running = on;
  }

  setRate(rate: number, now: number) {
    this.set(this.read(now), now);
    this.rate = rate;
  }

  private set(time: number, now: number) {
    this.at = time;
    this.since = now;
  }
}

interface Handlers {
  onReady: () => void;
  onPlaying: () => void;
  /** Paused, or over */
  onPaused: () => void;
  /** YouTube's error code */
  onError: (code: number) => void;
}

interface Info {
  playerState?: number;
  currentTime?: number;
  playbackRate?: number;
  duration?: number;
}

const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;

export class YouTubePlayer {
  private clock = new VideoTime();
  private state = -1;
  /** Of the video, in seconds; 0 until it's known */
  duration = 0;
  /** Until it has played, a jump would start it: kept for then */
  private startAt: number | null = null;
  private hello: ReturnType<typeof setInterval>;

  constructor(
    private frame: HTMLIFrameElement,
    private handlers: Handlers
  ) {
    window.addEventListener("message", this.onMessage);
    this.hello = setInterval(() => this.send({ event: "listening" }), HELLO_MS);
  }

  destroy() {
    clearInterval(this.hello);
    window.removeEventListener("message", this.onMessage);
  }

  get time(): number {
    return this.clock.read(performance.now());
  }

  /** Not while it loads or shows an advert */
  get playing(): boolean {
    return this.state === PLAYING;
  }

  get ended(): boolean {
    return this.state === ENDED;
  }

  play() {
    if (this.startAt !== null) this.command("seekTo", this.startAt, true);
    this.startAt = null;
    this.command("playVideo");
  }

  pause() {
    this.command("pauseVideo");
  }

  seek(seconds: number) {
    this.clock.jump(seconds, performance.now());
    if (this.state === -1 || this.state === ENDED || this.state === 5) this.startAt = seconds;
    else this.command("seekTo", seconds, true);
  }

  setRate(rate: number) {
    this.command("setPlaybackRate", rate);
  }

  private command(func: string, ...args: unknown[]) {
    this.send({ event: "command", func, args });
  }

  private send(message: object) {
    this.frame.contentWindow?.postMessage(
      JSON.stringify({ ...message, id: 1, channel: "widget" }),
      ORIGIN
    );
  }

  private onMessage = (e: MessageEvent) => {
    if (e.origin !== ORIGIN || e.source !== this.frame.contentWindow) return;
    if (typeof e.data !== "string") return;
    let message: { event?: string; info?: unknown };
    try {
      message = JSON.parse(e.data);
    } catch {
      return;
    }
    clearInterval(this.hello);
    if (message.event === "onReady") this.handlers.onReady();
    else if (message.event === "onError") this.handlers.onError(Number(message.info));
    else if (message.event === "initialDelivery" || message.event === "infoDelivery")
      this.onInfo((message.info ?? {}) as Info);
  };

  private onInfo({ playerState, currentTime, playbackRate, duration }: Info) {
    const now = performance.now();
    if (duration) this.duration = duration;
    if (typeof playbackRate === "number") this.clock.setRate(playbackRate, now);
    if (typeof currentTime === "number" && this.startAt === null)
      this.clock.report(currentTime, now);
    if (typeof playerState !== "number" || playerState === this.state) return;
    this.state = playerState;
    // Anything else (buffering, an advert) holds the time still
    this.clock.run(playerState === PLAYING, now);
    if (playerState === PLAYING) this.handlers.onPlaying();
    else if (playerState === PAUSED || playerState === ENDED) this.handlers.onPaused();
  }
}
