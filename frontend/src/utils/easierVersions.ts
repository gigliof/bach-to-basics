/** The Medium and Easy versions of a piece, made from its notes (utils/easier.ts) */
import {
  midiToPitch,
  type MusicDocument,
  type SongVersion,
  type VersionPart,
} from "@bach-to-basics/shared";
import { composerFromMusicXml, estimateLevel } from "../store/library";
import {
  DEFAULT_EASIER,
  buildEasierMidi,
  easierLevel,
  simplifyNotes,
  tickToSeconds,
  type EasierOptions,
  type SimpleNote,
} from "./easier";
import type { sheetOf } from "./midiScore";
import { SONG_VERSIONS, originalOf } from "./versions";

const RULES: Record<Exclude<SongVersion, "original">, EasierOptions> = {
  medium: { ...DEFAULT_EASIER, right: "asWritten", left: "bassBeat" },
  easy: { ...DEFAULT_EASIER, right: "melody", left: "bassBar", halfBeats: true },
};

export const VERSION_LABELS: Record<SongVersion, string> = {
  original: "Original",
  medium: "Medium",
  easy: "Easy",
};

export const VERSION_HINTS: Record<SongVersion, string> = {
  original: "The piece as written.",
  medium: "The left hand plays one note a beat.",
  easy: "A simpler tune, and one bass note a bar.",
};

export interface VersionFacts {
  level: number;
  notes: number;
  /** Nothing easier about it than the version before */
  same: boolean;
}

/** What each version would be like */
export function versionFacts(doc: MusicDocument): Record<SongVersion, VersionFacts> {
  const original = originalOf(doc);
  const facts = {} as Record<SongVersion, VersionFacts>;
  let before = Infinity;
  for (const version of SONG_VERSIONS) {
    const notes = version === "original" ? null : simplifyNotes(original, RULES[version]);
    const count = (notes ?? original.notes).length;
    facts[version] = {
      level: notes ? easierLevel(original, notes) : estimateLevel(original),
      notes: count,
      same: count === 0 || count >= before,
    };
    before = Math.min(before, count);
  }
  return facts;
}

/** Make an easier version. `write` writes its sheet music (its own chunk: midiScore.ts) */
export function makeVersion(
  doc: MusicDocument,
  version: Exclude<SongVersion, "original">,
  write: typeof sheetOf
): VersionPart {
  const original = originalOf(doc);
  const simple = simplifyNotes(original, RULES[version]);
  const seconds = secondsOf(original, simple);
  const notes = simple.map((n, i) => ({
    id: `${version}-${i}`,
    midi: n.midi,
    pitch: midiToPitch(n.midi),
    startTick: n.tick,
    durationTick: n.durationTick,
    startSeconds: seconds(n.tick),
    endSeconds: seconds(n.tick + n.durationTick),
    hand: n.hand,
    finger: null,
    velocity: n.velocity,
    channel: 0,
  }));
  let musicXml: string | null = null;
  try {
    musicXml = write({ ...original, notes }, composerFromMusicXml(original.musicXml));
  } catch (err) {
    console.warn(err);
  }
  return {
    musicXml,
    midiBuffer: buildEasierMidi(original, simple, original.title).slice().buffer as ArrayBuffer,
    notes,
    fingeringVersion: "none",
    // Drawings stay where they are when it's made again
    annotations: doc.versions?.[version]?.annotations,
  };
}

/** tickToSeconds, asked once for each moment (a recording can have hundreds of tempos) */
function secondsOf(doc: MusicDocument, notes: SimpleNote[]) {
  const known = new Map<number, number>();
  for (const n of notes)
    for (const tick of [n.tick, n.tick + n.durationTick])
      if (!known.has(tick)) known.set(tick, tickToSeconds(doc, tick));
  return (tick: number) => known.get(tick)!;
}
