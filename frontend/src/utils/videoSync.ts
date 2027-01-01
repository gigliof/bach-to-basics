/**
 * A YouTube video of someone playing the piece, matched to the score: when each
 * bar starts in the video, tapped by you while it plays. Between two taps the
 * music goes on evenly; after the last one, at the pace of the bars tapped.
 */
import { computeMeasureSeconds, type MusicDocument } from "@bach-to-basics/shared";
import { playOrder } from "./scoreXml";

export interface SongVideo {
  /** YouTube's id of the video */
  id: string;
  /** When each bar starts, in seconds of the video, from the first bar on */
  taps: number[];
  /** The sheet runs this many seconds ahead of the taps (negative: behind) */
  offset: number;
  /** The app's piano plays too */
  piano: boolean;
}

export const newVideo = (id: string): SongVideo => ({ id, taps: [], offset: 0, piano: false });

const ID = /^[\w-]{11}$/;

/** The video in a YouTube link (or its bare id); null: it isn't one */
export function videoIdFrom(text: string): string | null {
  const link = text.trim();
  if (ID.test(link)) return link;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const path = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;
  if (host === "youtu.be") id = path[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com")
    id = ["embed", "shorts", "live", "v"].includes(path[0]!) ? path[1] : url.searchParams.get("v");
  return id && ID.test(id) ? id : null;
}

export interface PlayedBar {
  /** In seconds of the piece */
  start: number;
  /** "Bar 5", or "Bar 5 again" in a repeat */
  label: string;
  /** Which bar of the score it is, from 0 */
  bar: number;
}

/** The bars in the order they're played, repeats included */
export function playedBars(doc: MusicDocument): PlayedBar[] {
  const starts = computeMeasureSeconds(
    doc.timeSignatures,
    doc.tempoMap,
    doc.ppq,
    doc.totalDuration
  ).filter((s) => s < doc.totalDuration - 0.01);
  // The score knows the repeats. A MIDI file may have none, or be another
  // version: then its bars are only counted
  const order = doc.musicXml ? playOrder(doc.musicXml) : [];
  const known = order.length === starts.length;
  const seen = new Set<number>();
  return starts.map((start, i) => {
    const bar = known ? order[i]! : i;
    const again = seen.has(bar);
    seen.add(bar);
    return { start, label: `Bar ${bar + 1}${again ? " again" : ""}`, bar };
  });
}

/** Closer than this, it's a slip of the finger */
const MIN_BAR_SECONDS = 0.15;

/** One more bar at `time`. After going back in the video, it replaces the bars tapped from there on */
export function addTap(taps: number[], time: number): number[] {
  const before = taps.filter((t) => t < time);
  const last = before[before.length - 1];
  if (last !== undefined && time - last < MIN_BAR_SECONDS) return taps;
  return [...before, time];
}

export interface VideoMap {
  /** Seconds of the piece at a time of the video; negative before it starts */
  toPiece: (video: number) => number;
  toVideo: (piece: number) => number;
}

/** From `from` to `to`, evenly between each pair of points and at `pace` outside them */
function along(from: number[], to: number[], pace: number, x: number): number {
  const last = from.length - 1;
  if (x <= from[0]!) return to[0]! + (x - from[0]!) * pace;
  if (x >= from[last]!) return to[last]! + (x - from[last]!) * pace;
  const next = from.findIndex((f) => f > x);
  const part = (x - from[next - 1]!) / (from[next]! - from[next - 1]!);
  return to[next - 1]! + part * (to[next]! - to[next - 1]!);
}

/**
 * null: no bar has been tapped yet. Bars starting together with the next one
 * aren't in the video (a repeat not taken): it jumps over them.
 */
export function videoMap(bars: PlayedBar[], { taps, offset }: SongVideo): VideoMap | null {
  const n = Math.min(bars.length, taps.length);
  if (n === 0) return null;
  const piece = bars.slice(0, n).map((b) => b.start);
  const video = taps.slice(0, n);
  // Seconds of the piece in one of the video
  let played = 0;
  for (let i = 1; i < n; i++) if (video[i]! > video[i - 1]!) played += piece[i]! - piece[i - 1]!;
  const pace = played ? played / (video[n - 1]! - video[0]!) : 1;
  return {
    toPiece: (t) => along(video, piece, pace, t + offset),
    toVideo: (s) => Math.max(0, along(piece, video, 1 / pace, s) - offset),
  };
}
