import { useEffect, useRef, useMemo } from "react";
import bus from "../../engine/EventBus";
import { FallingFix } from "./FallingFix";
import { FallingNotesRenderer } from "./FallingNotesRenderer";
import { useScoreFix } from "../../store/scoreFix";
import { useTakes } from "../../store/takes";
import { TakeLegend } from "../Takes/TakeLegend";
import { useAppState, useAppStore } from "../../store/useAppStore";
import { computeMeasureSeconds, computeBeatSeconds } from "@bach-to-basics/shared";
import type { NoteEvent } from "@bach-to-basics/shared";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { pitchPaletteFor } from "../../utils/pitchColors";
import { onKeyWindowChange } from "../../utils/keyWindow";
import { mountCanvas } from "../../utils/mountCanvas";

// Playing, or held by Wait mode until the right keys are pressed
const running = (status: string) => status === "playing" || status === "waiting";

const transposed = (n: NoteEvent, by: number): NoteEvent =>
  by ? { ...n, midi: Math.max(21, Math.min(108, n.midi + by)) } : n;

export function FallingNotesView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<FallingNotesRenderer | null>(null);
  const lastSecondsRef = useRef(useAppStore.getState().currentSeconds);
  const showStillRef = useRef<(() => void) | null>(null);
  const { settings, document: doc, seek } = useAppState("settings", "document", "seek");
  const flats = useFlatPitches();
  const fixing = useScoreFix((s) => s.fixing);
  const listening = useTakes((s) => s.listening);

  const measureStarts = useMemo(
    () =>
      doc
        ? computeMeasureSeconds(doc.timeSignatures, doc.tempoMap, doc.ppq, doc.totalDuration)
        : [],
    [doc]
  );

  const beatStarts = useMemo(
    () =>
      doc ? computeBeatSeconds(doc.timeSignatures, doc.tempoMap, doc.ppq, doc.totalDuration) : [],
    [doc]
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || 400;

    const leftInset = () =>
      parseFloat(getComputedStyle(container).getPropertyValue("--safe-left")) || 0;

    const renderer = new FallingNotesRenderer({
      width,
      height,
      leftInset: leftInset(),
      viewportSeconds: settings.viewportSeconds,
      fallingNotesLabelMode: settings.fallingNotesLabelMode,
      showFingering: settings.showFingering && settings.showFingeringOnNotes,
      showHandColors: settings.showHandColors,
      flats,
      noteFilter: settings.noteFilter,
      colorTheme: settings.colorTheme,
      customColors: settings.customColors,
      pitchPalette: pitchPaletteFor(settings),
      showGrid: settings.showGrid,
      showMeasureNums: settings.showMeasureNums,
      measureStarts,
      impactStyle: settings.impactStyle,
      minNoteHeight: settings.minNoteHeight,
      noteCornerRadius: settings.noteCornerRadius,
      showBeatLines: settings.showBeatLines,
      beatStarts,
      showSustainPedal: settings.showSustainPedal,
      sustainRanges: doc?.sustainRanges,
      showNoteOutline: settings.showNoteOutline,
      noteStyle: settings.noteStyle,
      showSustainedNotes: settings.showSustainedNotes,
      darkMode: settings.theme === "dark",
    });
    rendererRef.current = renderer;
    const canvas = mountCanvas(container);
    let alive = true;
    void renderer.init(canvas).then(() => {
      if (alive && !running(useAppStore.getState().status)) showStill(lastSecondsRef.current);
    });

    const onUpcoming = (note: NoteEvent) => {
      // A take's notes are shown whichever are heard, so they don't come from here
      if (!useTakes.getState().listening) renderer.addNote(note, lastSecondsRef.current);
    };
    /** The notes in view from a moment on, at the pitch they sound */
    const inView = (notes: NoteEvent[], seconds: number) => {
      const { viewportSeconds, transposeSemitones: shift } = useAppStore.getState().settings;
      return notes
        .filter((n) => n.startSeconds <= seconds + viewportSeconds && n.endSeconds >= seconds - 1)
        .map((n) => transposed(n, shift));
    };
    const onTick = ({ seconds }: { seconds: number; tick: number }) => {
      lastSecondsRef.current = seconds;
      const take = useTakes.getState().listening;
      if (take) for (const n of inView(take.notes, seconds)) renderer.addNote(n, seconds);
      renderer.tick(seconds);
    };
    // Not playing (stopped, paused, after a seek): a still frame of the notes
    // coming up from there, so the stage isn't empty. Playback only sends the
    // notes as they get near, and adds no copy of one already on the stage.
    // `status`: the one just announced, when the store may not have it yet
    const showStill = (seconds: number, status = useAppStore.getState().status) => {
      const { document: d } = useAppStore.getState();
      const take = useTakes.getState().listening;
      renderer.reset();
      lastSecondsRef.current = seconds;
      if (!d || running(status)) return;
      renderer.showStill(inView(take?.notes ?? d.notes, seconds), seconds);
    };
    // Also while playing or waiting: the renderer was emptied, and playback
    // doesn't send again the notes it has already sent
    showStillRef.current = () => showStill(lastSecondsRef.current, "paused");
    const offKeyWindow = onKeyWindowChange(() => renderer.tick(lastSecondsRef.current));

    let prevStatus = "stopped";
    const onStateChange = ({ status, seconds }: { status: string; seconds: number }) => {
      // Paused too: the same frame, without effects frozen mid-way
      if (status === "stopped" || status === "paused") showStill(seconds, status);
      if (status === "waiting") renderer.waitAt(seconds);
      if (status === "playing" && (prevStatus === "stopped" || prevStatus === "paused")) {
        // Fade in from an empty stage only: over a still frame it would blink
        if (prevStatus === "stopped" && renderer.noteCount === 0) renderer.fadeIn();
        renderer.rearmImpacts(seconds);
      }
      prevStatus = status;
    };
    const onSeek = ({ seconds }: { seconds: number }) => {
      if (running(useAppStore.getState().status)) renderer.reset();
      else showStill(seconds);
    };

    bus.on("note:upcoming", onUpcoming as never);
    bus.on("transport:tick", onTick as never);
    bus.on("transport:stateChange", onStateChange as never);
    bus.on("transport:seek", onSeek as never);

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0 && rendererRef.current) {
        rendererRef.current.resize(w, h, leftInset());
        showStillRef.current?.();
      }
    });
    ro.observe(container);

    return () => {
      offKeyWindow();
      alive = false;
      showStillRef.current = null;
      bus.off("note:upcoming", onUpcoming as never);
      bus.off("transport:tick", onTick as never);
      bus.off("transport:stateChange", onStateChange as never);
      bus.off("transport:seek", onSeek as never);
      ro.disconnect();
      renderer.destroy();
      canvas.remove();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pitchPalette = pitchPaletteFor(settings);
  // Push setting changes into the renderer without remounting
  useEffect(() => {
    rendererRef.current?.setOptions({
      viewportSeconds: settings.viewportSeconds,
      fallingNotesLabelMode: settings.fallingNotesLabelMode,
      showFingering: settings.showFingering && settings.showFingeringOnNotes,
      showHandColors: settings.showHandColors,
      flats,
      noteFilter: settings.noteFilter,
      colorTheme: settings.colorTheme,
      customColors: settings.customColors,
      pitchPalette,
      showGrid: settings.showGrid,
      showMeasureNums: settings.showMeasureNums,
      measureStarts,
      impactStyle: settings.impactStyle,
      minNoteHeight: settings.minNoteHeight,
      noteCornerRadius: settings.noteCornerRadius,
      showBeatLines: settings.showBeatLines,
      beatStarts,
      showSustainPedal: settings.showSustainPedal,
      sustainRanges: doc?.sustainRanges,
      showNoteOutline: settings.showNoteOutline,
      noteStyle: settings.noteStyle,
      showSustainedNotes: settings.showSustainedNotes,
      darkMode: settings.theme === "dark",
    });
  }, [
    settings.viewportSeconds,
    settings.fallingNotesLabelMode,
    settings.showFingering,
    settings.showFingeringOnNotes,
    settings.showHandColors,
    flats,
    settings.noteFilter,
    settings.colorTheme,
    settings.customColors,
    pitchPalette,
    settings.showGrid,
    settings.showMeasureNums,
    settings.impactStyle,
    measureStarts,
    settings.minNoteHeight,
    settings.noteCornerRadius,
    settings.showBeatLines,
    beatStarts,
    settings.showSustainPedal,
    doc?.sustainRanges,
    settings.showNoteOutline,
    settings.noteStyle,
    settings.showSustainedNotes,
    settings.theme,
  ]);

  // A take being listened to, over what was written
  const takeNotes = listening?.notes;
  const wrong = listening?.wrong;
  const { transposeSemitones } = settings;
  useEffect(() => {
    const written = takeNotes && doc ? doc.notes.map((n) => transposed(n, transposeSemitones)) : [];
    rendererRef.current?.setWritten(written, wrong ?? new Set());
  }, [takeNotes, wrong, doc, transposeSemitones]);
  const faint = listening?.hear === "song";
  useEffect(() => rendererRef.current?.setFaint(faint), [faint]);

  // A new song, or a change to which notes show, where and how, empties the
  // stage: draw what's in view again
  useEffect(() => {
    showStillRef.current?.();
  }, [
    doc,
    takeNotes,
    settings.transposeSemitones,
    settings.viewportSeconds,
    settings.noteFilter,
    settings.colorTheme,
    settings.customColors,
    pitchPalette,
    settings.showHandColors,
    flats,
    settings.fallingNotesLabelMode,
    settings.showNoteOutline,
    settings.noteStyle,
    settings.theme,
  ]);

  const handleWheel = (e: React.WheelEvent) => {
    if (!doc || !settings.scrollToSeek) return;
    // Seek forward/backward by 30% of the viewport window per scroll tick
    const delta = (e.deltaY > 0 ? 1 : -1) * settings.viewportSeconds * 0.3;
    const next = Math.max(
      0,
      Math.min(doc.totalDuration, useAppStore.getState().currentSeconds + delta)
    );
    seek(next);
  };

  return (
    <div
      ref={containerRef}
      className="w-full flex-1 relative"
      onWheel={handleWheel}
      style={{
        minHeight: 0,
        // In "all" the parent column carries it, for the sheet and the notes
        background: settings.layoutMode === "all" ? "transparent" : "var(--color-notes-bg)",
        borderTop: settings.layoutMode === "all" ? "none" : "1px solid var(--color-notes-border)",
      }}
    >
      {/* Under the sheet there's no edge for the notes to come from: they fade in */}
      {settings.layoutMode === "all" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "0 0 auto",
            height: "min(44px, 25%)",
            zIndex: 1,
            pointerEvents: "none",
            background:
              "linear-gradient(var(--color-notes-bg), color-mix(in srgb, var(--color-notes-bg) 0%, transparent))",
          }}
        />
      )}
      {listening && <TakeLegend />}
      {fixing && (
        <FallingFix
          containerRef={containerRef}
          rendererRef={rendererRef}
          alone={settings.layoutMode === "falling"}
        />
      )}
    </div>
  );
}
