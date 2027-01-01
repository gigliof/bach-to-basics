/**
 * A MusicXML score in another key. Only what depends on the key is written
 * again, in place: everything else in the file stays exactly as it was.
 *
 * Every note moves as far round the circle of fifths as its key does. So it
 * keeps its place in the scale, and accidentals are needed where they were.
 */
import { transposeKeySignature } from "./sheetTranspose";
import type { Step } from "./scoreXml";

/** The steps by fifths; F is -1, C is 0 and each sharp adds 7 */
const FIFTHS = "FCGDAEB";
const SCALE = "CDEFGAB";
const SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const ACCIDENTALS: Record<string, number> = {
  "flat-flat": -2,
  "double-flat": -2,
  "natural-flat": -1,
  flat: -1,
  natural: 0,
  sharp: 1,
  "natural-sharp": 1,
  "double-sharp": 2,
  "sharp-sharp": 2,
};
const accidentalOf = (alter: number) =>
  ["flat-flat", "flat", "natural", "sharp", "double-sharp"][alter + 2];

interface Spelling {
  step: Step;
  alter: number;
}

/** `fifths` further round the circle, with at most `most` sharps or flats */
function move({ step, alter }: Spelling, fifths: number, most = 2): Spelling {
  // (a quarter tone goes along)
  const whole = Math.round(alter);
  let at = FIFTHS.indexOf(step) + 7 * whole + fifths;
  while (Math.floor(at / 7) > most) at -= 12;
  while (Math.floor(at / 7) < -most) at += 12;
  const sharps = Math.floor(at / 7);
  return { step: FIFTHS[at - 7 * sharps] as Step, alter: sharps + alter - whole };
}

const inside = (xml: string, tag: string) =>
  new RegExp(`<${tag}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</${tag}>`).exec(xml)?.[1];

function moveNote(note: string, fifths: number, semitones: number): string {
  const pitch = /<pitch>([\s\S]*?)<\/pitch>/.exec(note)?.[1];
  const step = pitch && inside(pitch, "step");
  if (!step || !(step in SEMITONES)) return note;
  const from = { step: step as Step, alter: Number(inside(pitch, "alter") ?? 0) };
  const to = move(from, fifths);
  const height = Number(inside(pitch, "octave")) * 12 + SEMITONES[from.step] + from.alter;
  const octave = Math.round((height + semitones - SEMITONES[to.step] - to.alter) / 12);
  return note
    .replace(/(<step>)[^<]*/, `$1${to.step}`)
    .replace(/\s*<alter>[^<]*<\/alter>/, "")
    .replace(/(\s*)(<octave>)[^<]*/, (_, space: string, tag: string) =>
      to.alter
        ? `${space}<alter>${to.alter}</alter>${space}${tag}${octave}`
        : `${space}${tag}${octave}`
    )
    .replace(/(<accidental(?:\s[^>]*)?>)\s*([^<]*?)\s*(?=<)/, (all, tag: string, name: string) =>
      name in ACCIDENTALS && Number.isInteger(to.alter) ? tag + accidentalOf(to.alter) : all
    )
    .replace(
      /(<accidental-mark(?:\s[^>]*)?>)\s*([^<]*?)\s*(?=<)/g,
      (all, tag: string, name: string) => {
        if (!(name in ACCIDENTALS)) return all;
        // On an ornament: about the note above, or the one below
        const by = /placement="below"/.test(tag) || /<mordent/.test(note) ? 6 : 1;
        const other = SCALE[(SCALE.indexOf(from.step) + by) % 7] as Step;
        return tag + accidentalOf(move({ step: other, alter: ACCIDENTALS[name]! }, fifths).alter);
      }
    );
}

/** A chord's name over the staff: its root and its bass */
const moveChord = (harmony: string, fifths: number) =>
  harmony.replace(
    /(<(root|bass)-step(?:\s[^>]*)?>)\s*([A-G])\s*(<\/\2-step>)(?:(\s*<\2-alter(?:\s[^>]*)?>)([^<]*)<\/\2-alter>)?/g,
    (_, open: string, which: string, step: Step, close: string, tag: string, alter: string) => {
      const to = move({ step, alter: Number(alter ?? 0) }, fifths, 1);
      const altered = to.alter ? `${tag ?? `<${which}-alter>`}${to.alter}</${which}-alter>` : "";
      return open + to.step + close + altered;
    }
  );

/** Parts without a key are in C: in another key they need one */
function withKeys(xml: string): string {
  const keyed = new Set<string>();
  let part = "";
  for (const [tag, id] of xml.matchAll(/<part\s[^>]*?id="([^"]*)"[^>]*>|<key[\s>]/g))
    if (id !== undefined) part = id;
    else if (tag) keyed.add(part);
  return xml.replace(
    /(<part\s[^>]*?id="([^"]*)"[^>]*>\s*(?:<measure[^>]*>)?)(\s*(?:<print[^>]*\/>\s*)?<attributes>\s*(?:<divisions>[^<]*<\/divisions>)?)?/g,
    (all, start: string, id: string, attributes?: string) => {
      if (keyed.has(id)) return all;
      keyed.add(id);
      const key = "<key><fifths>0</fifths></key>";
      return attributes ? all + key : `${start}<attributes>${key}</attributes>`;
    }
  );
}

export function transposeMusicXml(xml: string, semitones: number, useFlats: boolean): string {
  if (!semitones) return xml;
  /** How far each staff's key moved, by part and staff ("" for them all) */
  const moved = new Map<string, number>();
  /** Parts of drums aren't in a key */
  const drums = new Set<string>();
  let part = "";
  const fifthsAt = (staff: string) =>
    moved.get(`${part}/${staff}`) ??
    moved.get(`${part}/`) ??
    transposeKeySignature(0, semitones, useFlats);

  return withKeys(xml).replace(
    /<part\s[^>]*>|<(key|note|harmony|clef)(?=[\s>])[\s\S]*?<\/\1>/g,
    (all, tag?: string) => {
      if (!tag) {
        part = /id="([^"]*)"/.exec(all)?.[1] ?? "";
        return all;
      }
      if (tag === "clef" && inside(all, "sign") === "percussion") drums.add(part);
      if (tag === "clef" || drums.has(part)) return all;
      if (tag === "note") return moveNote(all, fifthsAt(inside(all, "staff") ?? "1"), semitones);
      if (tag === "harmony") return moveChord(all, fifthsAt(inside(all, "staff") ?? "1"));

      const written = inside(all, "fifths");
      if (written === undefined) return all;
      const fifths = transposeKeySignature(Number(written), semitones, useFlats);
      const staff = /^<key\s[^>]*?number="(\d+)"/.exec(all)?.[1] ?? "";
      if (!staff)
        for (const at of [...moved.keys()]) if (at.startsWith(`${part}/`)) moved.delete(at);
      moved.set(`${part}/${staff}`, fifths - Number(written));
      return all
        .replace(/\s*<cancel(?:\s[^>]*)?>[^<]*<\/cancel>/, "")
        .replace(/(<fifths>)[^<]*/, `$1${fifths}`);
    }
  );
}
