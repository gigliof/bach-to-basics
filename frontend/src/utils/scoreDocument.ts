/**
 * A MusicXML score as a piece ready to play, worked out here, without the
 * server: the notes in the order they're played (repeats, D.C. and D.S.), with
 * the tempo, the dynamics and the fingers written in it. A part's first staff
 * is the right hand's, the second the left's; of parts with a staff each, only
 * the first is the right hand's.
 *
 * Trills, mordents and turns are one note here: utils/ornaments.ts plays them out.
 */
import {
  midiToPitch,
  type Finger,
  type KeySignature,
  type MusicDocument,
  type NoteEvent,
  type TempoEvent,
  type TimeSignatureEvent,
} from "@bach-to-basics/shared";
import { buildEasierMidi } from "./easier";
import { keyName } from "./keyNames";
import {
  TICKS,
  barStarts,
  heardNotes,
  midiOf,
  nominal,
  playOrder,
  readScore,
  type Score,
  type ScoreBar,
  type ScoreNote,
} from "./scoreXml";

const PPQ = 480;
const DEFAULT_BPM = 100;
const MIN_BPM = 5;
const MAX_BPM = 1000;
const DEFAULT_VELOCITY = 80;
/** A <sound dynamics> is a percentage of this */
const FULL_VELOCITY = 90;
/** Ticks of a grace note, played just before the beat */
const GRACE = PPQ / 8;

interface Sound {
  offset: number;
  tempo: number | null;
  dynamics: number | null;
}

/** The tempos and dynamics written in a bar, and when they come */
function soundsOf(score: Score, bar: ScoreBar): Sound[] {
  return [...score.xml.slice(bar.from, bar.to).matchAll(/<sound\b[^>]*>/g)]
    .map((m) => {
      const at = bar.from + m.index;
      let offset = 0;
      for (const item of bar.items) {
        if (item.from > at) break;
        offset += item.kind === "backup" ? -item.duration : item.duration;
      }
      const number = (name: string) =>
        Number(new RegExp(`\\b${name}="([\\d.]+)"`).exec(m[0])?.[1]) || null;
      const tempo = number("tempo");
      return {
        offset,
        tempo: tempo && Math.min(MAX_BPM, Math.max(MIN_BPM, tempo)),
        dynamics: number("dynamics"),
      };
    })
    .sort((a, b) => a.offset - b.offset);
}

interface Placed {
  midi: number;
  /** Ticks (960) from the start of its bar; a grace note's can be before it */
  offset: number;
  duration: number;
  hand: "right" | "left";
  finger: Finger | null;
}

type HandOf = (n: Pick<ScoreNote, "part" | "staff">) => "right" | "left";

function handsOf(score: Score): HandOf {
  const paired = new Set(score.notes.filter((n) => n.staff > 0).map((n) => n.part));
  return ({ part, staff }) => (staff === 0 && (part === 0 || paired.has(part)) ? "right" : "left");
}
const fingerOf = (n: ScoreNote) =>
  (Number(/<fingering\b[^>]*>\s*([1-5])/.exec(n.text)?.[1]) || null) as Finger | null;

function gracesOf(score: Score, handOf: HandOf): (Placed & { bar: number })[] {
  const groups = new Map<string, ScoreNote[]>();
  for (const n of score.notes) {
    if (!n.grace || !n.pitch) continue;
    const key = [n.part, n.bar, n.staff, n.voice, n.offset].join(":");
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const length = (GRACE * TICKS) / PPQ;
  return [...groups.values()].flatMap((group) => {
    let left = group.filter((n) => !n.chord).length + 1;
    return group.map((n) => {
      if (!n.chord) left--;
      return {
        bar: n.bar,
        midi: midiOf(n.pitch!),
        offset: n.offset - left * length,
        duration: length,
        hand: handOf(n),
        finger: fingerOf(n),
      };
    });
  });
}

export function scoreDocument({
  id,
  title,
  keySignature,
  xml,
}: {
  id: string;
  title: string;
  keySignature: KeySignature | null;
  xml: string;
}): MusicDocument {
  const score = readScore(xml);
  const handOf = handsOf(score);
  const order = playOrder(xml);
  const starts = barStarts(score, order);
  const toTicks = (t: number) => Math.round((t * PPQ) / TICKS);

  const byBar = new Map<number, Placed[]>();
  const put = (bar: number, n: Placed) => {
    const notes = byBar.get(bar) ?? [];
    byBar.set(bar, notes);
    // Two voices of a hand on the same key: it's played once
    const same = notes.find(
      (m) => m.midi === n.midi && m.hand === n.hand && Math.abs(m.offset - n.offset) < 1
    );
    if (!same) notes.push(n);
    else {
      same.duration = Math.max(same.duration, n.duration);
      same.finger ??= n.finger;
    }
  };
  for (const h of heardNotes(score))
    put(h.bar, {
      midi: h.midi,
      offset: h.offset,
      duration: h.duration,
      hand: handOf(h),
      finger: fingerOf(score.byId.get(h.id)!),
    });
  for (const { bar, ...n } of gracesOf(score, handOf)) put(bar, n);

  const bars = score.parts[0] ?? [];
  const sounds = bars.map((_, i) =>
    score.parts
      .flatMap((p) => (p[i] ? soundsOf(score, p[i]) : []))
      .sort((a, b) => a.offset - b.offset)
  );
  const tempoMap: TempoEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const played: Omit<NoteEvent, "id" | "startSeconds" | "endSeconds">[] = [];
  let velocity = DEFAULT_VELOCITY;
  let short = false;
  order.forEach((bar, i) => {
    const { time } = bars[bar]!;
    const last = timeSignatures[timeSignatures.length - 1]!;
    // Said again after an upbeat or a split bar, so the bars are counted from there
    if (short || last?.numerator !== time.beats || last.denominator !== time.type)
      timeSignatures.push({
        tick: toTicks(starts[i]!),
        numerator: time.beats,
        denominator: time.type,
      });
    const next = starts[i + 1];
    short = next !== undefined && Math.abs(next - starts[i]! - nominal(bars[bar]!)) > 1;

    const levels = sounds[bar]!.filter((s) => s.dynamics);
    for (const { offset, tempo } of sounds[bar]!) {
      if (!tempo) continue;
      const tick = toTicks(starts[i]! + offset);
      const before = tempoMap[tempoMap.length - 1];
      if (before?.tick === tick) before.bpm = tempo;
      else if (before?.bpm !== tempo) tempoMap.push({ tick, bpm: tempo });
    }
    for (const n of byBar.get(bar) ?? []) {
      const startTick = toTicks(starts[i]! + n.offset);
      if (startTick < 0) continue; // nothing comes before the first beat
      const level = levels.filter((s) => s.offset <= n.offset + 1).pop()?.dynamics;
      played.push({
        midi: n.midi,
        pitch: midiToPitch(n.midi),
        startTick,
        durationTick: Math.max(1, toTicks(n.duration)),
        hand: n.hand,
        finger: n.finger,
        velocity: level ? velocityOf(level) : velocity,
        channel: 0,
      });
    }
    const end = levels[levels.length - 1]?.dynamics;
    if (end) velocity = velocityOf(end);
  });
  if (!tempoMap.length || tempoMap[0]!.tick > 0) tempoMap.unshift({ tick: 0, bpm: DEFAULT_BPM });

  const seconds = secondsAt(tempoMap);
  const notes: NoteEvent[] = played
    .sort((a, b) => a.startTick - b.startTick || a.midi - b.midi)
    .map((n, i) => ({
      ...n,
      id: `n${i}`,
      startSeconds: seconds(n.startTick),
      endSeconds: seconds(n.startTick + n.durationTick),
    }));
  const timing = { ppq: PPQ, tempoMap, timeSignatures, keySignature };
  const midi = buildEasierMidi(
    { ...timing, notes },
    notes.map((n) => ({
      midi: n.midi,
      tick: n.startTick,
      durationTick: n.durationTick,
      velocity: n.velocity,
      hand: n.hand as "right" | "left",
    })),
    title
  );
  return {
    ...timing,
    id,
    title,
    sourceType: "musicxml",
    musicXml: xml,
    midiBuffer: midi.slice().buffer,
    notes,
    totalDuration: notes.reduce((end, n) => Math.max(end, n.endSeconds), 0),
    youtubeId: null,
    youtubeSyncOffset: 0,
    fingeringVersion: notes.some((n) => n.finger) ? "manual" : "none",
  };
}

/** The same for a score of your own, whose key is only in the score itself */
export function playScore(id: string, title: string, xml: string): MusicDocument {
  const fifths = Number(/<fifths>\s*(-?\d+)/.exec(xml)?.[1] ?? NaN);
  const scale = /<mode>\s*minor/.test(xml) ? "minor" : "major";
  return scoreDocument({
    id,
    title,
    keySignature: Number.isNaN(fifths) ? null : { key: keyName(fifths, scale), scale },
    xml,
  });
}

const velocityOf = (dynamics: number) =>
  Math.min(127, Math.max(1, Math.round((dynamics * FULL_VELOCITY) / 100)));

function secondsAt(tempoMap: TempoEvent[]) {
  let at = 0;
  const marks = tempoMap.map((t, i) => {
    if (i) at += ((t.tick - tempoMap[i - 1]!.tick) * 60) / (tempoMap[i - 1]!.bpm * PPQ);
    return { ...t, at };
  });
  return (tick: number) => {
    const t = marks.filter((m) => m.tick <= tick).pop() ?? marks[0];
    return t!.at + ((tick - t!.tick) * 60) / (t!.bpm * PPQ);
  };
}
