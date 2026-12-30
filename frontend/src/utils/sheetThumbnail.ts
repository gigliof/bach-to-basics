/**
 * A small picture of a song's sheet music for its Library card: the first
 * system, drawn by alphaTab off-screen and kept as SVG markup.
 *
 * Black on transparent, like the sheet itself: the card inverts it in dark
 * mode the same way the sheet view does. The music glyphs are text in
 * alphaTab's Bravura font; index.css declares that font for the cards too, so
 * they draw even before the sheet view has loaded alphaTab.
 */
import { appFile } from "./site";
import type { MusicDocument } from "@bach-to-basics/shared";

const RENDER_WIDTH = 520;
const TIMEOUT_MS = 10_000;

export function sanitizeMusicXml(xml: string): string {
  return xml.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\bon\w+\s*=/gi, "data-removed=");
}

/** The area the drawing covers, with a little margin */
export type Box = { x: number; y: number; width: number; height: number };

/** Lighter markup (coordinates to one decimal), cropped to `box` by a viewBox
 * so it scales to the card's width */
export function compactSvg(svg: string, box: Box): string {
  const pad = 2;
  const view = [box.x - pad, box.y - pad, box.width + 2 * pad, box.height + 2 * pad]
    .map((n) => Math.round(n))
    .join(" ");
  return svg
    .replace(/(\d+\.\d)\d+/g, "$1")
    .replace(/\swidth="[^"]*"\sheight="[^"]*"/, ` viewBox="${view}"`)
    .replace(/\sclass="at-surface-svg"/, "");
}

/**
 * The first system of the song's sheet music, or null when it has none
 * (a MIDI or audio import before its sheet music is made) or alphaTab can't
 * draw it.
 */
export async function renderSheetThumbnail(
  doc: Pick<MusicDocument, "musicXml" | "mxlBuffer">
): Promise<string | null> {
  const data = doc.musicXml
    ? new TextEncoder().encode(sanitizeMusicXml(doc.musicXml))
    : doc.mxlBuffer
      ? new Uint8Array(doc.mxlBuffer)
      : null;
  if (!data) return null;

  const { AlphaTabApi } = await import("@coderline/alphatab");
  // Off-screen but laid out (alphaTab measures its host)
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${RENDER_WIDTH}px`,
    pointerEvents: "none",
  });
  document.body.appendChild(host);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let api: any = null;
  try {
    api = new AlphaTabApi(host, {
      core: {
        engine: "svg",
        enableLazyLoading: false,
        logLevel: 0,
        fontDirectory: appFile("font/"),
      },
      // The first four bars: big enough to read on a card
      display: { layoutMode: 0, scale: 0.8, stretchForce: 0.1, staveProfile: 0, barCount: 4 },
      player: { playerMode: 0 },
    } as never);
    const rendered = new Promise<void>((resolve, reject) => {
      api.renderFinished.on(() => resolve());
      api.error.on((e: unknown) => reject(e));
      setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
    });
    if (!api.load(data)) return null;
    await rendered;
    // The page is drawn in pieces: the title block, then one per system.
    // The first piece with music glyphs (class "at") is the first system.
    const system = [...host.querySelectorAll("svg")].find((svg) => svg.querySelector(".at"));
    if (!system) return null;
    // Cropped sideways to what's drawn (alphaTab leaves the rest of the line
    // empty); the system's own height, since the music font's text boxes
    // make the drawing's measured height far taller than what shows
    const { x, width } = system.getBBox();
    const height = system.getBoundingClientRect().height;
    if (!width || !height) return null;
    return compactSvg(system.outerHTML, { x, y: 0, width, height });
  } catch {
    return null;
  } finally {
    try {
      api?.destroy();
    } catch {
      /* already gone */
    }
    host.remove();
  }
}
