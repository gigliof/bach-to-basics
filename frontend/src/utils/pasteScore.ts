/**
 * Pasted text that is music: ABC notation or MusicXML. It becomes a file with
 * a name from the piece's own title, opened like an imported one.
 */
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
