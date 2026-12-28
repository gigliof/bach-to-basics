import { useCallback, useEffect, useRef, useState } from "react";
import bus from "../../engine/EventBus";
import { PianoKeyboard } from "./PianoKeyboard";
import { useAppStore, COLOR_PRESET_VALUES } from "../../store/useAppStore";
import { syncEngine } from "../../engine/SyncEngine";
import type { NoteEvent } from "@bach-to-basics/shared";
import { keyboardHeightFor } from "../../utils/keyboardSize";
import { computeFingerCues, cueSignature } from "../../utils/fingerCues";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { pitchPaletteFor } from "../../utils/pitchColors";
import { mountCanvas } from "../../utils/mountCanvas";

export function PianoKeyboardView() {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const kbRef = useRef<PianoKeyboard | null>(null);
  /** Flips true once PixiJS has finished drawing the keys; we fade the canvas in
   *  and the skeleton out at that point. Avoids the brief "black bar" flash. */
  const [pianoReady, setPianoReady] = useState(false);
  const [height, setHeight] = useState(() => keyboardHeightFor(window.innerWidth));
  const { settings } = useAppStore();
  const flats = useFlatPitches();
  const doc = useAppStore((s) => s.document);

  // ── Finger cues: badges on the keys of the notes sounding now and of each
  //    hand's next notes. Recomputed on every playback tick, but the keyboard
  //    is only touched when the set of badges actually changes.
  const cueInputs = useRef({
    notes: [] as NoteEvent[],
    transpose: 0,
    activeHands: new Set<"left" | "right">(["left", "right"]),
    enabled: false,
  });
  const cueTime = useRef(0);
  // null = unknown, so the next update always repaints (even with no badges)
  const cueSig = useRef<string | null>(null);
  const updateCues = useCallback(() => {
    const kb = kbRef.current;
    if (!kb) return;
    const i = cueInputs.current;
    const cues = i.enabled
      ? computeFingerCues(i.notes, cueTime.current, {
          transpose: i.transpose,
          activeHands: i.activeHands,
        })
      : new Map();
    const sig = cueSignature(cues);
    if (sig === cueSig.current) return;
    cueSig.current = sig;
    kb.setFingerCues(cues);
  }, []);

  useEffect(() => {
    if (!canvasHostRef.current || !containerRef.current) return;

    const container = containerRef.current;
    const width = container.clientWidth || window.innerWidth;

    const themeColors =
      settings.colorTheme === "custom"
        ? settings.customColors
        : COLOR_PRESET_VALUES[settings.colorTheme];

    const canvas = mountCanvas(canvasHostRef.current);
    const kb = new PianoKeyboard(canvas, {
      width,
      height: keyboardHeightFor(width),
      noteLabelMode: settings.noteLabelMode,
      pianoTheme: settings.pianoTheme,
      showFingering: settings.showFingering,
      showHandColors: settings.showHandColors,
      flats,
      customColors: themeColors,
      pitchPalette: pitchPaletteFor(settings),
      onKeyPress: (midi) => {
        // playMidi loads audio if needed, plays sound, and emits input:note:on
        syncEngine.playMidi(midi, 90);
      },
      onKeyRelease: (midi) => {
        syncEngine.stopMidi(midi);
      },
    });
    kbRef.current = kb;
    // init() is async (awaits PIXI.Application.init() internally).
    // Flip the ready flag once it resolves so the skeleton can fade out.
    kb.init(canvas).then(() => {
      if (kbRef.current !== kb) return;
      setPianoReady(true);
      updateCues();
    });

    const onNoteOn = (note: NoteEvent) => kb.noteOn(note, "playback");
    const onNoteOff = (note: NoteEvent) => kb.noteOff(note, "playback");
    const onInputOn = ({ midi }: { midi: number; velocity: number }) => kb.inputNoteOn(midi);
    const onInputOff = ({ midi }: { midi: number }) => kb.inputNoteOff(midi);
    const onStateChange = ({ status }: { status: string; seconds: number }) => {
      if (status === "stopped") kb.reset();
    };
    const onSeek = () => kb.reset();
    const onPreview = ({
      midi,
      hand,
    }: {
      midi: number | null;
      hand: "left" | "right" | "unknown" | null;
    }) => kb.setPreview(midi === null ? null : midi + cueInputs.current.transpose, hand);
    const onTick = ({ seconds }: { seconds: number }) => {
      cueTime.current = seconds;
      updateCues();
    };

    bus.on("note:on", onNoteOn as never);
    bus.on("note:off", onNoteOff as never);
    bus.on("ornament:on", onNoteOn as never);
    bus.on("ornament:off", onNoteOff as never);
    bus.on("input:note:on", onInputOn as never);
    bus.on("input:note:off", onInputOff as never);
    bus.on("transport:stateChange", onStateChange as never);
    bus.on("transport:seek", onSeek as never);
    bus.on("transport:tick", onTick as never);
    bus.on("preview:note", onPreview as never);

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      if (w <= 0) return;
      const h = keyboardHeightFor(w);
      setHeight(h);
      kbRef.current?.resize(w, h);
    });
    ro.observe(container);

    return () => {
      bus.off("note:on", onNoteOn as never);
      bus.off("note:off", onNoteOff as never);
      bus.off("ornament:on", onNoteOn as never);
      bus.off("ornament:off", onNoteOff as never);
      bus.off("input:note:on", onInputOn as never);
      bus.off("input:note:off", onInputOff as never);
      bus.off("transport:stateChange", onStateChange as never);
      bus.off("transport:seek", onSeek as never);
      bus.off("transport:tick", onTick as never);
      bus.off("preview:note", onPreview as never);
      ro.disconnect();
      kb.destroy();
      canvas.remove();
      kbRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    cueInputs.current = {
      notes: doc?.notes ?? [],
      transpose: settings.transposeSemitones,
      activeHands: settings.activeHands,
      enabled: settings.showFingering,
    };
    cueSig.current = null; // force a refresh
    updateCues();
  }, [doc, settings.transposeSemitones, settings.activeHands, settings.showFingering, updateCues]);

  const pitchPalette = pitchPaletteFor(settings);
  useEffect(() => {
    kbRef.current?.setOptions({
      noteLabelMode: settings.noteLabelMode,
      pianoTheme: settings.pianoTheme,
      showFingering: settings.showFingering,
      showHandColors: settings.showHandColors,
      flats,
      customColors:
        settings.colorTheme === "custom"
          ? settings.customColors
          : COLOR_PRESET_VALUES[settings.colorTheme],
      pitchPalette,
    });
  }, [
    pitchPalette,
    settings.noteLabelMode,
    settings.pianoTheme,
    settings.showFingering,
    settings.showHandColors,
    flats,
    settings.colorTheme,
    settings.customColors,
  ]);

  return (
    <div
      ref={containerRef}
      data-piano-keyboard
      className="w-full"
      style={{
        height,
        // Dark keybed: shows through key gaps and as the pressed-key hinge -
        // matches the look of a real piano's wooden frame regardless of app theme.
        background: "#0d0d10",
        flexShrink: 0,
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Skeleton: matches the falling-notes pane above so the piano slot looks
          like one continuous panel until PixiJS finishes drawing the keys.
          We replicate the falling-notes background EXACTLY (base color + the same
          purple radial gradient), but mirror the gradient anchor to `50% 0%` so the
          brightest tint is at the TOP of the skeleton - meeting the brightest tint
          at the BOTTOM of the falling-notes pane. Result: no color seam at the boundary.
          Note: only this overlay's color matches the falling-notes pane - the piano
          container's `#0d0d10` background (the dark "wooden frame" that shows through
          key gaps after init) is intentionally NOT changed. */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse at 50% 0%, var(--color-accent-wash) 0%, transparent 65%), " +
            (settings.theme === "dark" ? "#141428" : "#eef1fa"),
          opacity: pianoReady ? 0 : 1,
          transition: "opacity 0.2s ease-out",
          pointerEvents: "none",
        }}
      />
      <div
        ref={canvasHostRef}
        style={{
          width: "100%",
          height: "100%",
          position: "relative",
          opacity: pianoReady ? 1 : 0,
          transition: "opacity 0.15s ease-in",
        }}
      />
    </div>
  );
}
