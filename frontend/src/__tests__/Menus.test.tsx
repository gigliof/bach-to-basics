import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { MenuItemProps } from "../components/Transport/Menu";

const { shown, close } = vi.hoisted(() => ({
  shown: new Map<string, MenuItemProps>(),
  close: vi.fn(),
}));
// Always open, and what each line was given is kept: without a page nothing can be clicked
vi.mock("../hooks/usePopover", () => ({
  usePopover: () => ({ ref: { current: null }, open: true, place: {}, toggle() {}, close }),
}));
vi.mock("../components/Transport/Menu", async (original) => {
  const real = await original<typeof import("../components/Transport/Menu")>();
  return {
    ...real,
    MenuItem: (props: MenuItemProps) => {
      shown.set(props.label, props);
      return real.MenuItem(props);
    },
  };
});

const { useAppStore } = await import("../store/useAppStore");
const { useScoreFix } = await import("../store/scoreFix");
const { usePractiseBars } = await import("../store/practiseBars");
const { useTakes } = await import("../store/takes");
const { openFile } = await import("../store/openFile");
const { SongMenu } = await import("../components/Transport/SongMenu");
const { ToolsMenu } = await import("../components/Transport/ToolsMenu");

const song = {
  id: "song",
  title: "Minuet",
  notes: [{ id: "a", midi: 60, startSeconds: 0, endSeconds: 1, hand: "right", finger: null }],
  musicXml: "<score-partwise/>",
  midiBuffer: new ArrayBuffer(1),
  ppq: 480,
  tempoMap: [{ tick: 0, bpm: 100, seconds: 0 }],
  keySignature: { key: "G", scale: "major" },
};

/** Without a page, React shows the state a store starts with: so that's what is set */
function state(patch: object, settings: object = {}) {
  const start = useAppStore.getInitialState();
  Object.assign(start, patch, { settings: { ...start.settings, ...settings } });
}
const before = { ...useAppStore.getInitialState() };
const fixBefore = { ...useScoreFix.getInitialState() };

beforeEach(() => {
  Object.assign(useAppStore.getInitialState(), before);
  Object.assign(useScoreFix.getInitialState(), fixBefore);
  shown.clear();
  close.mockClear();
});

const tools = (props: Partial<Parameters<typeof ToolsMenu>[0]> = {}) => {
  shown.clear();
  return renderToStaticMarkup(
    <ToolsMenu beside={null} onBeside={() => {}} onFocus={() => {}} {...props} />
  );
};
const songMenu = () => {
  shown.clear();
  return renderToStaticMarkup(<SongMenu />).replace(/<[^>]*>/g, "|");
};
const enabled = () => [...shown.values()].filter((i) => i.enabled).map((i) => i.label);
const choose = (label: string) => shown.get(label)!.onClick();

describe("the Tools menu", () => {
  it("offers nothing without a song, and everything for one with sheet music", () => {
    state({ document: null });
    tools();
    expect(enabled()).toEqual([]);
    state({ document: song });
    tools();
    expect(enabled()).toEqual([
      "Draw on the score",
      "Fix notes",
      "Take a test",
      "Your takes",
      "Play from memory",
      "Play with a video",
      "Focus: only the music",
    ]);
  });

  it("says why something can't be chosen", () => {
    const why = (label: string) => shown.get(label)!.sublabel;
    state({ document: { ...song, version: "easy" } });
    tools();
    expect(why("Fix notes")).toBe("in Original only");
    state({ document: { ...song, musicXml: undefined } });
    tools();
    expect(enabled()).toEqual(["Take a test", "Your takes", "Focus: only the music"]);
    expect(why("Draw on the score")).toBe("needs sheet music");
    state({ document: song, videoOn: true });
    tools({ beside: "video" });
    expect(why("Take a test")).toBe("hide the video first");
    expect(why("Play from memory")).toBe("hide the video first");
  });

  it("shows on its button what is on, and only lets a test be cancelled", () => {
    const cancelTest = vi.fn();
    state({ document: song, testState: { phase: "running" }, cancelTest });
    expect(tools()).toContain('aria-label="Tools: Testing"');
    expect(enabled()).toEqual(["Draw on the score", "Cancel the test", "Focus: only the music"]);
    choose("Cancel the test");
    expect(cancelTest).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("counts the takes, and leaves the rest alone while one is listened to", () => {
    const start = useTakes.getInitialState();
    const was = { ...start };
    Object.assign(start, { kept: [{}, {}], last: {}, listening: {} });
    state({ document: song });
    expect(tools()).toContain('aria-label="Tools: Take"');
    Object.assign(start, was);
    expect(shown.get("Your takes")!.sublabel).toBe("3");
    expect(enabled()).toEqual(["Your takes", "Focus: only the music"]);
    expect(shown.get("Take a test")!.sublabel).toBe("close the take first");
  });

  it("brings the sheet up to draw on it", () => {
    const updateSettings = vi.fn();
    const setInkMode = vi.fn();
    state({ document: song, updateSettings, setInkMode }, { layoutMode: "falling" });
    tools();
    choose("Draw on the score");
    expect(updateSettings).toHaveBeenCalledWith({ layoutMode: "sheet" });
    expect(setInkMode).toHaveBeenCalledWith(true);
  });

  it("shows the video or the original, and hides it when chosen again", () => {
    const onBeside = vi.fn();
    state({ document: { ...song, original: {} } });
    tools({ onBeside });
    choose("Show the original");
    tools({ onBeside, beside: "original" });
    choose("Show the original");
    choose("Play with a video");
    expect(onBeside.mock.calls).toEqual([["original"], [null], ["video"]]);
  });

  it("starts and stops playing from memory", () => {
    const end = vi.fn();
    const setChoosing = vi.fn();
    usePractiseBars.setState({ end, setChoosing });
    state({ document: song });
    tools();
    choose("Play from memory");
    expect(setChoosing).toHaveBeenCalledWith(true);
    state({ document: song, fromMemory: true });
    tools();
    choose("Play from memory");
    expect(end).toHaveBeenCalled();
  });
});

describe("the song menu", () => {
  it("shows the song's key and speed, or what's going on", () => {
    state({ document: null });
    expect(songMenu()).toContain("Or drop a file anywhere");
    state({ document: song, tempoMultiplier: 0.5 });
    expect(songMenu()).toMatch(/Minuet.*G major · 50 BPM/);
    state({ status: "waiting", document: { ...song, version: "easy" } });
    expect(songMenu()).toMatch(/\|Waiting\|+ · \|+Easy\|+ · \|*G major/);
    state({ isLoadingDocument: true, loadingMessage: "Reading", loadingProgress: 0.254 });
    expect(songMenu()).toContain("Reading, 25%");
  });

  it("shows the key it's played in, and that every export is in it", () => {
    state({ document: song }, { transposeSemitones: -2 });
    const text = songMenu();
    expect(text).toContain("F major (from G major)");
    expect(text).toContain("in F major (transposed)");
  });

  it("exports what the song has, each format with its own action", () => {
    const formats = ["Midi", "MusicXml", "Pdf", "Mp3", "Wav"].map((f) => `export${f}`);
    const actions = Object.fromEntries(formats.map((f) => [f, vi.fn()]));
    state({ document: song, ...actions });
    songMenu();
    for (const label of ["MIDI", "MusicXML", "PDF sheet music", "MP3 audio", "WAV audio"])
      choose(label);
    for (const f of formats) expect(actions[f]).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(5);

    state({ document: { ...song, musicXml: undefined, midiBuffer: undefined } });
    songMenu();
    const audio = enabled().filter((l) => /MIDI|MusicXML$|PDF|Print|audio/.test(l));
    expect(audio.filter((l) => l !== "Paste ABC or MusicXML")).toEqual(["MP3 audio", "WAV audio"]);
  });

  it("doesn't make the same file twice at once", () => {
    state({ document: song, isExportingMp3: true });
    songMenu();
    expect(shown.get("MP3 audio")).toMatchObject({ enabled: false, sublabel: "rendering" });
    expect(shown.get("WAV audio")!.enabled).toBe(true);
  });
});

describe("opening a file", () => {
  it("goes to the reader for its kind, or says what can be opened", () => {
    const loaders = {
      loadMidiFile: vi.fn(),
      loadMusicXmlFile: vi.fn(),
      loadAbcFile: vi.fn(),
      openScanFile: vi.fn(),
      loadAudioFile: vi.fn(),
    };
    useAppStore.setState({ ...loaders, loadError: null } as never);
    for (const name of ["a.mid", "b.MXL", "c.abc", "d.pdf", "e.mp3"]) openFile(new File([], name));
    expect(Object.values(loaders).map((f) => f.mock.calls.map(([file]) => file.name))).toEqual([
      ["a.mid"],
      ["b.MXL"],
      ["c.abc"],
      ["d.pdf"],
      ["e.mp3"],
    ]);
    openFile(new File([], "f.exe"));
    expect(useAppStore.getState().loadError).toContain('Can\'t open "f.exe"');
  });
});
