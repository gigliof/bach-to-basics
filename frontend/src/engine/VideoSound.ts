/**
 * The sound of a YouTube video next to the sheet. A page can't read it, but it
 * can hear it: Chrome, Edge and the like share the sound of the app's own tab,
 * once the browser has asked. In other browsers (Safari, Firefox) it's what the
 * microphone picks up from the speakers. Both only on a computer and at
 * https:// or localhost. The sound stays in memory until it has been compared
 * with the score.
 */
import { soundIsFor } from "../utils/soundSession";
import { appFile } from "../utils/site";

/** Enough for the pitches of a piano, at half the size */
export const SOUND_RATE = 22050;
/** Samples handed over at once (public/video-sound.js) */
const BLOCK = 2048;
/** Quieter than this is no sound at all, not even a room's */
const SILENCE = 1e-4;

export type Source = "tab" | "microphone";
/** "address": it could at a secure one; "device": it couldn't */
export type Listening = Source | "address" | "device";

/** How the app can hear a video here */
export function canListen(): Listening {
  // (an iPad says it's a Mac, but one with a touch screen)
  const touch = /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  if (touch || /Android|Mobile|iPad|iPhone/.test(navigator.userAgent)) return "device";
  if (!window.isSecureContext) return "address";
  const { mediaDevices } = navigator;
  const chromium = "chrome" in window || "userAgentData" in navigator;
  if (chromium && mediaDevices && "getDisplayMedia" in mediaDevices) return "tab";
  return mediaDevices && "getUserMedia" in mediaDevices ? "microphone" : "device";
}

/** Turned down, or nothing to hear with; says which */
export class CantHear extends Error {}

/** Not in TypeScript's own list yet */
interface TabOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: "include";
}

/** As it is: cleaning it up for a call would take the music out */
const AS_IT_IS = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

async function tabStream(): Promise<MediaStream> {
  const options: TabOptions = {
    preferCurrentTab: true,
    selfBrowserSurface: "include",
    // The picture has to come along; it isn't used
    video: { frameRate: 1 },
    audio: AS_IT_IS,
  };
  try {
    return await navigator.mediaDevices.getDisplayMedia(options);
  } catch {
    throw new CantHear("The tab wasn't shared. Try again and allow it, or tap the bars.");
  }
}

async function microphoneStream(): Promise<MediaStream> {
  soundIsFor("auto");
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: AS_IT_IS });
  } catch (e) {
    soundIsFor("playback");
    const none = e instanceof DOMException && e.name === "NotFoundError";
    throw new CantHear(
      none
        ? "There's no microphone to listen with. Connect one, or tap the bars."
        : "The microphone wasn't allowed. Try again and allow it, or tap the bars."
    );
  }
}

export class VideoSound {
  private blocks: Float32Array[] = [];
  private length = 0;
  /** When, in the video, each part of the sound was heard */
  private marks: { sound: number; video: number }[] = [];
  /** Kept, or the browser may clear it away while it's heard */
  private source: AudioNode | null = null;
  private stream: MediaStream;
  private context: AudioContext;
  private video: { time: number; playing: boolean };

  private constructor(
    stream: MediaStream,
    context: AudioContext,
    video: { time: number; playing: boolean }
  ) {
    this.stream = stream;
    this.context = context;
    this.video = video;
  }

  /** From a click: browsers only ask then. `onStopped`: it was ended in the browser */
  static async start(
    source: Source,
    video: { readonly time: number; readonly playing: boolean },
    onStopped: () => void
  ): Promise<VideoSound> {
    const stream = await (source === "tab" ? tabStream() : microphoneStream());
    // (at the microphone's own rate: not every browser converts it)
    const context = new AudioContext();
    const heard = new VideoSound(stream, context, video);
    const [track] = stream.getAudioTracks();
    if (!track) {
      heard.stop();
      throw new CantHear(
        "The tab was shared without its sound. Try again and allow it, or tap the bars."
      );
    }
    try {
      await context.audioWorklet.addModule(appFile("video-sound.js"));
      await context.resume();
    } catch (e) {
      heard.stop();
      throw e;
    }
    const node = new AudioWorkletNode(context, "video-sound", {
      processorOptions: { rate: SOUND_RATE },
    });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => heard.add(e.data);
    // It plays nothing, but a node that leads nowhere may not run
    heard.source = context.createMediaStreamSource(new MediaStream([track]));
    heard.source.connect(node).connect(context.destination);
    track.addEventListener("ended", onStopped);
    return heard;
  }

  private add(block: Float32Array) {
    if (!this.video.playing) return;
    this.marks.push({ sound: this.length / SOUND_RATE, video: this.video.time });
    this.blocks.push(block);
    this.length += block.length;
  }

  stop() {
    for (const track of this.stream.getTracks()) track.stop();
    void this.context.close().catch(() => {});
    soundIsFor("playback");
  }

  get seconds(): number {
    return this.length / SOUND_RATE;
  }

  get silent(): boolean {
    return this.blocks.every((block) => block.every((x) => Math.abs(x) < SILENCE));
  }

  get samples(): Float32Array<ArrayBuffer> {
    const all = new Float32Array(this.length);
    let at = 0;
    for (const block of this.blocks) {
      all.set(block, at);
      at += block.length;
    }
    return all;
  }

  /** From seconds of the sound to seconds of the video */
  toVideo = (sound: number) => videoTimeAt(this.marks, sound, BLOCK / SOUND_RATE);
}

/**
 * The video's time at a moment of the sound. `marks` say how far the video was
 * when each block of `block` seconds had been heard; each is a little off, so
 * the ones around are averaged, up to a jump (a pause, an advert).
 */
export function videoTimeAt(
  marks: { sound: number; video: number }[],
  sound: number,
  block: number
): number {
  if (!marks.length) return sound;
  const AROUND = 20;
  const JUMP = 0.5;
  const at = Math.max(0, Math.min(marks.length - 1, Math.floor(sound / block)));
  const ahead = (i: number) => marks[i]!.video - marks[i]!.sound;
  let sum = ahead(at);
  let count = 1;
  for (const step of [-1, 1])
    for (let i = at + step; i >= 0 && i < marks.length && Math.abs(i - at) <= AROUND; i += step) {
      if (Math.abs(ahead(i) - ahead(at)) > JUMP) break;
      sum += ahead(i);
      count++;
    }
  // (a mark is taken when its block ends)
  return sound - block + sum / count;
}
