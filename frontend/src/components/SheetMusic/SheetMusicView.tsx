import { appFile } from "../../utils/site";
import { useCallback, useEffect, useRef, useState } from "react";
import bus from "../../engine/EventBus";
import { useAppState, useAppStore } from "../../store/useAppStore";
import { syncEngine } from "../../engine/SyncEngine";
import { SheetNoteLabels } from "./SheetNoteLabels";
import { SheetChordLabels } from "./SheetChordLabels";
import { SheetHoverPreview } from "./SheetHoverPreview";
import { SheetPencilTools } from "./SheetPencilTools";
import { SheetFix } from "./SheetFix";
import { SheetMemory } from "./SheetMemory";
import { SheetPages } from "./SheetPages";
import { SheetReview } from "./SheetReview";
import { collectStaves, type StaffBox } from "../../utils/sheetStaves";
import { SheetMissing } from "./SheetMissing";
import { SheetInk } from "./SheetInk";
import { collectBarBoxes, secondsToAtTick, type SheetBarBox } from "../../utils/sheetEditing";
import {
  collectChordLayout,
  collectNoteBoxes,
  findHoveredNote,
  type ChordLayout,
  type SheetNoteBox,
} from "../../utils/sheetNoteLabels";
import { collectLines, type SheetLine } from "../../utils/sheetPages";
import { useScoreFix } from "../../store/scoreFix";
import type * as AlphaTab from "@coderline/alphatab";
import { pitchColorsOnSheet, type SheetSurface } from "../../utils/pitchColors";
import { applySheetPitchColors } from "../../utils/sheetPitchColors";
import { applySheetTranspose } from "../../utils/sheetTranspose";
import type { AppSettings } from "../../store/useAppStore";

/** How the notes should be coloured on the sheet, or null for black */
function sheetSurfaceFor(s: AppSettings): SheetSurface | null {
  if (!pitchColorsOnSheet(s.pitchColors)) return null;
  return s.theme === "dark" && !s.sheetMusicWhiteBackground ? "dark-inverted" : "light";
}

/** A new score may be drawn again within this time, to fit its place */
const ARRIVAL_MS = 1000;

// T3-1: Defense-in-depth: strip potential XSS vectors from MusicXML before
// passing to AlphaTab.  AlphaTab likely renders SVG programmatically (safe),
// but this prevents exploitation if a future version changes that behavior.
// NOTE: CDATA sections are valid XML used by MusicXML for text content (tempo
// markings, lyrics, etc.) - they must NOT be stripped or AlphaTab receives
// malformed XML. AlphaTab processes MusicXML as data, not HTML, so CDATA
// poses no XSS risk here.
/** Page-mode scale: a little larger while note names sit on the noteheads, so they're legible. */
const PAGE_SCALE = 0.9;
/**
 * Both view (horizontal strip): the base scale, and the range the score may be
 * fitted into so it fills its band without being cut off, and the share of the
 * band's height it takes.
 */
const STRIP_SCALE = 0.62;
const STRIP_SCALE_MIN = 0.4;
const STRIP_SCALE_MAX = 1.4;
const STRIP_SHARE = 0.94;
/** The room the chord names take above the score there (SheetChordLabels) */
const CHORD_NAMES_HEIGHT = 16;
const PAGE_SCALE_WITH_LABELS = 1.2;
function pageScale(s: { sheetNoteLabelMode: string }): number {
  return s.sheetNoteLabelMode !== "none" ? PAGE_SCALE_WITH_LABELS : PAGE_SCALE;
}

function sanitizeMusicXml(xml: string): string {
  return xml.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\bon\w+\s*=/gi, "data-removed=");
}

/** Load score data into alphaTab; report data it can't read instead of showing a blank sheet. */
function loadScore(api: { load(data: Uint8Array): boolean }, data: Uint8Array) {
  if (!api.load(data)) {
    useAppStore.setState({
      loadError: "Couldn't display the sheet music: the app can't read this file's format.",
    });
  }
}

export function SheetMusicView() {
  const scrollRef = useRef<HTMLDivElement>(null); // outer overflow-auto container
  const containerRef = useRef<HTMLDivElement>(null); // inner AlphaTab host
  const surfaceRef = useRef<HTMLDivElement>(null); // wrapper: score + overlays
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiRef = useRef<any>(null);
  const alphaTabRef = useRef<typeof AlphaTab | null>(null);
  // The pitch-colour surface the current score was coloured for
  const pitchSurfaceRef = useRef<SheetSurface | null>(null);
  // The transposition the score on screen is drawn in ("semitones:flats")
  const sheetKeyRef = useRef("0:false");
  const playerReady = useRef(false); // true once soundFont is loaded
  const scoreLoaded = useRef(false); // true once score SVG is rendered
  const lastScrollTop = useRef(-1);
  const lastScrollMs = useRef(0);
  // Horizontal "all" mode: a rAF lerp loop slides scrollLeft toward this target
  // every frame for continuous, buttery score-following (instead of stepped
  // bar-to-bar jumps). onTick updates the target; the loop animates toward it.
  const scrollTargetRef = useRef(0);
  const rafScrollId = useRef<number | null>(null);
  // Notehead positions from the last render, for the note-name overlay
  const [noteBoxes, setNoteBoxes] = useState<SheetNoteBox[]>([]);
  // The score alphaTab has, and the one those positions are of
  const loadedXml = useRef<string | null>(null);
  const [boxesXml, setBoxesXml] = useState<string | null>(null);
  const [staves, setStaves] = useState<StaffBox[]>([]);
  const [chordLayout, setChordLayout] = useState<ChordLayout | null>(null);
  const [barBoxes, setBarBoxes] = useState<SheetBarBox[]>([]);
  const [lines, setLines] = useState<SheetLine[]>([]);
  // A page at a time (SheetPages), which does its own following
  const pagedRef = useRef(false);
  const [paged, setPaged] = useState(false);
  const onPaged = useCallback((on: boolean) => {
    pagedRef.current = on;
    lastScrollTop.current = -1000;
    setPaged(on);
  }, []);
  // While the Pencil's finger picker is open, the hover bubble would cover it
  const [pickerOpen, setPickerOpen] = useState(false);

  // ── AlphaTab init (runs once on mount) ──────────────────────────────────
  useEffect(() => {
    if (!containerRef.current) return;
    let cleanupBus: (() => void) | null = null;
    let cleanupFit: (() => void) | null = null;

    // alphaTab creates its beat cursor as a 3 x 1 px sliver in the sheet's
    // top-left corner and only moves it once its player is ready, so until
    // then a small purple dash sat under the logo. Hide both cursors while the
    // beat cursor still has that initial size (scale 0.01).
    const host = containerRef.current;
    host.setAttribute("data-cursor-unplaced", "");
    const cursorWatch = new MutationObserver(() => {
      const beat = host.querySelector<HTMLElement>(".at-cursor-beat");
      const unplaced = !beat || /scale\(0\.01, 0\.01\)/.test(beat.style.transform);
      host.toggleAttribute("data-cursor-unplaced", unplaced);
    });
    cursorWatch.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style"],
    });

    void import("@coderline/alphatab").then((alphaTab) => {
      if (!containerRef.current) return;
      const { AlphaTabApi } = alphaTab;
      alphaTabRef.current = alphaTab;

      // In the "all" view the sheet sits in a full-width band at the top and
      // renders as a single horizontal strip (layoutMode 1) that scrolls
      // left->right following playback. The dedicated "Sheet" mode keeps page
      // mode (vertical, multi-line) which is better for reading a full score.
      // SheetMusicView mounts fresh per layout mode (not a singleton), so reading
      // the mode once at init is safe for this instance's lifetime.
      const horizontal = useAppStore.getState().settings.layoutMode === "all";

      const api = new AlphaTabApi(containerRef.current, {
        // fontDirectory matches where the alphaTab Vite plugin emits Bravura.
        // includeNoteBounds: exact notehead positions, used by the note-name overlay
        core: {
          engine: "svg",
          enableLazyLoading: false,
          logLevel: 0,
          fontDirectory: appFile("font/"),
          includeNoteBounds: true,
        },
        display: {
          layoutMode: horizontal ? 1 : 0, // 1 = horizontal strip, 0 = page (vertical)
          // Smaller scale in the horizontal "all" band so the full grand staff
          // (both clefs) fits the short band height without the bass clef being
          // clipped. Page mode keeps the larger, more readable 0.9.
          scale: horizontal ? STRIP_SCALE : pageScale(useAppStore.getState().settings),
          // stretchForce 0 = notes keep their natural rhythmic proportions (like
          // a printed score).  A very small value (0.1) avoids a ragged right
          // edge on the last system without visibly compressing the spacing.
          stretchForce: 0.1,
          staveProfile: 0,
          // Grey, not alphaTab's strong red (cyan once the dark theme inverts it)
          resources: { barNumberColor: "#707070" },
        },
        player: {
          // A player is required for cursor/highlight rendering, but all audio
          // comes from our AudioEngine. EnabledExternalMedia (4) gives alphaTab a
          // sequencer with no synthesizer, no sound font and no AudioContext -
          // its synth mode kept a muted AudioContext running all the time, which
          // drained tablet batteries. We drive the cursor via tickPosition.
          playerMode: 4,
          enableCursor: true,
          enableUserInteraction: true,
          scrollMode: 0, // we drive scrolling ourselves
        },
      });

      apiRef.current = api;

      // ── Both view: fit the score strip to its band, in the middle of it. A tall
      //    score (8va lines, ledger lines, big chords) is shrunk so it's never
      //    cut off, a short one enlarged. Re-checked on resize and after every
      //    render; a 5% dead band avoids a render loop.
      //    One at a time: a second one in the same frame would measure the drawing
      //    from before the first, and the two would redraw the score for ever.
      let fitFrame = 0;
      let refitting = false; // drawn again at another size, not finished yet
      const fitSoon = () => {
        cancelAnimationFrame(fitFrame);
        fitFrame = requestAnimationFrame(fitStripToBand);
      };
      const fitStripToBand = () => {
        if (!horizontal || refitting || apiRef.current !== api) return;
        const band = scrollRef.current;
        const surface = surfaceRef.current;
        const current = Number(api.settings?.display?.scale ?? STRIP_SCALE);
        // The line of music itself: alphaTab leaves room around it
        const line = api.boundsLookup?.staffSystems?.[0]?.realBounds;
        if (!band || !surface || !(line && line.h > 0)) return;
        const { sheetChordNames } = useAppStore.getState().settings;
        const above = sheetChordNames ? CHORD_NAMES_HEIGHT : 0;
        const available = band.clientHeight - 16 - above; // 16: wrapper's vertical padding
        // (`top`, as a transform would take the docked toolbars along)
        surface.style.top = `${Math.round(above + available / 2 - line.y - line.h / 2)}px`;
        const fill = (available * STRIP_SHARE * current) / line.h;
        const target = Math.max(STRIP_SCALE_MIN, Math.min(STRIP_SCALE_MAX, fill));
        if (Math.abs(target - current) / current < 0.05) return;
        api.settings.display.scale = target;
        refitting = true;
        api.updateSettings();
        api.render();
      };
      if (horizontal && scrollRef.current) {
        const ro = new ResizeObserver(fitSoon);
        ro.observe(scrollRef.current);
        const stopWatching = useAppStore.subscribe((s, before) => {
          if (s.settings.sheetChordNames !== before.settings.sheetChordNames) fitSoon();
        });
        cleanupFit = () => {
          cancelAnimationFrame(fitFrame);
          ro.disconnect();
          stopWatching();
        };
      }

      // ── Mute AlphaTab AFTER soundFont finishes loading ───────────────────
      try {
        api.playerReady.on(() => {
          playerReady.current = true;
          api.masterVolume = 0;
        });
      } catch {
        /* ignore */
      }

      // ── A score just drawn opens where the music is ──────────────────────
      let shownSong: string | null = null;
      let arriving = false; // it's being drawn for the first time, maybe more than once
      let arrivalTimer: ReturnType<typeof setTimeout> | undefined;
      const goToPausedPlace = () => {
        const seconds = syncEngine.state.currentSeconds;
        const { status, reviewOpen } = useAppStore.getState();
        if (seconds <= 0 || status === "playing") return;
        // A note was fixed: the sheet stays where it's being worked on.
        // A test's review goes to the bars that went worst (SheetReview).
        moveTo(seconds, arriving && !reviewOpen);
      };

      // ── Mark score as rendered so cursor/scroll can activate ─────────────
      try {
        api.scoreLoaded.on((score) => {
          scoreLoaded.current = true;
          const song = useAppStore.getState().document?.id ?? null;
          arriving = song !== shownSong || !useScoreFix.getState().fixing;
          shownSong = song;
          // Transposition and pitch colours go on the model before alphaTab draws it
          const st = useAppStore.getState().settings;
          try {
            applySheetTranspose(score, st.transposeSemitones, st.useFlats);
            sheetKeyRef.current = `${st.transposeSemitones}:${st.useFlats}`;
          } catch {
            /* the score as written is still correct to show */
          }
          try {
            const surface = sheetSurfaceFor(st);
            applySheetPitchColors(alphaTab, score, surface, st.transposeSemitones);
            pitchSurfaceRef.current = surface;
          } catch {
            /* colours are optional; never block the score */
          }
          // alphaTab renders only the first part by default, so a score that
          // stores parts separately (e.g. voice + piano, or one part per hand)
          // would show just one of them. Render every part. scoreLoaded fires
          // again after renderTracks(); the length check stops it repeating.
          if (score.tracks.length > 1 && api.tracks.length < score.tracks.length) {
            api.renderTracks(score.tracks);
          }
        });
      } catch {
        /* ignore */
      }

      // ── Notehead positions for the note-name overlay (after every render,
      //    including the re-renders alphaTab does on resize) ─────────────────
      try {
        api.postRenderFinished.on(() => {
          setNoteBoxes(collectNoteBoxes(api.boundsLookup));
          setBoxesXml(loadedXml.current);
          setStaves(collectStaves(api.boundsLookup));
          setChordLayout(collectChordLayout(api.boundsLookup));
          setBarBoxes(collectBarBoxes(api.boundsLookup, api.tickCache));
          setLines(collectLines(api.boundsLookup));
          refitting = false;
          fitSoon();
          if (!arriving) return;
          goToPausedPlace();
          clearTimeout(arrivalTimer);
          arrivalTimer = setTimeout(() => (arriving = false), ARRIVAL_MS);
        });
      } catch {
        /* ignore */
      }

      // ── Surface alphaTab failures instead of leaving a blank sheet ───────
      try {
        api.error.on((err: Error) => {
          useAppStore.setState({
            loadError: `Couldn't display the sheet music: ${err?.message || String(err)}`,
          });
        });
      } catch {
        /* ignore */
      }

      // ── Load score if MusicXML is already available ──────────────────────
      const initialDoc = useAppStore.getState().document;
      loadedXml.current = initialDoc?.musicXml ?? null;
      if (initialDoc?.musicXml) {
        loadScore(api, new TextEncoder().encode(sanitizeMusicXml(initialDoc.musicXml)));
      } else if (initialDoc?.mxlBuffer) {
        // .mxl is ZIP-compressed MusicXML; AlphaTab handles it natively
        loadScore(api, new Uint8Array(initialDoc.mxlBuffer));
      }

      // ── Continuous horizontal scroll loop (lerp toward scrollTargetRef) ────
      // In horizontal mode the strip glides smoothly under the cursor instead of
      // jumping bar to bar. The 0.12 factor is a gentle chase (~0.13s) that also
      // averages out the ~8 fps cursor steps into continuous motion. Gated: the
      // loop self-stops once paused AND settled; onTick (which only fires while
      // playing, plus once on seek) restarts it via ensureScrollLoop().
      const lerpScroll = () => {
        const scrollEl = scrollRef.current;
        let settling = false;
        if (scrollEl) {
          const diff = scrollTargetRef.current - scrollEl.scrollLeft;
          if (Math.abs(diff) > 0.5) {
            scrollEl.scrollLeft += diff * 0.12;
            settling = true;
          }
        }
        if (useAppStore.getState().status === "playing" || settling) {
          rafScrollId.current = requestAnimationFrame(lerpScroll);
        } else {
          rafScrollId.current = null; // idle - stop until the next tick kicks it
        }
      };
      const ensureScrollLoop = () => {
        if (rafScrollId.current === null) rafScrollId.current = requestAnimationFrame(lerpScroll);
      };

      // ── Transport tick: cursor position + scroll ─────────────────────────
      // IMPORTANT: do NOT close over `doc` here - it would always be null
      // (stale closure from first render). Always read fresh state instead.
      const onTick = ({ seconds }: { seconds: number; tick: number }) => moveTo(seconds);
      let followFrame = 0;
      const moveTo = (seconds: number, follow = true) => {
        if (!apiRef.current || !playerReady.current || !scoreLoaded.current) return;

        // Always-fresh doc - avoids stale closure bug
        const doc = useAppStore.getState().document;
        if (!doc) return;

        const tick = secondsToAtTick(seconds, doc.tempoMap ?? [], doc.ppq ?? 480);
        try {
          apiRef.current.tickPosition = tick;
        } catch {
          return;
        }

        if (!follow) return;
        // alphaTab moves its cursor some frames later. Playing, the next tick makes
        // up for that; paused, there's no next one, so look the place up instead.
        const { status } = useAppStore.getState();
        const ticking = status === "playing" || status === "waiting";
        cancelAnimationFrame(followFrame); // the last one, not looked at yet
        if (ticking) followFrame = requestAnimationFrame(followCursor);
        else followPlace(tick);
      };

      const followCursor = () => {
        // AlphaTab renders absolutely-positioned cursor overlays inside its host
        const host = containerRef.current;
        const cursor =
          host?.querySelector<HTMLElement>(".at-cursor-beat") ??
          host?.querySelector<HTMLElement>(".at-cursor-bar");
        if (!cursor) return;
        const { left, top } = cursor.getBoundingClientRect();
        // Page mode: throttled (~4 fps)
        const now = performance.now();
        if (!horizontal && now - lastScrollMs.current < 250) return;
        lastScrollMs.current = now;
        scrollToShow(left, top);
      };

      const followPlace = (tick: number) => {
        const host = containerRef.current;
        const tracks = new Set(api.tracks.map((t) => t.index));
        const beat = api.tickCache?.findBeat(tracks, tick)?.beat;
        const at = beat && api.boundsLookup?.findBeat(beat);
        if (!host || !at) return;
        const { left, top } = host.getBoundingClientRect();
        scrollToShow(left + at.onNotesX, top + at.barBounds.masterBarBounds.realBounds.y);
      };

      // Horizontal mode sets a lerp target (the rAF loop animates toward it for a
      // continuous glide); page mode jumps with the browser's smooth-scroll.
      const scrollToShow = (x: number, y: number) => {
        const scrollEl = scrollRef.current; // outer scroll container
        if (!scrollEl) return;
        const { left, top } = scrollEl.getBoundingClientRect();
        if (horizontal) {
          // Absolute content x of the cursor; keep it ~40% from the left so
          // there's lookahead. The rAF loop slides scrollLeft toward this.
          const cursorLeft = x - left + scrollEl.scrollLeft;
          scrollTargetRef.current = Math.max(0, cursorLeft - scrollEl.clientWidth * 0.4);
          ensureScrollLoop();
        } else if (!pagedRef.current) {
          // Keep the cursor at ~30% from top
          const cursorTop = y - top + scrollEl.scrollTop;
          const target = Math.max(0, cursorTop - scrollEl.clientHeight * 0.3);
          if (Math.abs(target - lastScrollTop.current) > 80) {
            lastScrollTop.current = target;
            scrollEl.scrollTo({ top: target, behavior: "smooth" });
          }
        }
      };

      bus.on("transport:tick", onTick as never);
      // Just drawn with the music paused halfway: no tick comes to bring the cursor
      try {
        api.midiLoaded.on(goToPausedPlace);
      } catch {
        /* ignore */
      }
      cleanupBus = () => {
        clearTimeout(arrivalTimer);
        cancelAnimationFrame(followFrame);
        bus.off("transport:tick", onTick as never);
      };
    });

    return () => {
      cursorWatch.disconnect();
      cleanupBus?.();
      cleanupFit?.();
      if (rafScrollId.current !== null) {
        cancelAnimationFrame(rafScrollId.current);
        rafScrollId.current = null;
      }
      playerReady.current = false;
      scoreLoaded.current = false;
      if (apiRef.current) {
        try {
          apiRef.current.destroy();
        } catch {}
        apiRef.current = null;
      }
    };
  }, []); // intentionally empty - AlphaTab owns its own lifecycle

  // ── Click (or tap) a note to hear it ─────────────────────────────────────
  // Plays exactly the notehead under the pointer, using the note positions we
  // collect after each render. (alphaTab's own beat click picked a whole beat,
  // often from the other staff when both staves line up, so some notes played
  // the wrong pitches or none.)
  // - Mouse: on mousedown.
  // - Finger or Pencil: on touchend, if it didn't move (a scroll stays silent).
  //   iOS only lets a page wake its sleeping audio inside a touchend (or the
  //   click after it); it doesn't reliably send a mousedown after a tap, and
  //   a pointerup doesn't count, which left notes silent on the iPad.
  //   A Pencil tap on a note also opens the finger picker (SheetPencilTools).
  // - A pen elsewhere (no touch events, e.g. a drawing tablet): on mousedown.
  const noteBoxesRef = useRef(noteBoxes);
  useEffect(() => {
    noteBoxesRef.current = noteBoxes;
  }, [noteBoxes]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const hear = (target: EventTarget | null, clientX: number, clientY: number) => {
      if ((target as Element | null)?.closest?.("[data-sheet-control]")) return;
      if (useAppStore.getState().inkMode) return; // drawing, not listening
      const host = containerRef.current?.getBoundingClientRect();
      if (!host) return;
      const box = findHoveredNote(noteBoxesRef.current, clientX - host.left, clientY - host.top);
      if (!box) return;
      // Just to hear it: not counted as playing along (accuracy, tests, wait mode)
      void syncEngine.playMidi(box.midi, 80, { audition: true });
      setTimeout(() => syncEngine.stopMidi(box.midi), 500);
    };
    let lastPointer = "mouse";
    let lastTouchPlay = -Infinity;
    let touch: { id: number; x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      lastPointer = e.pointerType;
    };
    const onMouseDown = (e: MouseEvent) => {
      // After a touch, iOS may also send a mousedown: the touchend already played it
      if (e.button !== 0 || lastPointer === "touch") return;
      if (performance.now() - lastTouchPlay < 1000) return;
      hear(e.target, e.clientX, e.clientY);
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches.length === 1 ? e.touches[0] : null;
      touch = t ? { id: t.identifier, x: t.clientX, y: t.clientY } : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const start = touch;
      touch = null;
      if (!start) return;
      const t = [...e.changedTouches].find((c) => c.identifier === start.id);
      if (!t || Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) return;
      lastTouchPlay = performance.now();
      hear(e.target, t.clientX, t.clientY);
    };
    const onTouchCancel = () => {
      touch = null;
    };
    surface.addEventListener("pointerdown", onPointerDown, true);
    surface.addEventListener("mousedown", onMouseDown);
    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchend", onTouchEnd);
    surface.addEventListener("touchcancel", onTouchCancel);
    return () => {
      surface.removeEventListener("pointerdown", onPointerDown, true);
      surface.removeEventListener("mousedown", onMouseDown);
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchCancel);
    };
  }, []);

  // ── Load when MusicXML/mxlBuffer arrives after initial mount ────────────
  const { document: doc, settings } = useAppState("document", "settings");
  const inkMode = useAppStore((s) => s.inkMode);
  const fromMemory = useAppStore((s) => s.fromMemory);
  const fixing = useScoreFix((s) => s.fixing);
  const reviewing = useAppStore((s) => s.reviewOpen && s.testReview?.docId === s.document?.id);
  // Re-render at the page scale that fits the note-name setting
  const wantedScale = pageScale(settings);
  useEffect(() => {
    const api = apiRef.current;
    if (!api || settings.layoutMode === "all") return;
    if (api.settings.display.scale === wantedScale) return;
    api.settings.display.scale = wantedScale;
    api.updateSettings();
    api.render();
  }, [wantedScale, settings.layoutMode]);

  const isDark = settings.theme === "dark";
  const keepWhite = isDark && settings.sheetMusicWhiteBackground;
  const invertSheet = isDark && !settings.sheetMusicWhiteBackground;
  // The "all" view renders the sheet as a horizontal strip (see init effect).
  const horizontalSheet = settings.layoutMode === "all";

  // Recolour the notes when pitch colours are switched, or the theme changes
  // the paper (the dark theme draws the score inverted, so colours flip too)
  const pitchSurface = sheetSurfaceFor(settings);
  // Draw the sheet in the key it's played in when Transpose changes. The flats
  // setting only matters for F♯ / G♭, the one key it can spell either way.
  const sheetKey = `${settings.transposeSemitones}:${settings.useFlats}`;
  useEffect(() => {
    const api = apiRef.current;
    const at = alphaTabRef.current;
    if (!api?.score || !at || !scoreLoaded.current) return;
    const keyChanged = sheetKeyRef.current !== sheetKey;
    if (!keyChanged && pitchSurfaceRef.current === pitchSurface) return;
    const { transposeSemitones, useFlats } = useAppStore.getState().settings;
    try {
      if (keyChanged) applySheetTranspose(api.score, transposeSemitones, useFlats);
      sheetKeyRef.current = sheetKey;
      applySheetPitchColors(at, api.score, pitchSurface, transposeSemitones);
      pitchSurfaceRef.current = pitchSurface;
      api.render();
    } catch {
      /* ignore */
    }
  }, [pitchSurface, sheetKey]);

  // ── stretchForce ──────────────────────────────────────────────────────────
  // Near-natural note spacing (0.1) for a printed-score look in both page mode
  // and the horizontal "all" strip. (The old 0.5 was to fill the narrow "all"
  // sidebar, which no longer exists - "all" is now a full-width band.)
  const stretchForceRef = useRef(0.1);

  useEffect(() => {
    // Re-render the current score when the user switches between layout modes.
    // api.load() (below) already reads stretchForceRef before each load, so we
    // only need an explicit render() here for live layout-mode switches.
    if (!apiRef.current || !scoreLoaded.current) return;
    try {
      apiRef.current.settings.display.stretchForce = stretchForceRef.current;
      apiRef.current.render();
    } catch {
      /* ignore */
    }
  }, [settings.layoutMode]);

  // ── Load score when MusicXML/mxlBuffer arrives ───────────────────────────
  useEffect(() => {
    if (!apiRef.current) return;
    // Apply the correct stretchForce before every load so AlphaTab uses it
    // in the render it triggers internally.
    try {
      apiRef.current.settings.display.stretchForce = stretchForceRef.current;
    } catch {
      /* ignore */
    }
    loadedXml.current = doc?.musicXml ?? null;
    if (doc?.musicXml) {
      scoreLoaded.current = false;
      loadScore(apiRef.current, new TextEncoder().encode(sanitizeMusicXml(doc.musicXml)));
    } else if (doc?.mxlBuffer) {
      // .mxl is ZIP-compressed MusicXML; AlphaTab handles it natively
      scoreLoaded.current = false;
      loadScore(apiRef.current, new Uint8Array(doc.mxlBuffer));
    }
  }, [doc?.musicXml, doc?.mxlBuffer]);

  const hasSheet = !!(doc?.musicXml || doc?.mxlBuffer);

  // Background logic:
  //   dark + keep white: explicit #fff so black notation stays readable on white
  //   "all" (horizontal band): transparent, over the parent column's
  //   page mode: the same background as every other view
  const scrollBg = keepWhite
    ? "#ffffff"
    : horizontalSheet
      ? "transparent"
      : "var(--color-notes-bg)";

  return (
    <div
      ref={scrollRef}
      // The horizontal strip follows the cursor on its own: no scrollbar across
      // the middle of the screen (a finger or trackpad still scrolls it)
      className={horizontalSheet ? "flex-1 no-scrollbar" : "flex-1"}
      style={{
        background: scrollBg,
        minHeight: 0,
        // Top border sits against the header in every mode (matches the other
        // views' header separator). In "all" this is the TOP of the sheet band,
        // not the seam with the falling-notes pane (that seam stays borderless).
        borderTop: "1px solid var(--color-notes-border)",
        // Horizontal strip scrolls left<->right; page mode scrolls up/down.
        overflowX: horizontalSheet ? "auto" : "hidden",
        overflowY: horizontalSheet || paged ? "hidden" : "auto",
      }}
    >
      {doc && !hasSheet && <SheetMissing band={horizontalSheet} />}
      {/*
        Page mode: page-width wrapper centres the score and caps it at ~A4
        screen width (900 px). Horizontal mode: no width cap - the strip must
        extend as wide as the score so it can scroll. position:relative keeps
        the key-signature badge anchored.
      */}
      <div
        ref={surfaceRef}
        data-sheet-surface
        style={{
          maxWidth: horizontalSheet ? "none" : 900,
          margin: horizontalSheet ? 0 : "0 auto",
          padding: "8px 16px",
          position: "relative",
          // A song closed (deleted from the library), or one without sheet
          // music, leaves the last render behind: hide it until the next one
          ...(hasSheet ? null : { visibility: "hidden", height: 0, overflow: "hidden" }),
        }}
      >
        {/* isolate: alphaTab's cursor layer (z-index 1000) stays below our overlays */}
        <div
          ref={containerRef}
          data-sheet-host
          className={invertSheet ? "sheet-dark-invert" : ""}
          style={{ isolation: "isolate" }}
        />
        {/* Note names: outside the inverted container so their colours stay true */}
        <SheetNoteLabels
          boxes={noteBoxes}
          offsetX={16}
          offsetY={8}
          paper={keepWhite ? "#ffffff" : "var(--color-notes-bg)"}
          ink={keepWhite ? "#111111" : "var(--color-text)"}
        />
        {!fromMemory && (
          <SheetChordLabels
            layout={chordLayout}
            offsetX={16}
            offsetY={8}
            compact={horizontalSheet}
          />
        )}
        <SheetHoverPreview
          boxes={pickerOpen || inkMode || fromMemory ? [] : noteBoxes}
          surfaceRef={surfaceRef}
          hostRef={containerRef}
          offsetX={16}
          offsetY={8}
        />
        <SheetPencilTools
          boxes={noteBoxes}
          bars={barBoxes}
          surfaceRef={surfaceRef}
          hostRef={containerRef}
          offsetX={16}
          offsetY={8}
          onPickerChange={setPickerOpen}
        />
        <SheetInk
          bars={barBoxes}
          surfaceRef={surfaceRef}
          hostRef={containerRef}
          areaRef={scrollRef}
          offsetX={16}
          offsetY={8}
          notation={keepWhite ? "#111111" : "var(--color-text)"}
          dockBelow={horizontalSheet}
        />
        <SheetFix
          boxes={noteBoxes}
          staves={staves}
          boxesXml={boxesXml}
          surfaceRef={surfaceRef}
          hostRef={containerRef}
          areaRef={scrollRef}
          offsetX={16}
          offsetY={8}
          dockBelow={horizontalSheet}
        />
        <SheetMemory boxes={noteBoxes} bars={barBoxes} staves={staves} offsetX={16} offsetY={8} />
        <SheetReview
          boxes={noteBoxes}
          bars={barBoxes}
          staves={staves}
          areaRef={scrollRef}
          offsetX={16}
          offsetY={8}
          paper={keepWhite ? "#ffffff" : "var(--color-notes-bg)"}
          dockBelow={horizontalSheet}
        />
        {/* What's done to the whole sheet (drawing, fixing, reviewing) scrolls it */}
        {settings.sheetTurn !== "scroll" &&
          !horizontalSheet &&
          hasSheet &&
          !inkMode &&
          !fixing &&
          !reviewing && (
            <SheetPages
              turn={settings.sheetTurn}
              lines={lines}
              bars={barBoxes}
              drawn={noteBoxes}
              surfaceRef={surfaceRef}
              hostRef={containerRef}
              areaRef={scrollRef}
              offsetY={8}
              paper={keepWhite ? "#ffffff" : "var(--color-notes-bg)"}
              onPaged={onPaged}
            />
          )}
      </div>
    </div>
  );
}
