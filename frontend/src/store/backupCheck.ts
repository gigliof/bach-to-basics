/**
 * What a backup file holds, checked before it goes into the library. The file
 * may be damaged, edited by hand or someone else's: a song the app can't use is
 * left out, and so is any part of a song that it can do without.
 */
import type { MusicDocument, VersionPart } from "@bach-to-basics/shared";
import { EAR_ROUND } from "../utils/earTraining";
import type { RoundResult } from "../utils/noteReading";
import { tameScore } from "../utils/openedFile";
import type { Take } from "../utils/takes";
import { videoIdFrom, type SongVideo } from "../utils/videoSync";
import { DEFAULT_PRACTICE, type SongEntry, type SongPractice } from "./library";

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof ArrayBuffer);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isDate = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));
const listOf = (v: unknown, ok: (item: Fields) => boolean): boolean =>
  Array.isArray(v) && v.every((item) => isObject(item) && ok(item));

const isNote = (n: Fields) =>
  isText(n.id) &&
  isText(n.pitch) &&
  isNumber(n.midi) &&
  n.midi >= 0 &&
  n.midi <= 127 &&
  [n.startTick, n.durationTick, n.startSeconds, n.endSeconds, n.velocity].every(isNumber) &&
  ["left", "right", "unknown"].includes(n.hand as string) &&
  (n.finger === null || [1, 2, 3, 4, 5].includes(n.finger as number));
const isTempo = (t: Fields) => isNumber(t.tick) && isNumber(t.bpm) && t.bpm > 0;
const isMetre = (t: Fields) =>
  isNumber(t.tick) &&
  isNumber(t.numerator) &&
  isNumber(t.denominator) &&
  t.numerator > 0 &&
  t.denominator > 0;
const isKey = (k: unknown) =>
  k === null || (isObject(k) && isText(k.key) && ["major", "minor"].includes(k.scale as string));
const isMark = (m: Fields) =>
  isText(m.id) &&
  isText(m.color) &&
  isNumber(m.bar) &&
  isNumber(m.size) &&
  (m.tool === "stamp"
    ? isText(m.stamp) && isNumber(m.x) && isNumber(m.y)
    : m.tool === "text"
      ? isText(m.text) && isNumber(m.x) && isNumber(m.y)
      : m.tool === "shape"
        ? isText(m.shape) && [m.x1, m.y1, m.x2, m.y2].every(isNumber)
        : (m.tool === "pen" || m.tool === "highlighter") &&
          Array.isArray(m.points) &&
          m.points.every(isNumber));

/** The parts a song can do without: whether each is as it should be */
const EXTRAS: Record<string, (v: unknown) => boolean> = {
  mxlBuffer: (v) => v instanceof ArrayBuffer,
  fingerSnapshot: (v) => isObject(v) && isText(v.version) && isObject(v.fingers),
  scoreSnapshot: (v) =>
    isObject(v) &&
    isText(v.musicXml) &&
    listOf(v.notes, isNote) &&
    isNumber(v.totalDuration) &&
    (v.tempoMap === undefined || listOf(v.tempoMap, isTempo)) &&
    (v.timeSignatures === undefined || listOf(v.timeSignatures, isMetre)) &&
    (v.keySignature === undefined || isKey(v.keySignature)),
  annotations: (v) => listOf(v, isMark),
  sustainRanges: (v) => listOf(v, (r) => isNumber(r.startSeconds) && isNumber(r.endSeconds)),
  original: (v) => isObject(v) && isText(v.name) && isText(v.type) && v.data instanceof ArrayBuffer,
};

/** What each version of a piece has of its own; null if it can't be played */
function checkedPart(part: unknown): VersionPart | null {
  if (!isObject(part) || !listOf(part.notes, isNote) || !(part.notes as unknown[]).length)
    return null;
  const out: Fields = { ...part };
  for (const [name, ok] of Object.entries(EXTRAS)) if (!ok(out[name])) delete out[name];
  if (!(out.midiBuffer instanceof ArrayBuffer)) out.midiBuffer = null;
  if (!["auto", "manual", "none"].includes(out.fingeringVersion as string))
    out.fingeringVersion = "none";
  try {
    out.musicXml = isText(out.musicXml) ? tameScore(out.musicXml) : null;
  } catch {
    out.musicXml = null;
  }
  return out as unknown as VersionPart;
}

function checkedDocument(value: unknown, id: string): MusicDocument | null {
  const part = checkedPart(value);
  if (!part) return null;
  const doc = { ...part, id } as unknown as Fields;
  if (
    !isText(doc.title) ||
    !isText(doc.sourceType) ||
    !isNumber(doc.totalDuration) ||
    !isNumber(doc.ppq) ||
    doc.ppq <= 0 ||
    !listOf(doc.tempoMap, isTempo) ||
    !listOf(doc.timeSignatures, isMetre)
  )
    return null;
  if (!isKey(doc.keySignature)) doc.keySignature = null;
  if (doc.versions !== undefined) {
    const versions = isObject(doc.versions)
      ? Object.entries(doc.versions).map(([name, v]) => [name, checkedPart(v)] as const)
      : [];
    const known = versions.every(([name, v]) => v && ["original", "medium", "easy"].includes(name));
    // An easier version without its original has nothing to go back to
    if (known && versions.length) doc.versions = Object.fromEntries(versions);
    else if (doc.version !== undefined) return null;
    else delete doc.versions;
  }
  return doc as unknown as MusicDocument;
}

function checkedVideo(value: unknown): SongVideo | null {
  if (!isObject(value) || !isText(value.id) || videoIdFrom(value.id) !== value.id) return null;
  if (!Array.isArray(value.taps) || !value.taps.every(isNumber)) return null;
  return {
    id: value.id,
    taps: value.taps,
    offset: isNumber(value.offset) ? value.offset : 0,
    piano: value.piano === true,
  };
}

function checkedPractice(value: unknown): SongPractice {
  if (!isObject(value)) return DEFAULT_PRACTICE;
  const { transposeSemitones: by, tempoMultiplier: speed, loopStart: a, loopEnd: b } = value;
  // (Only its start may be set)
  const inOrder = !(isNumber(a) && isNumber(b) && a >= b);
  return {
    ...value,
    transposeSemitones: isNumber(by) && Math.abs(by) <= 24 ? Math.round(by) : 0,
    tempoMultiplier: isNumber(speed) && speed > 0 && speed <= 4 ? speed : 1,
    loopStart: inOrder && isNumber(a) ? a : null,
    loopEnd: inOrder && isNumber(b) ? b : null,
    ...("video" in value && { video: checkedVideo(value.video) }),
  };
}

const isHand = (h: unknown) => h === "left" || h === "right";
const isRange = (r: Fields) =>
  isNumber(r.startSeconds) && isNumber(r.endSeconds) && r.endSeconds >= r.startSeconds;
const isShare = (c: unknown) => isObject(c) && isNumber(c.correct) && isNumber(c.total);

const isTestResult = (r: unknown) =>
  isObject(r) &&
  [r.correct, r.missed, r.wrong, r.score].every(isNumber) &&
  Array.isArray(r.missedNotes) &&
  r.missedNotes.every(isText) &&
  listOf(r.wrongKeys, (k) => isNumber(k.midi) && isNumber(k.seconds)) &&
  listOf(r.offTime, (o) => isText(o.id) && isNumber(o.ms)) &&
  isObject(r.byHand) &&
  isShare(r.byHand.left) &&
  isShare(r.byHand.right);

const isTake = (t: Fields) =>
  isText(t.id) &&
  isDate(t.at) &&
  ["original", "medium", "easy"].includes(t.version as string) &&
  typeof t.test === "boolean" &&
  Array.isArray(t.hands) &&
  t.hands.length > 0 &&
  t.hands.every(isHand) &&
  isNumber(t.tempoPct) &&
  t.tempoPct >= 25 &&
  t.tempoPct <= 200 &&
  isNumber(t.from) &&
  isNumber(t.to) &&
  listOf(
    t.notes,
    (n) =>
      [n.midi, n.start, n.end, n.velocity].every(isNumber) &&
      (n.midi as number) >= 0 &&
      (n.midi as number) <= 127 &&
      (n.end as number) >= (n.start as number)
  ) &&
  listOf(t.pedal, isRange) &&
  isTestResult(t.result);

/** The takes of a song that can be listened to */
export const checkedTakes = (value: unknown): Take[] =>
  (Array.isArray(value) ? value : []).filter((t): t is Take => isObject(t) && isTake(t));

/** A song of a backup as the library keeps it; null if the app can't use it */
export function checkedSong(
  song: unknown
): { entry: SongEntry; doc: MusicDocument; takes?: Take[] } | null {
  if (!isObject(song) || !isObject(song.entry)) return null;
  const { entry } = song;
  if (!isText(entry.id) || !entry.id || !isText(entry.title)) return null;
  const doc = checkedDocument(song.doc, entry.id);
  if (!doc) return null;
  // The Library shows a thumbnail as markup, so one from a file could bring code
  // along. It's left out: the Library draws it again from the sheet music.
  const { thumbnail: _, level, ...rest } = entry;
  const now = new Date().toISOString();
  const takes = checkedTakes(song.takes);
  return {
    doc,
    ...(takes.length > 0 && { takes }),
    entry: {
      ...rest,
      id: entry.id,
      title: entry.title,
      fingerprint: isText(entry.fingerprint) ? entry.fingerprint : "",
      composer: isText(entry.composer) ? entry.composer : null,
      keySignature: doc.keySignature,
      totalDuration: isNumber(entry.totalDuration) ? entry.totalDuration : doc.totalDuration,
      sourceType: doc.sourceType,
      addedAt: isDate(entry.addedAt) ? entry.addedAt : now,
      openedAt: isDate(entry.openedAt) ? entry.openedAt : now,
      playedAt: isDate(entry.playedAt) ? entry.playedAt : null,
      favorite: entry.favorite === true,
      practice: checkedPractice(entry.practice),
      ...(isNumber(level) && level >= 1 && level <= 5 && { level }),
    },
  };
}

/** Best scores with a score, a tempo and a date */
export const checkedBest = <T>(value: T): T =>
  onlyFields(
    value,
    (v) => isObject(v) && isNumber(v.score) && isNumber(v.tempoPct) && isDate(v.date)
  );

/** Best rounds of note reading: how many notes were right, and the time to find one */
export const checkedReading = (value: unknown) =>
  onlyFields(
    value,
    (v) =>
      isObject(v) &&
      isNumber(v.right) &&
      isNumber(v.total) &&
      v.right > 0 &&
      v.right <= v.total &&
      (v.ms === null || (isNumber(v.ms) && v.ms >= 0))
  ) as Record<string, RoundResult>;

/** Best rounds of ear training: how many questions were right */
export const checkedEar = (value: unknown) =>
  onlyFields(value, (v) => isNumber(v) && v > 0 && v <= EAR_ROUND) as Record<string, number>;

/** Seconds of practice, by day and song */
export const checkedDays = <T>(value: T): T => {
  const days = onlyFields(value, isObject) as Fields;
  return Object.fromEntries(
    Object.entries(days)
      .filter(([day]) => /^\d{4}-\d\d-\d\d$/.test(day))
      .map(([day, songs]) => [day, onlyFields(songs, (s) => isNumber(s) && s >= 0)])
  ) as T;
};

const onlyFields = <T>(value: T, ok: (v: unknown) => boolean): T =>
  (isObject(value) ? Object.fromEntries(Object.entries(value).filter(([, v]) => ok(v))) : {}) as T;
