/**
 * The sound of a YouTube video next to the sheet. A page can't read it, but it
 * can hear it: Chrome, Edge and the like share the sound of the app's own tab,
 * once the browser has asked. In other browsers (Safari, Firefox) it's what the
 * microphone picks up from the speakers. Both only on a computer and at
 * https:// or localhost. The sound stays in memory until it has been compared
 * with the score.
 */
import { AS_IT_IS, askMicrophone, CantHear, SoundBlocks, SOUND_RATE } from "./hearSound";

/** Samples handed over at once */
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

/** Not in TypeScript's own list yet */
interface TabOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: "include";
}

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

export class VideoSound {
  private blocks: Float32Array[] = [];
  private length = 0;
  /** When, in the video, each part of the sound was heard */
  private marks: { sound: number; video: number }[] = [];
  private sound: SoundBlocks;
  private video: { time: number; playing: boolean };

  private constructor(sound: SoundBlocks, video: { time: number; playing: boolean }) {
    this.sound = sound;
    this.video = video;
  }

  /** From a click: browsers only ask then. `onStopped`: it was ended in the browser */
  static async start(
    source: Source,
    video: { readonly time: number; readonly playing: boolean },
    onStopped: () => void
  ): Promise<VideoSound> {
    const stream = await (source === "tab" ? tabStream() : askMicrophone("tap the bars"));
    const heard = new VideoSound(new SoundBlocks(stream), video);
    const [track] = stream.getAudioTracks();
    if (!track) {
      heard.stop();
      throw new CantHear(
        "The tab was shared without its sound. Try again and allow it, or tap the bars."
      );
    }
    try {
      await heard.sound.start(BLOCK, (block) => heard.add(block));
    } catch (e) {
      heard.stop();
      throw e;
    }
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
    this.sound.stop();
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
