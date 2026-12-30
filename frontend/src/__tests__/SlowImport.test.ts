import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { syncEngine } from "../engine/SyncEngine";
import { useAppStore } from "../store/useAppStore";

let heard = () => {};
vi.mock("../engine/Recording", () => ({
  recordingToMidi: () =>
    new Promise<ArrayBuffer>((resolve) => (heard = () => resolve(new ArrayBuffer(8)))),
}));

const document = (id: string, midi: number) =>
  ({
    id,
    title: id,
    sourceType: "midi",
    musicXml: "<score-partwise/>",
    midiBuffer: null,
    notes: [{ id: "n", midi, startSeconds: 0, endSeconds: 1, startTick: 0, endTick: 480 }],
    keySignature: null,
    totalDuration: 1,
  }) as unknown as MusicDocument;

/** Reads any MIDI file as one note */
class MidiWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage({ id, title }: { id: string; title: string }) {
    queueMicrotask(() =>
      this.onmessage?.({ data: { ok: true, doc: { ...document(id, 60), title } } })
    );
  }
  terminate() {}
}

describe("a recording that takes a while", () => {
  const app = () => useAppStore.getState();
  vi.spyOn(syncEngine, "loadDocument").mockImplementation(async () => {});
  vi.stubGlobal("Worker", MidiWorker);
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    useAppStore.setState({ document: null, library: [], notice: null, loadError: null });
  });

  const listen = async (meanwhile: () => void) => {
    const done = app().loadAudioFile(new File([], "prelude.mp3"));
    await vi.dynamicImportSettled();
    meanwhile();
    heard();
    await done;
  };

  it("opens when it's been waited for", async () => {
    await listen(() => {});
    expect(app().document?.title).toBe("prelude");
    expect(app().isLoadingDocument).toBe(false);
  });

  it("goes to the library when another song was opened meanwhile", async () => {
    await listen(() => useAppStore.setState({ document: document("other", 72) }));
    expect(app().document?.id).toBe("other");
    expect(app().library.map((e) => e.title)).toContain("prelude");
    expect(app()).toMatchObject({
      notice: '"prelude" is ready in your library.',
      loadError: null,
      isLoadingDocument: false,
    });
  });
});
