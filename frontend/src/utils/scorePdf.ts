/**
 * The sheet music as a PDF, made in the browser: drawn by alphaTab one system
 * at a time, large enough to print, and laid out on A4 pages. The score alone:
 * Print is for the sheet as it is on screen, with annotations.
 */
import { packGrey, PAGE, writePdf, type Picture, type Placed } from "./pdfFile";
import { sanitizeMusicXml } from "./sheetThumbnail";

/** In points: about 15 mm */
const MARGIN = 42;
/** What a line of music is laid out in: the wider, the smaller the notes on paper */
const LAYOUT_WIDTH = 1000;
const DOTS_PER_INCH = 300;
/** On a full page, the most that goes between two systems to reach the bottom */
const MOST_GAP = 40;

type Strip = { picture: Picture; width: number; height: number };

/** Systems onto pages, never cut in two; full pages reach down to the margin */
export function layPages(strips: Strip[]): Placed[][] {
  const width = PAGE.width - 2 * MARGIN;
  const room = PAGE.height - 2 * MARGIN;
  const pages: Placed[][] = [[]];
  let y = 0;
  const spread = (page: Placed[], used: number) => {
    // The title stays with the first system
    const gap = Math.min(MOST_GAP, (room - used) / Math.max(1, page.length - 1));
    page.forEach((p, i) => (p.y += gap * i));
  };
  for (const strip of strips) {
    // One taller than a page (an orchestra) shrinks to fit
    const scale = Math.min(width / strip.width, room / strip.height);
    const size = { width: strip.width * scale, height: strip.height * scale };
    if (y + size.height > room + 0.01 && pages[pages.length - 1]!.length) {
      spread(pages[pages.length - 1]!, y);
      pages.push([]);
      y = 0;
    }
    pages[pages.length - 1]!.push({
      picture: strip.picture,
      x: MARGIN + (width - size.width) / 2,
      y: MARGIN + y,
      ...size,
    });
    y += size.height;
  }
  return pages;
}

/** Black on white, a byte a pixel */
function greyOf(canvas: HTMLCanvasElement): Uint8Array {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < grey.length; i++) {
    const at = i * 4;
    const alpha = data[at + 3];
    if (!alpha) {
      grey[i] = 255;
      continue;
    }
    const shade = 0.3 * data[at]! + 0.59 * data[at + 1]! + 0.11 * data[at + 2]!;
    grey[i] = 255 - ((255 - shade) * alpha) / 255;
  }
  return grey;
}

export async function scoreToPdf(musicXml: string, title: string): Promise<Blob> {
  const { importer, rendering, Settings } = await import("@coderline/alphatab");
  // Its canvas draws with fonts the page already has; this one is in index.css
  await document.fonts.load("40px alphaTab");

  const dots = ((PAGE.width - 2 * MARGIN) / 72) * DOTS_PER_INCH;
  const settings = new Settings();
  settings.fillFromJson({
    core: { engine: "html5", enableLazyLoading: true, logLevel: 0 },
    display: {
      layoutMode: 0,
      // It makes the drawing larger once more for the screen
      scale: dots / LAYOUT_WIDTH / window.devicePixelRatio,
      stretchForce: 0.1,
      staveProfile: 0,
      resources: {
        smuflFontFamilyName: "alphaTab",
        barNumberColor: "#707070",
        // Darker than on screen, for paper: a second voice isn't grey
        secondaryGlyphColor: "#000000",
        staffLineColor: "#606060",
      },
    },
  } as never);
  const score = importer.ScoreLoader.loadScoreFromBytes(
    new TextEncoder().encode(sanitizeMusicXml(musicXml)),
    settings
  );

  const renderer = new rendering.ScoreRenderer(settings);
  try {
    let failed: Error | null = null;
    renderer.error.on((e) => (failed = e));
    const laidOut: string[] = [];
    renderer.partialLayoutFinished.on((part) => laidOut.push(part.id));
    let canvas: HTMLCanvasElement | null = null;
    renderer.partialRenderFinished.on((part) => {
      canvas = part.renderResult as HTMLCanvasElement | null;
    });
    renderer.width = dots / window.devicePixelRatio;
    renderer.renderScore(
      score,
      score.tracks.map((track) => track.index)
    );

    // One system at a time: the app stays alive, and an iPad has little room for canvases
    const strips: Strip[] = [];
    for (const id of laidOut) {
      canvas = null;
      renderer.renderResult(id);
      if (failed) throw failed;
      const drawn = canvas as HTMLCanvasElement | null;
      if (!drawn?.width || !drawn.height) continue;
      const { width, height } = drawn;
      const grey = greyOf(drawn);
      drawn.width = drawn.height = 0;
      strips.push({
        picture: { width, height, data: await packGrey(grey, width, height) },
        width,
        height,
      });
      await new Promise((done) => setTimeout(done));
    }
    if (failed) throw failed;
    if (!strips.length) throw new Error("There's nothing to draw in this sheet music.");
    return writePdf(layPages(strips), title);
  } finally {
    renderer.destroy();
  }
}
