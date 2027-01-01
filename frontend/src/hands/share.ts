/**
 * The song's own hands, helped where they'd get in each other's way: a note
 * goes to the other hand when that saves a wild leap, a chord too wide for one
 * hand, or hands crossing on neighbouring keys. Everything else stays put.
 */
import { chordsOf, type HandNote } from "./chords";
import { KEY, keyCentre } from "./geometry";
import type { Side } from "./kinematics";

/** What it costs to take a note from its own hand */
const MOVED = 1.6;
/** A finger the song has for a note is worth keeping, and so is its hand */
const MOVED_WITH_FINGER = 12;
/** One hand's comfortable width, in white keys */
const COMFORTABLE = 7.5;

/** This soon after playing (seconds), a hand hasn't moved away yet */
const JUST_NOW = 0.4;

interface Placed {
  key: number;
  end: number;
}
interface HandState {
  /** When and where (white keys) it last played */
  t: number;
  low: number;
  high: number;
  /** Notes it may still be holding */
  held: Placed[];
}
interface State {
  cost: number;
  hands: [HandState, HandState];
  path: { sides: Side[]; before: State["path"] } | null;
}

const fresh = (): HandState => ({ t: -9, low: NaN, high: NaN, held: [] });

/** How hard it is for a hand to get to these keys in time, and what it is then */
function reach(hand: HandState, t: number, keys: Placed[]): { cost: number; next: HandState } {
  const low = keys[0]!.key;
  const high = keys[keys.length - 1]!.key;
  // At worst it's rolled
  let cost = Math.min(8, Math.max(0, high - low - COMFORTABLE) * 6);
  if (hand.t > -9) {
    // Three or four keys are only a stretch; beyond that the arm has to move
    const away = Math.abs((low + high) / 2 - (hand.low + hand.high) / 2);
    const speed = (Math.max(0, away - 3.5) * KEY) / Math.max(0.05, t - hand.t);
    cost += Math.max(0, speed - 0.9) * 5;
  }
  // Notes out of reach are let go early
  const held = hand.held.filter((h) => {
    const width = Math.max(high, h.key) - Math.min(low, h.key);
    if (width <= COMFORTABLE + 1) return true;
    cost += Math.min(1, h.end - t);
    return false;
  });
  return { cost, next: { t, low, high, held: [...held, ...keys] } };
}

/** The cost of the hands being on the wrong side of each other, or very close */
function crowding(left: Placed[], right: Placed[]): number {
  let cost = 0;
  for (const l of left)
    for (const r of right) {
      const room = r.key - l.key;
      if (room <= 0) cost += 7;
      else if (room < 1) cost += 0.8;
    }
  return cost;
}

/** `notes` sorted by start, each with a hand */
export function shareNotes(notes: HandNote[]): Side[] {
  const sideOf = new Map<HandNote, Side>(notes.map((n) => [n, n.hand as Side]));
  // With one hand switched off there's nobody to share with
  if (new Set(sideOf.values()).size < 2) return notes.map((n) => sideOf.get(n)!);

  const chords = chordsOf(notes);
  let states: State[] = [{ cost: 0, hands: [fresh(), fresh()], path: null }];
  for (const { t, notes: chord } of chords) {
    const own = chord.map((n) => n.hand as Side);
    // As written, or parted anywhere: the lower notes left, the others right
    const options = [own];
    for (let k = 0; k <= chord.length; k++) {
      const parted = chord.map((_, i): Side => (i < k ? "left" : "right"));
      if (parted.some((s, i) => s !== own[i])) options.push(parted);
    }
    const next = new Map<string, State>();
    for (const s of states) {
      const before = s.hands.map((h) => ({
        ...h,
        held: h.held.filter((n) => n.end > t + 0.05),
      })) as State["hands"];
      for (const sides of options) {
        let cost = s.cost;
        chord.forEach((n, i) => {
          if (sides[i] !== own[i]) cost += n.finger ? MOVED_WITH_FINGER : MOVED;
        });
        const hands = [...before] as State["hands"];
        const now = (["left", "right"] as const).map((side, h) => {
          const keys = chord
            .filter((_, i) => sides[i] === side)
            .map((n) => ({ key: keyCentre(n.midi), end: n.end }));
          if (keys.length) {
            const r = reach(before[h]!, t, keys);
            cost += r.cost;
            hands[h] = r.next;
          }
          return keys;
        });
        cost += crowding(now[0]!, hands[1].held);
        cost += crowding(
          hands[0].held.filter((n) => !now[0]!.includes(n)),
          now[1]!
        );
        // Nor where the other hand has just been: it's still in the way
        for (const h of [0, 1] as const) {
          const other = before[1 - h]!;
          if (!now[h]!.length || now[1 - h]!.length || t - other.t > JUST_NOW) continue;
          const past = [other.low, other.high].map((key) => ({ key, end: t }));
          cost += (h === 0 ? crowding(now[0]!, past) : crowding(past, now[1]!)) * 0.4;
        }
        const id = hands.map((h) => `${h.t}:${Math.round(h.low)}:${h.held.length}`).join("|");
        const known = next.get(id);
        if (known && known.cost <= cost) continue;
        next.set(id, { cost, hands, path: { sides, before: s.path } });
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 24);
  }
  let step = states[0]!.path;
  for (let i = chords.length - 1; i >= 0 && step; i--, step = step.before) {
    const { sides } = step;
    chords[i]!.notes.forEach((n, j) => sideOf.set(n, sides[j]!));
  }
  return notes.map((n) => sideOf.get(n)!);
}
