/**
 * What the microphone (or a shared tab) hears, in blocks of samples. Browsers
 * only allow it at https:// or localhost, and ask first.
 */
import { soundIsFor } from "../utils/soundSession";
import { appFile } from "../utils/site";

/** Enough for the pitches of a piano, at half the size */
export const SOUND_RATE = 22050;

/** Turned down, or nothing to hear with; says which */
export class CantHear extends Error {}

/** As it is: cleaning it up for a call would take the music out */
export const AS_IT_IS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

/** From a click: browsers only ask then. `otherwise`: what else can be done without one */
export async function askMicrophone(otherwise: string): Promise<MediaStream> {
  soundIsFor("auto");
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: AS_IT_IS });
  } catch (e) {
    soundIsFor("playback");
    const none = e instanceof DOMException && e.name === "NotFoundError";
    throw new CantHear(
      none
        ? `There's no microphone to listen with. Connect one, or ${otherwise}.`
        : `The microphone wasn't allowed. Try again and allow it, or ${otherwise}.`
    );
  }
}

/** Hands over `size` samples at a time (at SOUND_RATE) until stopped */
export class SoundBlocks {
  /** (at the microphone's own rate: not every browser converts it) */
  private context = new AudioContext();
  /** Kept, or the browser may clear it away while it's heard */
  private source: AudioNode | null = null;
  private stream: MediaStream;

  constructor(stream: MediaStream) {
    this.stream = stream;
  }

  async start(size: number, onBlock: (block: Float32Array) => void) {
    await this.context.audioWorklet.addModule(appFile("video-sound.js"));
    await this.context.resume();
    const node = new AudioWorkletNode(this.context, "video-sound", {
      processorOptions: { rate: SOUND_RATE, size },
    });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => onBlock(e.data);
    // It plays nothing, but a node that leads nowhere may not run
    this.source = this.context.createMediaStreamSource(
      new MediaStream(this.stream.getAudioTracks().slice(0, 1))
    );
    this.source.connect(node).connect(this.context.destination);
  }

  stop() {
    for (const track of this.stream.getTracks()) track.stop();
    void this.context.close().catch(() => {});
    soundIsFor("playback");
  }

  /** Again after a call or the lock screen, which pause it */
  wake() {
    if (this.context.state !== "closed") void this.context.resume().catch(() => {});
  }
}
