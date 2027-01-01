/** The metronome's beats, following the piece's time signatures and tempo changes. */
import type { MusicDocument } from "@bach-to-basics/shared";
import { docTickToSeconds } from "./sheetEditing";

type Timing = Pick<MusicDocument, "timeSignatures" | "tempoMap" | "ppq" | "totalDuration">;
type Meter = { numerator: number; denominator: number };

export interface Click {
  /** Seconds in the piece, at normal speed */
  at: number;
  /** The first beat of a bar */
  accent: boolean;
}

/** 6/8, 9/8 and 12/8 are counted in groups of three */
function beatOf({ numerator, denominator }: Meter) {
  const compound = denominator >= 8 && numerator > 3 && numerator % 3 === 0;
  return compound
    ? { perBar: numerator / 3, quarters: 12 / denominator }
    : { perBar: numerator, quarters: 4 / denominator };
}

const COMMON: Meter = { numerator: 4, denominator: 4 };

export function metronomeClicks({ timeSignatures, tempoMap, ppq, totalDuration }: Timing): Click[] {
  const clicks: Click[] = [];
  const meters = timeSignatures.length ? timeSignatures : [{ tick: 0, ...COMMON }];
  for (let i = 0; i < meters.length; i++) {
    const { perBar, quarters } = beatOf(meters[i]!);
    const beat = quarters * ppq;
    if (!(beat > 0)) break; // no beats to count
    const from = i === 0 ? 0 : meters[i]!.tick;
    const to = meters[i + 1]?.tick ?? Infinity;
    // An upbeat, shorter than its bar, is counted back from the first full bar
    const upbeat = i === 0 && to < perBar * beat - 1;
    const skipped = upbeat ? perBar - Math.ceil(to / beat - 0.01) : 0;
    const first = upbeat ? to - (perBar - skipped) * beat : from;
    for (let n = 0; ; n++) {
      const tick = first + n * beat;
      const at = docTickToSeconds(tick, tempoMap, ppq);
      if (tick >= to - 1 || !(at <= totalDuration) || clicks.length >= 20000) break;
      if (tick >= 0) clicks.push({ at, accent: (n + skipped) % perBar === 0 });
    }
  }
  return clicks;
}

/** What to count in with before playing from here: beats in a bar, and seconds in each */
export function countInAt({ timeSignatures, tempoMap, ppq }: Timing, seconds: number) {
  const inForce = <T extends { tick: number }>(list: T[]) =>
    list
      .filter((e, i) => i === 0 || docTickToSeconds(e.tick, tempoMap, ppq) <= seconds + 0.01)
      .pop();
  const { perBar, quarters } = beatOf(inForce(timeSignatures) ?? COMMON);
  return { beats: perBar, seconds: (quarters * 60) / (inForce(tempoMap)?.bpm ?? 120) };
}
