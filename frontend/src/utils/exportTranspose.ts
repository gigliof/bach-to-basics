/**
 * Exports in the key the song is played in when Transpose is on.
 *
 * MIDI is transposed byte for byte, so everything else in the file (tempo,
 * pedal, track names, lyrics) is kept exactly as it was.
 */
import { transposeKeyName, transposeKeySignature } from "./sheetTranspose";

const PERCUSSION_CHANNEL = 9;

/**
 * A copy of a Standard MIDI File with every note moved by `semitones` (notes
 * pushed past 0-127 stay at the edge) and each key signature moved to match.
 * The drum channel is left alone. Returns the input unchanged for 0.
 */
export function transposeMidiFile(
  data: ArrayBuffer | Uint8Array,
  semitones: number,
  useFlats: boolean
): Uint8Array {
  const out = new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data));
  if (semitones === 0) return out;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const tag = (at: number) => String.fromCharCode(...out.subarray(at, at + 4));

  let pos = 0;
  while (pos + 8 <= out.length) {
    const length = view.getUint32(pos + 4);
    const start = pos + 8;
    const end = Math.min(out.length, start + length);
    if (tag(pos) === "MTrk") transposeTrack(out, start, end, semitones, useFlats);
    pos = end;
  }
  return out;
}

function transposeTrack(
  bytes: Uint8Array,
  start: number,
  end: number,
  semitones: number,
  useFlats: boolean
) {
  let p = start;
  let status = 0;
  const readVarInt = () => {
    let value = 0;
    for (let i = 0; i < 4 && p < end; i++) {
      const b = bytes[p++]!;
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return value;
  };

  while (p < end) {
    readVarInt(); // delta time
    if (p >= end) break;
    const first = bytes[p]!;
    if (first & 0x80) {
      p++;
      if (first === 0xff) {
        // Meta event: type, length, data
        const type = bytes[p++];
        const len = readVarInt();
        if (type === 0x59 && len >= 2 && p + 1 < end) {
          const sf = (bytes[p]! << 24) >> 24; // signed: sharps > 0, flats < 0
          bytes[p] = transposeKeySignature(sf, semitones, useFlats) & 0xff;
        }
        p += len;
        continue;
      }
      if (first === 0xf0 || first === 0xf7) {
        p += readVarInt(); // SysEx
        continue;
      }
      status = first;
    }
    // Channel message (with this or a running status)
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const dataLength = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
    const isNote = kind === 0x80 || kind === 0x90 || kind === 0xa0;
    if (isNote && channel !== PERCUSSION_CHANNEL && p < end) {
      bytes[p] = Math.max(0, Math.min(127, bytes[p]! + semitones));
    }
    p += dataLength;
  }
}

/**
 * What to add to an exported file's name when it is transposed, e.g.
 * " (A major)", or " (+2)" when the song's key isn't known. Empty at 0.
 */
export function transposedFileSuffix(
  keySignature: { key: string; scale: "major" | "minor" } | null | undefined,
  semitones: number,
  useFlats: boolean
): string {
  if (semitones === 0) return "";
  if (keySignature)
    return ` (${transposeKeyName(keySignature.key, keySignature.scale, semitones, useFlats)} ${keySignature.scale})`;
  return ` (${semitones > 0 ? "+" : ""}${semitones})`;
}
