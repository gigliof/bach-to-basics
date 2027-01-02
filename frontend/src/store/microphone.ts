/**
 * A piano without MIDI, heard by the microphone in Wait mode: on from the menu
 * in the header until it's turned off there. Nothing heard is kept.
 */
import { create } from "zustand";
import { askMicrophone, CantHear, SoundBlocks } from "../engine/hearSound";
import { HOP } from "../engine/micNotes";
import { MicWait } from "../engine/MicWait";
import { syncEngine } from "../engine/SyncEngine";
import { useAppStore } from "./useAppStore";

interface MicrophoneState {
  status: "off" | "starting" | "on";
  /** The app's own sound stays on (they wear headphones) */
  sound: boolean;
  /** Keys just heard, ticked on the keyboard */
  heard: number[];
  /** Keys that should have been heard by now */
  missing: number[];
  start: () => Promise<void>;
  stop: () => void;
  setSound: (on: boolean) => void;
}

/** The ticks stay this long once the music goes on */
const TICKS_MS = 450;
/** As loud as it gets in the button's bars */
const FULL = 0.12;

let blocks: SoundBlocks | null = null;
let level = 0;
let ticks: ReturnType<typeof setTimeout> | undefined;

/** How loud it is now, 0 to 1 */
export const microphoneLevel = () => level;

/** Browsers only offer a microphone at https:// or localhost */
export const hasMicrophone = () => !!navigator.mediaDevices && window.isSecureContext;

const wake = () => {
  if (document.visibilityState === "visible") blocks?.wake();
};

export const useMicrophone = create<MicrophoneState>((set, get) => ({
  status: "off",
  sound: false,
  heard: [],
  missing: [],

  start: async () => {
    if (get().status !== "off") return;
    set({ status: "starting" });
    const ears = new MicWait(syncEngine, {
      onKey: (midi) => {
        // The first of the next notes: the ones before are gone
        const before = ticks === undefined ? get().heard : [];
        clearTimeout(ticks);
        ticks = undefined;
        set({ heard: [...before, midi] });
      },
      onDone: (all) => {
        clearTimeout(ticks);
        ticks = undefined;
        if (!all) return set({ heard: [] });
        ticks = setTimeout(() => {
          ticks = undefined;
          set({ heard: [] });
        }, TICKS_MS);
      },
      onMissing: (missing) => set({ missing }),
    });
    try {
      const stream = await askMicrophone("tap the keys on the screen");
      blocks = new SoundBlocks(stream);
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        get().stop();
        useAppStore.setState({ notice: "The microphone was turned off." });
      });
      await blocks.start(HOP, (block) => {
        const loud = Math.sqrt(block.reduce((sum, x) => sum + x * x, 0) / block.length);
        level = Math.max(level * 0.85, Math.min(1, Math.sqrt(loud / FULL)));
        ears.push(block, performance.now() / 1000);
      });
    } catch (e) {
      get().stop();
      if (!(e instanceof CantHear)) console.error("Microphone:", e);
      const message = e instanceof CantHear ? e.message : "The microphone didn't start. Try again.";
      useAppStore.setState({ notice: message });
      return;
    }
    document.addEventListener("visibilitychange", wake);
    syncEngine.setMicrophone({ sound: get().sound });
    set({ status: "on" });
    // That's what it's for
    useAppStore.getState().setWaitMode(true);
  },

  stop: () => {
    document.removeEventListener("visibilitychange", wake);
    blocks?.stop();
    blocks = null;
    level = 0;
    clearTimeout(ticks);
    ticks = undefined;
    syncEngine.setMicrophone(null);
    set({ status: "off", heard: [], missing: [] });
  },

  setSound: (sound) => {
    set({ sound });
    if (get().status === "on") syncEngine.setMicrophone({ sound });
  },
}));
