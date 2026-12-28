/**
 * How a key moves and glows when it's played: down and up in a moment, a flash
 * when it's struck, and a light that fades once it's let go. In real time
 * (milliseconds), whatever the speed of the song.
 */
import { smooth } from "../../hands/geometry";
import type { KeyGlow } from "./keyboardMesh";

const DOWN = 60;
const UP = 100;
/** The light comes on in this time, and fades to a third in the next */
const LIGHT_UP = 40;
const FADE = 110;
const FLASH = 90;
/** How long the sparks around a struck key last */
export const SPARKS = 300;
/** Long enough after being let go that nothing moves any more */
const SETTLED = 600;

interface Played {
  glow: KeyGlow;
  /** When it was struck and let go */
  on: number;
  off: number | null;
  /** How lit and how far down it was at that moment */
  lit: number;
  travel: number;
}

export interface KeyLook {
  glow: KeyGlow;
  /** 0 to 1 */
  lit: number;
  travel: number;
  flash: number;
  /** Milliseconds since it was struck */
  age: number;
}

export class KeyLights {
  private readonly keys = new Map<number, Played>();
  /** Keys struck again since the last update, though they never went dark */
  private readonly struck = new Set<number>();

  /** A key was pressed: also when it's already lit */
  strike(midi: number) {
    this.struck.add(midi);
  }

  /** The keys lit now: the others start to fade */
  update(lights: ReadonlyMap<number, KeyGlow>, now: number) {
    for (const [midi, key] of this.keys) {
      if (lights.has(midi) || key.off !== null) continue;
      if (key.glow.kind === "hint") this.keys.delete(midi);
      else Object.assign(key, { ...levels(key, now), off: now });
    }
    for (const [midi, glow] of lights) {
      const key = this.keys.get(midi);
      const same = key && key.off === null && key.glow.kind === glow.kind;
      if (same && !this.struck.has(midi)) {
        key.glow = glow;
        continue;
      }
      const from = key?.glow.kind === "on" ? levels(key, now) : { lit: 0, travel: 0 };
      // Struck again before it came up: it shows by coming up a little
      const travel = same ? from.travel * 0.4 : from.travel;
      this.keys.set(midi, { glow, on: now, off: null, lit: from.lit, travel });
    }
    this.struck.clear();
  }

  /** What each key looks like now; those at rest again are left out */
  *looks(now: number): Generator<[number, KeyLook]> {
    for (const [midi, key] of this.keys) {
      if (key.off !== null && now - key.off > SETTLED) {
        this.keys.delete(midi);
        continue;
      }
      const age = now - key.on;
      if (key.glow.kind === "hint")
        yield [midi, { glow: key.glow, lit: 1, travel: 0, flash: 0, age }];
      else yield [midi, { glow: key.glow, ...levels(key, now), flash: flashAt(age), age }];
    }
  }

  /** Whether anything still changes by itself */
  moving(now: number): boolean {
    for (const key of this.keys.values())
      if (key.glow.kind === "on" && (key.off !== null || now - key.on < SETTLED)) return true;
    return false;
  }
}

const flashAt = (age: number) => 0.55 * Math.exp(-age / FLASH);

function levels({ on, off, lit, travel }: Played, now: number) {
  if (off === null) {
    const t = now - on;
    return {
      lit: lit + (1 - lit) * Math.min(1, t / LIGHT_UP),
      travel: travel + (1 - travel) * smooth(t / DOWN),
    };
  }
  const t = now - off;
  // Back up, with a slight bounce
  const bounce = t > UP ? 0.05 * Math.sin((t - UP) / 25) * Math.exp(-(t - UP) / 70) : 0;
  return {
    lit: lit * Math.exp(-t / FADE),
    travel: Math.max(0, travel * (1 - smooth(t / UP)) + bounce),
  };
}
