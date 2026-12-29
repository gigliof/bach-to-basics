/**
 * A piece's versions: as written, medium and easy. The document holds the one
 * that's open; the others wait in its `versions`, each with its own notes,
 * sheet music, fingers and drawings. Tempo, bars and length are shared, so a
 * moment of the piece is the same moment in all of them.
 */
import type { MusicDocument, SongVersion, VersionPart } from "@bach-to-basics/shared";
import { songFingerprint } from "./bestScores";

export const SONG_VERSIONS: SongVersion[] = ["original", "medium", "easy"];

export const versionOf = (doc: MusicDocument): SongVersion => doc.version ?? "original";

const partOf = (doc: MusicDocument): VersionPart => ({
  musicXml: doc.musicXml,
  mxlBuffer: doc.mxlBuffer,
  midiBuffer: doc.midiBuffer,
  notes: doc.notes,
  fingeringVersion: doc.fingeringVersion,
  fingerSnapshot: doc.fingerSnapshot,
  scoreSnapshot: doc.scoreSnapshot,
  annotations: doc.annotations,
});

/** The piece as written, whichever version is open */
export function originalOf(doc: MusicDocument): MusicDocument {
  const original = doc.versions?.original;
  if (!doc.version || !original) return doc;
  return { ...doc, ...original, version: undefined, versions: undefined };
}

/** Says when an easier version is out of date: the original's notes or bars were fixed */
export function originalKey(doc: MusicDocument): string {
  const { notes, timeSignatures } = originalOf(doc);
  return `${songFingerprint(notes)} ${JSON.stringify(timeSignatures)}`;
}

/** A version made before, if it's still good */
export function madeVersion(doc: MusicDocument, version: SongVersion): VersionPart | null {
  if (version === versionOf(doc)) return partOf(doc);
  const part = doc.versions?.[version];
  if (!part) return null;
  return version === "original" || part.madeFrom === originalKey(doc) ? part : null;
}

/** The document with another version open; the one open now is kept for later */
export function openVersion(
  doc: MusicDocument,
  version: SongVersion,
  part: VersionPart
): MusicDocument {
  const now = versionOf(doc);
  if (version === now) return doc;
  const kept: VersionPart =
    now === "original" ? partOf(doc) : { ...partOf(doc), madeFrom: originalKey(doc) };
  const versions = { ...doc.versions, [now]: kept };
  delete versions[version];
  const { madeFrom: _madeFrom, ...open } = part;
  return {
    ...doc,
    // (its own, or none: never what the other version had)
    mxlBuffer: undefined,
    fingerSnapshot: undefined,
    scoreSnapshot: undefined,
    annotations: undefined,
    ...open,
    version: version === "original" ? undefined : version,
    versions,
  };
}
