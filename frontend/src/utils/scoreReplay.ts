/**
 * What's played after a correction to the score: the notes it changed, found by
 * comparing the score before and after, are changed the same way in the playback,
 * every time a repeat plays them. New notes come in, and when bars get longer or
 * shorter, everything after them moves.
 */
import { midiToPitch, type MusicDocument, type NoteEvent } from "@bach-to-basics/shared";
import {
  TICKS,
  barSpan,
  barStarts,
  heardNotes,
  playOrder,
  type HeardNote,
  type Score,
  type ScoreBar,
} from "./scoreXml";
import { docTickToSeconds, matchSheetNotes } from "./sheetEditing";

export type Playback = Pick<
  MusicDocument,
  "notes" | "ppq" | "tempoMap" | "timeSignatures" | "scoreSnapshot"
>;

export interface Played {
  /** The bars in the order they're played, and the document's tick each starts at */
  order: number[];
  starts: number[];
  /** Each heard note's playback notes, by its place in `order` */
  notes: Map<number, Map<number, NoteEvent>>;
}

/** Finds each note of the score in the playback, each time it comes */
export function howPlayed(
  score: Score,
  heard: HeardNote[],
  doc: Pick<Playback, "notes" | "ppq">
): Played {
  const straight = Array.from(
    { length: Math.max(0, ...score.parts.map((p) => p.length)) },
    (_, i) => i
  );
  const byBar = new Map<number, HeardNote[]>();
  for (const h of heard) {
    const list = byBar.get(h.bar);
    if (list) list.push(h);
    else byBar.set(h.bar, [h]);
  }
  let best: Played | null = null;
  let bestCount = -1;
  // The playback may leave the repeats out: whichever fits it better
  for (const order of [playOrder(score.xml), straight]) {
    const written = barStarts(score, order);
    const refs = order.flatMap((bar, i) =>
      (byBar.get(bar) ?? []).map((h) => ({
        id: h.id,
        midi: h.midi,
        start: Math.round(written[i]! + h.offset),
        offset: h.offset,
        duration: h.duration,
        bar: i,
      }))
    );
    const found = matchSheetNotes(refs, doc.notes, doc.ppq);
    // In unison, each note of the score has its own in the playback, if it's there
    const taken = new Set<NoteEvent>();
    const notes: Played["notes"] = new Map();
    const shifts = new Map<number, number[]>();
    let count = 0;
    for (const r of refs) {
      const first = found.get(`${r.midi}@${r.start}`);
      if (!first) continue;
      const length = (r.duration * doc.ppq) / TICKS;
      const event = doc.notes
        .filter(
          (n) =>
            !taken.has(n) &&
            n.midi === r.midi &&
            Math.abs(n.startTick - first.startTick) <= doc.ppq / 16
        )
        .sort((a, b) => Math.abs(a.durationTick - length) - Math.abs(b.durationTick - length))[0];
      if (!event) continue;
      taken.add(event);
      count++;
      const times = notes.get(r.id) ?? new Map<number, NoteEvent>();
      notes.set(r.id, times.set(r.bar, event));
      const start = event.startTick - (r.offset * doc.ppq) / TICKS;
      shifts.set(r.bar, [...(shifts.get(r.bar) ?? []), start]);
    }
    if (count <= bestCount) continue;
    bestCount = count;
    // Where each bar starts, by its notes; a silent one, after the one before
    const starts: number[] = [];
    order.forEach((_, i) => {
      const s = shifts.get(i)?.sort((a, b) => a - b);
      const previous = i ? starts[i - 1]! + spanOf(score, order[i - 1]!, doc.ppq) : 0;
      starts.push(s ? Math.round(s[s.length >> 1]!) : previous);
    });
    best = { order, starts, notes };
  }
  return best!;
}

const spanOf = (score: Score, bar: number, ppq: number) =>
  Math.round(
    (Math.max(0, ...score.parts.map((p) => (p[bar] ? barSpan(p[bar]) : 0))) * ppq) / TICKS
  );

type Hand = NoteEvent["hand"];

/** Which hand plays each staff, going by the notes already there */
function handOf(score: Score, heard: HeardNote[], played: Played) {
  const votes = new Map<string, Map<Hand, number>>();
  for (const h of heard)
    for (const e of played.notes.get(h.id)?.values() ?? []) {
      const key = `${h.part}:${h.staff}`;
      const v = votes.get(key) ?? new Map<Hand, number>();
      votes.set(key, v.set(e.hand, (v.get(e.hand) ?? 0) + 1));
    }
  return ({ part, staff }: Pick<HeardNote, "part" | "staff">): Hand => {
    const v = [...(votes.get(`${part}:${staff}`) ?? [])].sort((a, b) => b[1] - a[1])[0];
    if (v) return v[0];
    const staves = score.parts.length + Math.max(0, ...score.notes.map((n) => n.staff));
    return staves < 2 ? "unknown" : part + staff === 0 ? "right" : "left";
  };
}

/**
 * The playback of `after`, or null if the change can't be found in it.
 * `retimed`: the bars whose time signature changed.
 */
export function replay(
  before: Score,
  after: Score,
  doc: Playback,
  retimed: (bar: ScoreBar) => boolean = () => false
): Playback | null {
  if (!doc.notes.length) return doc; // only the sheet so far
  const was = heardNotes(before);
  const wasById = new Map(was.map((h) => [h.id, h]));
  const now = heardNotes(after);
  const is = new Map(now.map((h) => [h.id, h]));
  const played = howPlayed(before, was, doc);
  const { order, starts } = played;
  const toTicks = (t: number) => Math.round((t * doc.ppq) / TICKS);

  // Where each bar starts now
  const moved: number[] = [];
  let shift = 0;
  order.forEach((bar, i) => {
    moved.push(starts[i]! + shift);
    if (i + 1 === order.length) return;
    const span = spanOf(after, bar, doc.ppq);
    const same = span === spanOf(before, bar, doc.ppq);
    const longest = after.parts.find((p) => p[bar])?.[bar];
    if (same && !(longest && retimed(longest))) return;
    const change = span - (starts[i + 1]! - starts[i]!);
    if (Math.abs(change) > doc.ppq / 16) shift += change;
  });
  const anyMoved = moved.some((s, i) => s !== starts[i]);
  /** The time a bar is played that a tick is in */
  const playing = (tick: number) => {
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1]! <= tick) i++;
    return i;
  };
  const move = (tick: number, i = playing(tick)) => tick + (moved[i] ?? 0) - (starts[i] ?? 0);

  const tempoMap = anyMoved
    ? doc.tempoMap.map((t) => ({ ...t, tick: Math.max(0, move(t.tick)) }))
    : doc.tempoMap;
  const seconds = (tick: number) => docTickToSeconds(tick, tempoMap, doc.ppq);
  const hand = handOf(before, was, played);

  let changes = 0;
  let foundAny = false;
  const next = new Map<NoteEvent, NoteEvent | null>();
  for (const h of was) {
    const to = is.get(h.id);
    const other = to && (to.part !== h.part || to.staff !== h.staff);
    const changed =
      !to ||
      other ||
      to.midi !== h.midi ||
      Math.abs(to.offset - h.offset) > 0.5 ||
      Math.abs(to.duration - h.duration) > 0.5;
    if (changed) changes++;
    if (!changed && !anyMoved) continue;
    for (const [i, e] of played.notes.get(h.id) ?? []) {
      if (changed) foundAny = true;
      if (!to) {
        next.set(e, null);
        continue;
      }
      const startTick = Math.max(0, move(e.startTick, i) + toTicks(to.offset - h.offset));
      const durationTick = Math.max(1, e.durationTick + toTicks(to.duration - h.duration));
      const late = startTick !== e.startTick;
      const sameEnd = !late && durationTick === e.durationTick;
      next.set(e, {
        ...e,
        midi: to.midi,
        pitch: to.midi === e.midi ? e.pitch : midiToPitch(to.midi),
        startTick,
        durationTick,
        startSeconds: late ? seconds(startTick) : e.startSeconds,
        endSeconds: sameEnd ? e.endSeconds : seconds(startTick + durationTick),
        // The other hand has fingers of its own
        ...(other && { hand: hand(to), finger: null, fingerHand: undefined }),
      });
    }
  }
  if (changes && !foundAny) return null;

  const taken = new Set([...doc.notes, ...(doc.scoreSnapshot?.notes ?? [])].map((n) => n.id));
  let number = 0;
  const added: NoteEvent[] = [];
  for (const h of now) {
    if (wasById.has(h.id)) continue;
    order.forEach((bar, i) => {
      if (bar !== h.bar) return;
      const startTick = moved[i]! + toTicks(h.offset);
      const durationTick = Math.max(1, toTicks(h.duration));
      // As loud as the notes around it
      const near = doc.notes.reduce((a, b) =>
        Math.abs(b.startTick - starts[i]! - toTicks(h.offset)) <
        Math.abs(a.startTick - starts[i]! - toTicks(h.offset))
          ? b
          : a
      );
      while (taken.has(`added-${number}`)) number++;
      const id = `added-${number++}`;
      added.push({
        id,
        midi: h.midi,
        pitch: midiToPitch(h.midi),
        startTick,
        durationTick,
        startSeconds: seconds(startTick),
        endSeconds: seconds(startTick + durationTick),
        hand: hand(h),
        finger: null,
        velocity: near.velocity,
        channel: near.channel,
      });
    });
  }

  const kept = doc.notes.flatMap((n) => {
    const to = next.get(n);
    if (to !== undefined) return to ? [to] : [];
    if (!anyMoved) return [n];
    // Not on the sheet as it's played (an ornament): it goes with its bar
    const startTick = Math.max(0, move(n.startTick));
    if (startTick === n.startTick) return [n];
    return [
      {
        ...n,
        startTick,
        startSeconds: seconds(startTick),
        endSeconds: seconds(startTick + n.durationTick),
      },
    ];
  });

  let { timeSignatures } = doc;
  const bars = after.parts[0] ?? [];
  if (bars.some(retimed)) {
    timeSignatures = [];
    order.forEach((bar, i) => {
      const time = bars[bar]?.time;
      const last = timeSignatures[timeSignatures.length - 1];
      if (!time || (last?.numerator === time.beats && last.denominator === time.type)) return;
      const tick = i ? moved[i]! : 0;
      timeSignatures.push({ tick, numerator: time.beats, denominator: time.type });
    });
  }
  return {
    ...doc,
    notes: [...kept, ...added].sort((a, b) => a.startSeconds - b.startSeconds),
    tempoMap,
    timeSignatures,
  };
}
