/** Gives alphaTab the open song's score, and how it should look */
import { useAppStore } from "../../store/useAppStore";
import type { AppSettings } from "../../store/settings";
import { pitchColorsOnSheet, type SheetSurface } from "../../utils/pitchColors";

/** How the notes should be coloured on the sheet, or null for black */
export function sheetSurfaceFor(s: AppSettings): SheetSurface | null {
  if (!pitchColorsOnSheet(s.pitchColors)) return null;
  return s.theme === "dark" && !s.sheetMusicWhiteBackground ? "dark-inverted" : "light";
}

/** The scale of the pages: larger while note names sit on the noteheads, so they're legible */
export const pageScale = (s: Pick<AppSettings, "sheetNoteLabelMode">): number =>
  s.sheetNoteLabelMode !== "none" ? 1.2 : 0.9;

// Defense in depth: strip potential XSS vectors from MusicXML before passing it
// to alphaTab, which likely builds its SVG safely, but a future version might
// not. CDATA sections must stay: MusicXML uses them for text (tempo markings,
// lyrics), and alphaTab reads MusicXML as data, not HTML.
function sanitizeMusicXml(xml: string): string {
  return xml.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\bon\w+\s*=/gi, "data-removed=");
}

/** Loads the score, if there's one; reports one that can't be read instead of showing a blank sheet */
export function loadScore(
  api: { load(data: Uint8Array): boolean },
  doc: { musicXml?: string | null; mxlBuffer?: ArrayBuffer | null } | null
): void {
  const data = doc?.musicXml
    ? new TextEncoder().encode(sanitizeMusicXml(doc.musicXml))
    : // .mxl is zipped MusicXML, which alphaTab opens itself
      doc?.mxlBuffer && new Uint8Array(doc.mxlBuffer);
  if (data && !api.load(data))
    useAppStore.setState({
      loadError: "Couldn't display the sheet music: the app can't read this file's format.",
    });
}
