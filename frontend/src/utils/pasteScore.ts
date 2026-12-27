/**
 * Pasted text that is music: ABC notation or MusicXML. It becomes a file with
 * a name from the piece's own title, opened like an imported one.
 */
import { abcTunes } from "./abcTunes";

export type PastedScore = { text: string; fileName: string };

const clean = (title: string) =>
  title
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "")
    .trim()
    .slice(0, 120);

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

export function scoreFromText(raw: string): PastedScore | null {
  const text = raw.trim();
  if (!text) return null;
  if (/<score-(partwise|timewise)[\s>]/.test(text)) {
    const title =
      text.match(/<movement-title>([^<]*)<\/movement-title>/)?.[1] ??
      text.match(/<work-title>([^<]*)<\/work-title>/)?.[1] ??
      "";
    return { text, fileName: `${clean(decodeXml(title)) || "Pasted score"}.musicxml` };
  }
  // ABC: a key line (K:) and either a tune number (X:) or a title (T:)
  if (/^K:/m.test(text) && /^(X|T):/m.test(text)) {
    const title = text.match(/^T:(.*)$/m)?.[1] ?? "";
    return { text, fileName: `${clean(title) || "Pasted tune"}.abc` };
  }
  return null;
}

/**
 * The same for the "Paste music" box, where the text is meant to be music:
 * ABC there needs only its key line.
 */
export function scoreFromPasteBox(raw: string): PastedScore | null {
  const found = scoreFromText(raw);
  if (found) return found;
  const text = raw.trim();
  return /^K:/m.test(text) ? { text, fileName: "Pasted tune.abc" } : null;
}

/** What the "Paste music" box says about its text: what it is, or what it lacks */
export function describePasted(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const score = scoreFromPasteBox(text);
  if (score) {
    const dot = score.fileName.lastIndexOf(".");
    const kind = score.fileName.slice(dot) === ".abc" ? "ABC" : "MusicXML";
    const tunes = kind === "ABC" ? abcTunes(text).length : 1;
    return `${kind}: ${tunes > 1 ? `${tunes} tunes` : score.fileName.slice(0, dot)}`;
  }
  if (text.startsWith("<")) return "This isn't a MusicXML score.";
  if (/^[A-Z]:/m.test(text)) return "This ABC has no K: (key) line, such as K:G.";
  return "This doesn't look like ABC or MusicXML.";
}
