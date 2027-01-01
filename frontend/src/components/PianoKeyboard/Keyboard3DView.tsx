import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import bus from "../../engine/EventBus";
import { syncEngine } from "../../engine/SyncEngine";
import { useAppStore } from "../../store/useAppStore";
import { useTakes } from "../../store/takes";
import { COLOR_PRESET_VALUES } from "../../store/settings";
import { midiToNoteName, midiToPitch, isBlackKey } from "@bach-to-basics/shared";
import type { NoteEvent } from "@bach-to-basics/shared";
import { handsKeyboardHeightFor, keyboardHeightFor } from "../../utils/keyboardSize";
import { computeFingerCues, cueSignature, type FingerCue } from "../../utils/fingerCues";
import { pitchColor, pitchPaletteFor } from "../../utils/pitchColors";
import { setKeyWindow } from "../../utils/keyWindow";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { isFlat } from "../../utils/noteSpelling";
import type { HandNote } from "../../hands/chords";
import type { HandsPlan } from "../../hands/plan";
import { MIDI_MAX, MIDI_MIN } from "../../hands/geometry";
import { Keyboard3DScene } from "./Keyboard3DScene";
import type { KeyGlow } from "./keyboardMesh";

/** Keys the player presses that aren't coloured by pitch (same as PianoKeyboard) */
const INPUT_COLOR = "#62c48d";

/**
 * The piano keyboard in 3D (Settings > Keyboard > Style): takes the place of
 * PianoKeyboardView and answers to the same events. With the hands switched on
 * (Settings > Hands on the keyboard) two drawn hands play the song on it; on a
 * phone it then comes closer and follows them.
 */
export default function Keyboard3DView({ onFail }: { onFail: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Keyboard3DScene | null>(null);
  const settings = useAppStore((s) => s.settings);
  const doc = useAppStore((s) => s.document);
  const { layoutMode } = settings;
  const fromMemory = useAppStore((s) => s.fromMemory);
  const hands = settings.showHands && !!doc && !fromMemory;
  const heightNow = useCallback(
    () =>
      hands
        ? handsKeyboardHeightFor(window.innerWidth, window.innerHeight, layoutMode)
        : keyboardHeightFor(window.innerWidth),
    [hands, layoutMode]
  );
  const [height, setHeight] = useState(heightNow);

  const colors =
    settings.colorTheme === "custom"
      ? settings.customColors
      : COLOR_PRESET_VALUES[settings.colorTheme];
  const palette = pitchPaletteFor(settings);
  const { showHandColors } = settings;
  const colorOf = useCallback(
    (midi: number, hand: NoteEvent["hand"] | null) => {
      if (palette) return pitchColor(midi, palette === "dark");
      if (!showHandColors || !hand || hand === "unknown") return colors.unknown;
      return hand === "left" ? colors.leftHand : colors.rightHand;
    },
    [palette, showHandColors, colors]
  );

  // ── Keys lit by the music, the player, or a note hovered on the sheet ─────
  const keys = useRef({
    sounding: new Map<number, NoteEvent["hand"]>(),
    input: new Set<number>(),
    preview: null as { midi: number; hand: NoteEvent["hand"] } | null,
    transpose: 0,
  });
  const colorRef = useRef(colorOf);
  const paletteRef = useRef(palette);
  const relight = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const { sounding, input, preview } = keys.current;
    const lights = new Map<number, KeyGlow>();
    if (preview)
      lights.set(preview.midi, {
        color: colorRef.current(preview.midi, preview.hand),
        kind: "hint",
      });
    for (const midi of input) {
      const color = paletteRef.current ? colorRef.current(midi, null) : INPUT_COLOR;
      lights.set(midi, { color, kind: "on", byPlayer: true });
    }
    for (const [midi, hand] of sounding)
      lights.set(midi, {
        color: colorRef.current(midi, hand),
        kind: "on",
        byPlayer: input.has(midi),
      });
    scene.setLights(lights);
  }, []);

  // ── Note names and finger badges on the keys ──────────────────────────────
  const faces = useRef({
    label: (_midi: number): string => "",
    cues: new Map<number, FingerCue>(),
  });
  const cueSig = useRef<string | null>(null);
  const updateFaces = useCallback((seconds: number, force = false) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const { document: d, settings: s, fromMemory: covered } = useAppStore.getState();
    const cues =
      s.showFingering && d && !covered
        ? computeFingerCues(d.notes, seconds, {
            transpose: s.transposeSemitones,
            activeHands: s.activeHands,
          })
        : new Map<number, FingerCue>();
    const sig = cueSignature(cues);
    if (!force && sig === cueSig.current) return;
    cueSig.current = sig;
    const changed = force
      ? Array.from({ length: MIDI_MAX - MIDI_MIN + 1 }, (_, i) => MIDI_MIN + i)
      : new Set([...faces.current.cues.keys(), ...cues.keys()]);
    faces.current.cues = cues;
    const c = s.colorTheme === "custom" ? s.customColors : COLOR_PRESET_VALUES[s.colorTheme];
    const badgeColor = (hand: FingerCue["hand"]) =>
      !s.showHandColors
        ? "#64748b"
        : hand === "left"
          ? c.leftHand
          : hand === "right"
            ? c.rightHand
            : c.unknown;
    for (const midi of changed) {
      const cue = cues.get(midi);
      scene.setFace(midi, {
        label: faces.current.label(midi),
        badge: cue ? { text: String(cue.finger), color: badgeColor(cue.hand) } : null,
      });
    }
  }, []);

  // ── The scene, and the events it follows ──────────────────────────────────
  const fail = useRef(onFail);
  useEffect(() => {
    fail.current = onFail;
  }, [onFail]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let scene: Keyboard3DScene;
    try {
      scene = new Keyboard3DScene(container);
    } catch (e) {
      console.error("Keyboard: no 3D drawing here", e);
      fail.current();
      return;
    }
    sceneRef.current = scene;
    scene.setSize(container.clientWidth, container.clientHeight);
    setKeyWindow(scene.windowAt);
    const state = keys.current;
    const now = () => syncEngine.state.currentSeconds;
    // Drawn once per frame however many keys change; no tick may be coming
    // (in Wait mode the clock stops just as the keys to press light up)
    let frame = 0;
    const update = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        relight();
        scene.render(now());
      });
    };
    const onTick = ({ seconds }: { seconds: number }) => {
      updateFaces(seconds);
      scene.render(seconds);
    };
    const release = ({ seconds }: { seconds: number }) => {
      state.sounding.clear();
      state.input.clear();
      relight();
      updateFaces(seconds);
      scene.render(seconds);
    };
    const onState = (e: { status: string; seconds: number }) => {
      if (e.status === "stopped") release(e);
    };
    const onNoteOn = (n: NoteEvent) => {
      // From memory, only the keys you press light up
      if (useAppStore.getState().fromMemory) return;
      state.sounding.set(n.midi, n.hand);
      scene.strike(n.midi);
      update();
    };
    const onNoteOff = (n: NoteEvent) => {
      state.sounding.delete(n.midi);
      update();
    };
    const onInputOn = ({ midi }: { midi: number }) => {
      state.input.add(midi);
      scene.strike(midi);
      update();
    };
    const onInputOff = ({ midi }: { midi: number }) => {
      state.input.delete(midi);
      update();
    };
    const onPreview = (e: { midi: number | null; hand: NoteEvent["hand"] | null }) => {
      state.preview =
        e.midi === null ? null : { midi: e.midi + state.transpose, hand: e.hand ?? "unknown" };
      update();
    };
    const events = [
      ["transport:tick", onTick],
      ["transport:seek", release],
      ["transport:stateChange", onState],
      ["note:on", onNoteOn],
      ["note:off", onNoteOff],
      ["ornament:on", onNoteOn],
      ["ornament:off", onNoteOff],
      ["input:note:on", onInputOn],
      ["input:note:off", onInputOff],
      ["preview:note", onPreview],
    ] as const;
    for (const [name, handler] of events) bus.on(name, handler as never);

    const onLost = (e: Event) => {
      e.preventDefault();
      fail.current();
    };
    scene.canvas.addEventListener("webglcontextlost", onLost);

    const ro = new ResizeObserver(() => {
      scene.setSize(container.clientWidth, container.clientHeight);
      setKeyWindow(scene.windowAt); // the falling notes line up again
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(frame);
      for (const [name, handler] of events) bus.off(name, handler as never);
      scene.canvas.removeEventListener("webglcontextlost", onLost);
      ro.disconnect();
      setKeyWindow(null);
      scene.dispose();
      sceneRef.current = null;
      cueSig.current = null;
    };
  }, [relight, updateFaces]);

  // Room for the hands, but never so much that the notes above get squeezed
  useEffect(() => {
    const fit = () => setHeight(heightNow());
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [heightNow]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setHands(hands).catch((e) => console.error("Hands: couldn't load them", e));
    setKeyWindow(scene.windowAt);
  }, [hands]);

  // ── Looks ─────────────────────────────────────────────────────────────────
  const { noteLabelMode, showFingering, pianoTheme, showHandFingerNumbers, keySplash } = settings;
  const { transposeSemitones, activeHands } = settings;
  const flats = useFlatPitches();
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    colorRef.current = colorOf;
    paletteRef.current = palette;
    keys.current.transpose = transposeSemitones;
    faces.current.label = (midi) => {
      if (noteLabelMode === "none") return "";
      if (noteLabelMode === "c_only") return midi % 12 === 0 ? midiToPitch(midi) : "";
      if (noteLabelMode === (isBlackKey(midi) ? "white" : "black")) return "";
      return midiToNoteName(midi, isFlat(flats, midi));
    };
    scene.setKeyColors(colorOf);
    scene.setTheme(pianoTheme);
    scene.setSplash(keySplash);
    scene.setNumbers(showHandFingerNumbers, { left: colors.leftHand, right: colors.rightHand });
    relight();
    updateFaces(syncEngine.state.currentSeconds, true);
    scene.render(syncEngine.state.currentSeconds);
  }, [
    colorOf,
    palette,
    colors,
    noteLabelMode,
    flats,
    showFingering,
    pianoTheme,
    showHandFingerNumbers,
    keySplash,
    transposeSemitones,
    activeHands,
    doc,
    relight,
    updateFaces,
  ]);

  // They know the song, not what was played in a take
  const listening = useTakes((s) => !!s.listening);
  useEffect(() => sceneRef.current?.setHandsAway(listening), [listening]);

  // ── What the hands do: planned in a worker whenever the notes change ──────
  const notes = useMemo<HandNote[]>(
    () =>
      (hands ? (doc?.notes ?? []) : [])
        .filter((n) => n.hand === "unknown" || activeHands.has(n.hand))
        .map((n) => ({
          midi: Math.max(MIDI_MIN, Math.min(MIDI_MAX, n.midi + transposeSemitones)),
          start: n.startSeconds,
          end: n.endSeconds,
          hand: n.fingerHand ?? n.hand,
          finger: n.finger,
        })),
    [hands, doc, activeHands, transposeSemitones]
  );
  useEffect(() => {
    const show = (plan: HandsPlan | null) => {
      sceneRef.current?.setPlan(plan);
      if (sceneRef.current) setKeyWindow(sceneRef.current.windowAt);
    };
    if (!notes.length) {
      show(null);
      return;
    }
    const worker = new Worker(new URL("../../workers/hands.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e: MessageEvent<{ plan: HandsPlan }>) => {
      show(e.data.plan);
      worker.terminate();
    };
    // The keyboard goes on without hands; the page's own error screen stays out of it
    worker.onerror = (e) => {
      e.preventDefault();
      console.error("Hands: planning failed", e.message);
      show(null);
    };
    worker.postMessage({ notes });
    return () => worker.terminate();
  }, [notes]);

  // ── Playing the keys by touch or mouse ────────────────────────────────────
  const pointers = useRef(new Map<number, number | null>());
  const play = (e: React.PointerEvent, pressed: boolean) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    const before = pointers.current.get(e.pointerId) ?? null;
    const midi = pressed
      ? (sceneRef.current?.keyAt(e.clientX - box.left, e.clientY - box.top) ?? null)
      : null;
    if (pressed) pointers.current.set(e.pointerId, midi);
    else pointers.current.delete(e.pointerId);
    if (midi === before) return;
    if (before !== null) syncEngine.stopMidi(before);
    if (midi !== null) void syncEngine.playMidi(midi, 90);
  };

  return (
    <div
      ref={containerRef}
      data-piano-keyboard
      data-keyboard-3d
      className="w-full"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        play(e, true);
      }}
      onPointerMove={(e) => pointers.current.has(e.pointerId) && play(e, true)}
      onPointerUp={(e) => play(e, false)}
      onPointerCancel={(e) => play(e, false)}
      style={{
        height,
        // Without hands only the keys show, on the same dark keybed as the flat keyboard
        background: hands ? "var(--color-surface)" : "#0d0d10",
        flexShrink: 0,
        position: "relative",
        overflow: "hidden",
        touchAction: "none",
      }}
    />
  );
}
