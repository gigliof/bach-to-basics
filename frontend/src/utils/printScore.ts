/**
 * Print the sheet music as it is on screen, with your annotations (pen,
 * highlighter, stamps, text, note names): no server and no LilyPond needed.
 *
 * alphaTab draws the page as one block per system, placed by absolute
 * position, so the browser would cut systems in half at page breaks. This
 * builds a print-only copy instead: one block per system that never breaks,
 * each holding that system and the overlays clipped to it, always in light
 * colours, scaled to the page width. The app hides everything else in print.
 */
import { useScoreFix } from "../store/scoreFix";
import { useAppStore } from "../store/useAppStore";

/** A4 or Letter width at 96 dpi, less the page margins */
const PRINT_WIDTH = 700;
const RENDER_TIMEOUT_MS = 10_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the sheet view has drawn the score and stopped drawing */
async function sheetRendered(): Promise<HTMLElement | null> {
  const start = Date.now();
  let last = -1;
  let steady = 0;
  while (Date.now() - start < RENDER_TIMEOUT_MS) {
    const count = document.querySelectorAll("[data-sheet-host] .at-surface > div svg").length;
    if (count > 0 && count === last) steady++;
    else steady = 0;
    if (steady >= 2) return document.querySelector<HTMLElement>("[data-sheet-surface]");
    last = count;
    await sleep(250);
  }
  return null;
}

/** The print-only copy of the sheet surface */
export function buildPrintCopy(surface: HTMLElement): HTMLElement {
  const root = document.createElement("div");
  root.id = "print-root";
  // Light colours whatever the theme: the CSS variables resolve from here
  root.setAttribute("data-theme", "light");
  const sr = surface.getBoundingClientRect();
  root.style.zoom = String(Math.min(1, PRINT_WIDTH / sr.width));

  const host = surface.querySelector<HTMLElement>("[data-sheet-host]");
  const overlays = [...surface.children].filter((c) => c !== host);
  const systems = [...(host?.querySelectorAll<HTMLElement>(".at-surface > div") ?? [])].filter(
    (d) => d.querySelector("svg")
  );

  for (const system of systems) {
    const r = system.getBoundingClientRect();
    const top = r.top - sr.top;
    const block = document.createElement("div");
    block.className = "print-system";
    Object.assign(block.style, {
      position: "relative",
      width: `${sr.width}px`,
      height: `${r.height}px`,
      overflow: "hidden",
    });
    // The whole surface's coordinates, shifted up to this system
    const inner = document.createElement("div");
    inner.className = "at-surface at"; // alphaTab's music-font rule
    Object.assign(inner.style, {
      position: "absolute",
      left: "0",
      top: `${-top}px`,
      width: `${sr.width}px`,
      height: `${sr.height}px`,
    });
    const copy = system.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, {
      position: "absolute",
      left: `${r.left - sr.left}px`,
      top: `${top}px`,
    });
    inner.appendChild(copy);
    for (const o of overlays) inner.appendChild(o.cloneNode(true));
    // Buttons and tools on the sheet aren't part of the page
    inner.querySelectorAll("[data-sheet-control]").forEach((e) => e.remove());
    block.appendChild(inner);
    root.appendChild(block);
  }
  return root;
}

/** Print the open song's sheet music (switching to the Sheet view meanwhile) */
export async function printScore(): Promise<void> {
  const store = useAppStore.getState();
  const doc = store.document;
  if (!doc) return;
  const previousLayout = store.settings.layoutMode;
  if (previousLayout !== "sheet") store.updateSettings({ layoutMode: "sheet" });
  const wasDrawing = store.inkMode;
  if (wasDrawing) store.setInkMode(false);
  useScoreFix.getState().setFixing(false);

  const surface = await sheetRendered();
  const restore = () => {
    if (previousLayout !== "sheet")
      useAppStore.getState().updateSettings({ layoutMode: previousLayout });
  };
  if (!surface) {
    restore();
    useAppStore.setState({ loadError: "Couldn't print: the sheet music didn't finish drawing." });
    return;
  }

  const root = buildPrintCopy(surface);
  document.body.appendChild(root);
  document.documentElement.classList.add("printing-score");
  // The title is the PDF's file name when printing to PDF
  const title = document.title;
  document.title = doc.title;
  const cleanup = () => {
    window.removeEventListener("afterprint", cleanup);
    root.remove();
    document.documentElement.classList.remove("printing-score");
    document.title = title;
    restore();
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}
