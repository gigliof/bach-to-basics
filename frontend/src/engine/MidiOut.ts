/**
 * The app's notes played by a MIDI piano, with its own sound, in place of the
 * app's instrument (AudioEngine).
 */
import type { PhraseNote } from "./AudioEngine";

/** The part of a WebMidi.js output that's needed here */
export interface MidiPort {
  send(message: number[]): unknown;
}

const NOTE_ON = 0x90; // (plus the channel, from 0)
const NOTE_OFF = 0x80;
const PHRASE_VELOCITY = 85;

export class MidiOut {
  /** The key each sounding note holds down. Two notes may share one */
  private sounding = new Map<string, number>();
  private phrase: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private port: MidiPort,
    /** 1 to 16 */
    private channel = 1
  ) {}

  start(id: string, midi: number, velocity: number) {
    // A key that's down has to come up before it can be struck again
    if (this.isDown(midi)) this.send(NOTE_OFF, midi, 0);
    this.sounding.set(id, midi);
    // (A note on with no velocity means off)
    this.send(NOTE_ON, midi, Math.max(1, Math.min(127, Math.round(velocity))));
  }

  /** Lets its key go, unless another note is still holding it */
  stop(id: string) {
    const midi = this.sounding.get(id);
    if (midi === undefined) return;
    this.sounding.delete(id);
    if (!this.isDown(midi)) this.send(NOTE_OFF, midi, 0);
  }

  playPhrase(notes: PhraseNote[]) {
    this.phrase.push(
      ...notes.flatMap(({ midi, at, duration }, i) => [
        setTimeout(() => this.start(`phrase-${i}`, midi, PHRASE_VELOCITY), at * 1000),
        setTimeout(() => this.stop(`phrase-${i}`), (at + duration) * 1000),
      ])
    );
  }

  stopPhrase() {
    this.phrase.forEach(clearTimeout);
    this.phrase = [];
    for (const id of [...this.sounding.keys()]) if (id.startsWith("phrase-")) this.stop(id);
  }

  stopAll() {
    this.stopPhrase();
    for (const id of [...this.sounding.keys()]) this.stop(id);
  }

  private isDown(midi: number) {
    return [...this.sounding.values()].includes(midi);
  }

  private send(kind: number, midi: number, velocity: number) {
    try {
      this.port.send([kind + this.channel - 1, midi, velocity]);
    } catch {
      /* unplugged: the app's own sound takes over once the browser says so */
    }
  }
}

/**
 * The channel that plays the sound chosen on the piano. Roland's FP-30, FP-60
 * and FP-90 (and their X models) do it on channel 4 only: the others play
 * General MIDI sounds. Over USB they may call themselves "Roland Digital Piano".
 */
export const channelFor = ({ name, manufacturer = "" }: { name: string; manufacturer?: string }) =>
  /\bFP-?[369]0X?\b|\bRoland\b.*\bDigital Piano\b/i.test(`${manufacturer} ${name}`) ? 4 : 1;

/** "Piano MIDI IN" and "Piano MIDI OUT" are the two ends of one piano */
const withoutEnd = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(midi ?)?(in|out|input|output)(?=\d|\b)/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The output of the same piano as an input, if it has one */
export function outputFor<T extends { name: string }>(input: string, outputs: T[]): T | null {
  return (
    outputs.find((o) => o.name === input) ??
    outputs.find((o) => withoutEnd(o.name) === withoutEnd(input)) ??
    null
  );
}
