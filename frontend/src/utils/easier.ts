/**
 * An easier version of a piece, made by rules (no AI): the right hand keeps
 * the melody, the left hand turns into a bass note or a simple chord on the
 * beat or the bar, wide stretches close up for small hands, and ornaments go.
 *
 * Everything works on ticks, so the result lines up with the piece's own
 * bars and beats; it becomes a MIDI file (buildEasierMidi) that the app
 * imports like any other, so it gets its sheet music, a library card and
 * every practice tool.
 */
import { Midi } from "@tonejs/midi";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { estimateLevel } from "../store/library";

export type RightHandStyle = "melody" | "asWritten";
export type LeftHandStyle = "bassBeat" | "bassBar" | "chordBar" | "asWritten" | "none";

export interface EasierOptions {
  right: RightHandStyle;
  left: LeftHandStyle;
  /** No stretch wider than a fifth in one hand (otherwise an octave) */
  smallHands: boolean;
  /** Leave out very short notes: trills, grace notes, turns */
  dropOrnaments: boolean;
  /** One right-hand note per beat: runs and broken chords become their first note */
  simpleRhythm: boolean;
  /** At most two a beat (three in 6/8): only the fastest notes go */
  halfBeats?: boolean;
}

export const DEFAULT_EASIER: EasierOptions = {
  right: "melody",
  left: "bassBeat",
  smallHands: false,
  dropOrnaments: true,
  simpleRhythm: false,
};

export interface SimpleNote {
  midi: number;
  tick: number;
  durationTick: number;
  /** 1-127 */
  velocity: number;
  hand: "left" | "right";
}

type Doc = Pick<MusicDocument, "notes" | "ppq" | "timeSignatures" | "tempoMap" | "keySignature">;

/** A note's hand; a file that doesn't say is split at middle C */
const handOf = (n: NoteEvent): "left" | "right" =>
  n.hand === "unknown" ? (n.midi >= 60 ? "right" : "left") : n.hand;

// ── Bars and beats ────────────────────────────────────────────────────────────

/** Bar, beat and half-beat (in 6/8, eighth) starts (ticks) up to `endTick`, from the time signatures */
export function barsAndBeats(doc: Pick<Doc, "ppq" | "timeSignatures">, endTick: number) {
  const sigs = [...(doc.timeSignatures ?? [])].sort((a, b) => a.tick - b.tick);
  if (!sigs.length || sigs[0]!.tick > 0) sigs.unshift({ tick: 0, numerator: 4, denominator: 4 });
  const bars: number[] = [];
  const beats: number[] = [];
  const halves: number[] = [];
  for (let i = 0; i < sigs.length; i++) {
    const { tick, numerator, denominator } = sigs[i]!;
    const until = i + 1 < sigs.length ? sigs[i + 1]!.tick : endTick;
    const unit = (doc.ppq * 4) / denominator;
    const barLen = unit * numerator;
    // 6/8, 9/8, 12/8: the beat is a dotted note (three eighths)
    const compound = denominator >= 8 && numerator > 3 && numerator % 3 === 0;
    const beatLen = compound ? unit * 3 : unit;
    const halfLen = denominator >= 8 ? unit : unit / 2;
    for (let t = tick; t < until; t += barLen) {
      bars.push(t);
      const end = Math.min(t + barLen, until);
      for (let b = t; b < end; b += beatLen) beats.push(b);
      for (let b = t; b < end; b += halfLen) halves.push(b);
    }
  }
  return { bars, beats, halves };
}

/** The windows [start, end) between consecutive grid points, the last up to endTick */
const windows = (starts: number[], endTick: number) =>
  starts.map((s, i) => ({ start: s, end: starts[i + 1] ?? Math.max(endTick, s + 1) }));

// ── The hands ─────────────────────────────────────────────────────────────────

/** Notes that start together (a chord, both hands together), within a tolerance */
function onsetGroups(notes: SimpleNote[], tolerance: number): SimpleNote[][] {
  const sorted = [...notes].sort((a, b) => a.tick - b.tick || a.midi - b.midi);
  const groups: SimpleNote[][] = [];
  for (const n of sorted) {
    const last = groups[groups.length - 1];
    if (last && n.tick - last[0]!.tick <= tolerance) last.push(n);
    else groups.push([n]);
  }
  return groups;
}

/** Keep each chord within reach: notes too far from the hand's outer note go */
function withinReach(group: SimpleNote[], span: number, hand: "left" | "right"): SimpleNote[] {
  if (hand === "right") {
    const top = Math.max(...group.map((n) => n.midi));
    return group.filter((n) => top - n.midi <= span);
  }
  const bottom = Math.min(...group.map((n) => n.midi));
  return group.filter((n) => n.midi - bottom <= span);
}

/** One line: each note lasts until the next one starts, at most */
function monophonic(notes: SimpleNote[]): SimpleNote[] {
  const out = [...notes].sort((a, b) => a.tick - b.tick);
  for (let i = 0; i < out.length - 1; i++) {
    const room = out[i + 1]!.tick - out[i]!.tick;
    if (out[i]!.durationTick > room) out[i] = { ...out[i]!, durationTick: Math.max(1, room) };
  }
  return out;
}

function rightHand(
  notes: SimpleNote[],
  o: EasierOptions,
  tolerance: number,
  moments: { start: number; end: number }[]
): SimpleNote[] {
  const span = o.smallHands ? 7 : 12;
  let groups = onsetGroups(notes, tolerance);
  const simple = o.simpleRhythm || o.halfBeats;
  if (simple) {
    // One moment per beat (or half): the first thing played in it, held to its end
    groups = moments.flatMap((w) => {
      const first = groups.find((g) => g[0]!.tick >= w.start && g[0]!.tick < w.end);
      if (!first) return [];
      return [
        first.map((n) => ({
          ...n,
          tick: w.start,
          durationTick: Math.max(w.end - w.start, n.tick + n.durationTick - w.start),
        })),
      ];
    });
  }
  if (o.right === "melody") {
    // The melody: the top note of each moment, one line
    return monophonic(groups.map((g) => g.reduce((a, b) => (b.midi > a.midi ? b : a))));
  }
  const chords = groups.flatMap((g) => (o.smallHands ? withinReach(g, span, "right") : g));
  return simple ? monophonicChords(chords) : chords;
}

/** Chords that each last until the next one starts, at most */
function monophonicChords(notes: SimpleNote[]): SimpleNote[] {
  const starts = [...new Set(notes.map((n) => n.tick))].sort((a, b) => a - b);
  return notes.map((n) => {
    const next = starts.find((t) => t > n.tick);
    return next !== undefined && n.tick + n.durationTick > next
      ? { ...n, durationTick: next - n.tick }
      : n;
  });
}

function leftHand(
  notes: SimpleNote[],
  o: EasierOptions,
  grid: { bars: number[]; beats: number[] },
  endTick: number,
  tolerance: number
): SimpleNote[] {
  const span = o.smallHands ? 7 : 12;
  if (o.left === "none" || !notes.length) return [];
  if (o.left === "asWritten") {
    return onsetGroups(notes, tolerance).flatMap((g) =>
      o.smallHands ? withinReach(g, span, "left") : g
    );
  }
  const win = windows(o.left === "bassBeat" ? grid.beats : grid.bars, endTick);
  const out: SimpleNote[] = [];
  for (const w of win) {
    // What the left hand starts in this beat or bar
    const inside = notes.filter((n) => n.tick >= w.start && n.tick < w.end);
    if (!inside.length) continue; // a held note or a rest: nothing new to play
    const velocity = Math.round(inside.reduce((s, n) => s + n.velocity, 0) / inside.length);
    const bass = Math.min(...inside.map((n) => n.midi));
    const length = w.end - w.start;
    // At least the beat or bar; longer when the original holds on
    const held = Math.max(length, ...inside.map((n) => n.tick + n.durationTick - w.start));
    const durationTick = o.left === "chordBar" ? length : held;
    out.push({ midi: bass, tick: w.start, durationTick, velocity, hand: "left" });
    if (o.left === "chordBar") {
      // Two more notes of the harmony, the ones heard longest, close above the bass
      const weight = new Map<number, number>();
      for (const n of inside) {
        const pc = n.midi % 12;
        if (pc !== bass % 12) weight.set(pc, (weight.get(pc) ?? 0) + n.durationTick);
      }
      const above = [...weight.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([pc]) => bass + ((pc - (bass % 12) + 12) % 12))
        .filter((m) => m - bass <= span);
      for (const midi of above)
        out.push({ midi, tick: w.start, durationTick: length, velocity, hand: "left" });
    }
  }
  // A bass note rings until the next one, never past it (a chord fills its bar)
  return o.left === "chordBar" ? out : monophonic(out);
}

/** The easier version's notes */
export function simplifyNotes(doc: Doc, o: EasierOptions): SimpleNote[] {
  // Notes are put on a grid of a twelfth of a beat (16ths and triplets both
  // fall on it): a file played in by hand, a little early or late, comes out
  // as clean sheet music instead of notes split into odd chords and rests
  const step = doc.ppq / 12;
  const snap = (t: number) => Math.round(t / step) * step;
  const tolerance = Math.max(1, Math.round(step / 2));
  // Shorter than a 32nd note: an ornament
  const ornament = doc.ppq / 8;
  const all: SimpleNote[] = doc.notes
    .filter((n) => !(o.dropOrnaments && n.durationTick < ornament))
    .map((n) => {
      const tick = snap(n.startTick);
      return {
        midi: n.midi,
        tick,
        durationTick: Math.max(step, snap(n.startTick + n.durationTick) - tick),
        velocity: n.velocity,
        hand: handOf(n),
      };
    });
  const endTick = Math.max(0, ...doc.notes.map((n) => n.startTick + n.durationTick));
  const grid = barsAndBeats(doc, endTick);
  const right = rightHand(
    all.filter((n) => n.hand === "right"),
    o,
    tolerance,
    windows(o.simpleRhythm ? grid.beats : grid.halves, endTick)
  );
  const left = leftHand(
    all.filter((n) => n.hand === "left"),
    o,
    grid,
    endTick,
    tolerance
  );
  return [...right, ...left].sort((a, b) => a.tick - b.tick || a.midi - b.midi);
}

// ── Seconds, level, MIDI ──────────────────────────────────────────────────────

/** Ticks to seconds along the piece's tempo changes */
export function tickToSeconds(doc: Pick<Doc, "ppq" | "tempoMap">, tick: number): number {
  const tempos = [...(doc.tempoMap ?? [])].sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0]!.tick > 0) tempos.unshift({ tick: 0, bpm: 120 });
  let seconds = 0;
  for (let i = 0; i < tempos.length; i++) {
    const from = tempos[i]!.tick;
    if (tick <= from) break;
    // Two tempo changes at the same tick (common in played-in files) make an
    // empty stretch: skip it, don't stop there
    const to = Math.min(tick, tempos[i + 1]?.tick ?? Infinity);
    seconds += ((to - from) / doc.ppq) * (60 / tempos[i]!.bpm);
  }
  return seconds;
}

/** The level (1-5) the easier version would have */
export function easierLevel(doc: Doc, notes: SimpleNote[]): number {
  return estimateLevel({
    keySignature: doc.keySignature,
    notes: notes.map((n, i) => ({
      id: String(i),
      midi: n.midi,
      pitch: "",
      startTick: n.tick,
      durationTick: n.durationTick,
      startSeconds: tickToSeconds(doc, n.tick),
      endSeconds: tickToSeconds(doc, n.tick + n.durationTick),
      hand: n.hand,
      finger: null,
      velocity: n.velocity,
      channel: 0,
    })),
  });
}

/** A two-track MIDI file (right hand, then left) with the piece's tempo, metre and key */
export function buildEasierMidi(doc: Doc, notes: SimpleNote[], title: string): Uint8Array {
  const midi = new Midi();
  // A new file's resolution is fixed (@tonejs/midi: 480 per quarter); the
  // piece's ticks are scaled to it, so bars and beats stay where they were
  const scale = midi.header.ppq / doc.ppq;
  const at = (tick: number) => Math.round(tick * scale);
  midi.header.name = title;
  for (const t of doc.tempoMap?.length ? doc.tempoMap : [{ tick: 0, bpm: 120 }]) {
    midi.header.tempos.push({ ticks: at(t.tick), bpm: t.bpm });
  }
  for (const s of doc.timeSignatures ?? []) {
    midi.header.timeSignatures.push({
      ticks: at(s.tick),
      timeSignature: [s.numerator, s.denominator],
    });
  }
  if (doc.keySignature) {
    midi.header.keySignatures.push({
      ticks: 0,
      key: doc.keySignature.key,
      scale: doc.keySignature.scale,
    });
  }
  midi.header.update();
  for (const hand of ["right", "left"] as const) {
    const track = midi.addTrack();
    track.name = hand === "right" ? "Right hand" : "Left hand";
    for (const n of notes.filter((m) => m.hand === hand)) {
      track.addNote({
        midi: n.midi,
        ticks: at(n.tick),
        durationTicks: Math.max(1, at(n.durationTick)),
        velocity: Math.min(1, Math.max(0.05, n.velocity / 127)),
      });
    }
  }
  return fixKeySignature(midi.toArray(), doc.keySignature);
}

const MAJOR_FIFTHS: Record<string, number> = {
  Cb: -7,
  Gb: -6,
  Db: -5,
  Ab: -4,
  Eb: -3,
  Bb: -2,
  F: -1,
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  "C#": 7,
};
const MINOR_FIFTHS: Record<string, number> = {
  Ab: -7,
  Eb: -6,
  Bb: -5,
  F: -4,
  C: -3,
  G: -2,
  D: -1,
  A: 0,
  E: 1,
  B: 2,
  "F#": 3,
  "C#": 4,
  "G#": 5,
  "D#": 6,
  "A#": 7,
};

export const keySignatureFifths = (key: string, scale: "major" | "minor"): number =>
  (scale === "minor" ? MINOR_FIFTHS : MAJOR_FIFTHS)[key] ?? 0;

/**
 * @tonejs/midi writes the key signature's position in its own list of keys
 * instead of the number of sharps or flats (15 for G major, not 1). The
 * key signature events (FF 59 02 sf mi) get the right values here, in order.
 */
export function withKeySignatures(
  bytes: Uint8Array,
  keys: { fifths: number; minor: boolean }[]
): Uint8Array {
  let next = 0;
  for (let i = 0; i + 4 < bytes.length && keys.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0x59 && bytes[i + 2] === 0x02) {
      const { fifths, minor } = keys[Math.min(next++, keys.length - 1)]!;
      bytes[i + 3] = fifths & 0xff;
      bytes[i + 4] = minor ? 1 : 0;
    }
  }
  return bytes;
}

export function fixKeySignature(bytes: Uint8Array, key: Doc["keySignature"]): Uint8Array {
  if (!key || !(key.key in (key.scale === "minor" ? MINOR_FIFTHS : MAJOR_FIFTHS))) return bytes;
  const fifths = keySignatureFifths(key.key, key.scale);
  return withKeySignatures(bytes, [{ fifths, minor: key.scale === "minor" }]);
}
