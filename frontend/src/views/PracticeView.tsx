import { InstallLink } from "../components/InstallLink";
import { refreshToUpdate, useAppUpdate } from "../utils/appUpdate";
import { installingHelps, NO_SERVER } from "../utils/askServer";
import { appFile, HAS_SERVER } from "../utils/site";
import { Bach } from "../components/Bach/Bach";
import { Balloon } from "../components/Bach/Balloon";
import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
} from "react";
import { FallingNotesView } from "../components/FallingNotes/FallingNotesView";
import { PianoKeyboardView } from "../components/PianoKeyboard/PianoKeyboardView";
import { SheetMusicView } from "../components/SheetMusic/SheetMusicView";
import { TransportControls } from "../components/Transport/TransportControls";
import type { Beside } from "../components/Transport/ToolsMenu";
import { SettingsPanel } from "../components/Settings/SettingsPanel";
import { DialogButton } from "../components/Dialog/Dialog";
import { DevicePanel } from "../components/DevicePanel/DevicePanel";
import { PractiseBar } from "../components/Test/PractiseBar";
import { TestDialogs } from "../components/Test/TestDialogs";
import { ScanCropDialog } from "../components/ScanCrop/ScanCropDialog";
import { ScorePill } from "../components/ScorePill/ScorePill";
import { usePractiseBars } from "../store/practiseBars";
import { COLOR_PRESET_VALUES, useAppState, useAppStore } from "../store/useAppStore";
import type { LayoutMode } from "../store/useAppStore";
import { syncEngine } from "../engine/SyncEngine";
import { FILE_ACCEPT, fileKind, unsupportedFileMessage } from "../utils/fileKinds";
import { keyboardHeightFor } from "../utils/keyboardSize";
import { LibraryView } from "../components/Library/LibraryView";
import { ImportFileButton } from "../components/ImportFileButton/ImportFileButton";
import { ExercisesView } from "../components/Exercises/ExercisesView";
import { RoutineBar } from "../components/Exercises/RoutineBar";
import { StatsView } from "../components/Stats/StatsView";
import { usePracticeTracker } from "../hooks/usePracticeTracker";
import { ChooseTuneDialog } from "../components/ChooseTune/ChooseTuneDialog";
import { PasteScoreDialog } from "../components/PasteScore/PasteScoreDialog";
import { scoreFromText } from "../utils/pasteScore";
import { OriginalPanel } from "../components/Original/OriginalPanel";
import { VideoPanel } from "../components/Video/VideoPanel";
import { FocusControls } from "../components/Focus/FocusMode";
import { useLowWindow, useSmallWindow, useVeryLowWindow } from "../hooks/usePhone";
import { useFocusMode } from "../hooks/useFocusMode";
import { importedSongs, relativeDay, visibleSongs } from "../store/library";

const TAB_LABELS: Record<LayoutMode, string> = {
  falling: "Notes",
  sheet: "Sheet",
  all: "Both",
};

const TAB_TITLES: Record<LayoutMode, string> = {
  falling: "Falling notes",
  sheet: "Sheet music",
  all: "Sheet music and falling notes together",
};

/** The app's modes, in the header's switcher. Practice comes first and is
 * where the app opens; Edit (a score editor) will join them. */
const APP_MODES = [
  {
    mode: "practice",
    label: "Practice",
    title: "Practise the open song",
    Icon: () => <PracticeIcon />,
  },
  {
    mode: "library",
    label: "Library",
    title: "Your songs on this device",
    Icon: () => <LibraryIcon />,
  },
  {
    mode: "exercises",
    label: "Exercises",
    title: "Today's routine, and scales, chords and reading by level",
    Icon: () => <ExercisesIcon />,
  },
  {
    mode: "stats",
    label: "Stats",
    title: "Your practice time: days in a row, per day and per song",
    Icon: () => <StatsIcon />,
  },
] as const;

/** The 3D keyboard comes in its own file; if that can't be loaded, the flat one stays */
const Keyboard3DView = lazy<ComponentType<{ onFail: () => void }>>(() =>
  import("../components/PianoKeyboard/Keyboard3DView").catch((e) => {
    console.error("Keyboard: couldn't load the 3D one", e);
    return { default: Keyboard3DMissing };
  })
);

function Keyboard3DMissing({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [onFail]);
  return null;
}

/** Keeps the keyboard's place while the 3D one loads */
function KeyboardPlace() {
  const height = keyboardHeightFor(window.innerWidth);
  return <div aria-hidden style={{ height, flexShrink: 0, background: "#0d0d10" }} />;
}

export function PracticeView() {
  /** No 3D drawing on this device: the plain keyboard stays */
  const [no3D, setNo3D] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  usePracticeTracker();
  const [focus, setFocus] = useFocusMode();
  const low = useLowWindow();
  const small = useSmallWindow();
  const veryLow = useVeryLowWindow();
  const { ready: updated, dismiss: dismissUpdate } = useAppUpdate();
  const fromMemory = useAppStore((s) => s.fromMemory);
  const practising = usePractiseBars((s) => !!s.session && !s.session.done);
  // The photo / PDF a score was read from, next to it (Sheet view)
  const [originalShown, setOriginalShown] = useState(false);
  // The YouTube video, in the same place: open for this song only, and only
  // while it's in view. `from` is the view to go back to when it closes.
  const [video, setVideo] = useState<{ song: string; from: LayoutMode } | null>(null);

  const {
    loadMidiFile,
    loadMusicXmlFile,
    openScanFile,
    loadAudioFile,
    settings,
    updateSettings,
    status,
    play,
    pause,
    seek,
    loadError,
    clearLoadError,
    notice,
    clearNotice,
    isLoadingDocument,
    loadingMessage,
    starting,
    document: doc,
    appMode,
    setAppMode,
  } = useAppState(
    "loadMidiFile",
    "loadMusicXmlFile",
    "openScanFile",
    "loadAudioFile",
    "settings",
    "updateSettings",
    "status",
    "play",
    "pause",
    "seek",
    "loadError",
    "clearLoadError",
    "notice",
    "clearNotice",
    "isLoadingDocument",
    "loadingMessage",
    "starting",
    "document",
    "appMode",
    "setAppMode"
  );

  // Pre-warm sample loading so piano keys respond with minimal latency.
  // Sample fetch (CDN) does NOT need a user gesture - just creates an
  // AudioContext (suspended) and downloads samples in the background.
  useEffect(() => {
    syncEngine.audio.load().catch(() => {});
    const preWarm = () => void syncEngine.audio.load().catch(() => {});
    document.addEventListener("pointermove", preWarm, { once: true });
    return () => document.removeEventListener("pointermove", preWarm);
  }, []);

  // Wake both audio contexts (Tone.js + smplr) on the first real user gesture:
  // on a touch screen that's the finger lifting, not touching, so until it works.
  // The pre-warm above creates contexts before any gesture, so browser autoplay
  // policy keeps them suspended. Without this, no sound ever plays.
  useEffect(() => {
    const gestures = ["pointerdown", "pointerup", "keydown"] as const;
    const stop = () => {
      for (const type of gestures) window.removeEventListener(type, wake);
    };
    const wake = () => {
      if (syncEngine.audio.awake) stop();
      else void syncEngine.wakeAudio();
    };
    for (const type of gestures) window.addEventListener(type, wake);
    return stop;
  }, []);

  // Leaving the app (screen lock, switching app or tab): pause where we are and
  // put the audio to sleep, so the tablet can suspend the page instead of
  // keeping it running in the background. Coming back, Play resumes from the
  // same spot (in wait mode, the same waiting note).
  useEffect(() => {
    const leave = () => {
      const s = syncEngine.state.status;
      if (s === "playing" || s === "waiting") useAppStore.getState().pause();
      syncEngine.sleepAudioNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  // Apply theme to <html> element
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  // The L and R buttons wear the colours of the notes and keys
  const { leftHand, rightHand } =
    settings.colorTheme === "custom"
      ? settings.customColors
      : COLOR_PRESET_VALUES[settings.colorTheme];
  useEffect(() => {
    const { style } = document.documentElement;
    style.setProperty("--hand-left", leftHand);
    style.setProperty("--hand-right", rightHand);
  }, [leftHand, rightHand]);

  // Spacebar: play / pause
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.code !== "Space" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (useAppStore.getState().appMode !== "practice") return;
      e.preventDefault();
      if (status === "playing") pause();
      else play();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [status, play, pause]);

  // ArrowLeft / ArrowRight: seek to prev / next note onset
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.code !== "ArrowLeft" && e.code !== "ArrowRight") return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (useAppStore.getState().appMode !== "practice") return;
      e.preventDefault();
      const { document: d, currentSeconds } = useAppStore.getState();
      if (!d?.notes.length) return;
      const onsets = [...new Set(d.notes.map((n) => n.startSeconds))].sort((a, b) => a - b);
      if (e.code === "ArrowRight") {
        const next = onsets.find((t) => t > currentSeconds + 0.05);
        if (next !== undefined) seek(next);
      } else {
        const prev = [...onsets].reverse().find((t) => t < currentSeconds - 0.05);
        if (prev !== undefined) seek(prev);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [seek]);

  const loadFile = useCallback(
    (file: File) => {
      const kind = fileKind(file.name);
      if (kind === "midi") void loadMidiFile(file);
      else if (kind === "musicxml") void loadMusicXmlFile(file);
      else if (kind === "abc") void useAppStore.getState().loadAbcFile(file);
      else if (kind === "scan") openScanFile(file);
      else if (kind === "audio") void loadAudioFile(file);
      else useAppStore.setState({ loadError: unsupportedFileMessage(file.name) });
    },
    [loadMidiFile, loadMusicXmlFile, openScanFile, loadAudioFile]
  );

  // Pasting ABC or MusicXML text anywhere (not into a text field) opens it
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA"].includes(t.tagName))) return;
      const pasted = scoreFromText(e.clipboardData?.getData("text") ?? "");
      if (!pasted) return;
      e.preventDefault();
      loadFile(new File([pasted.text], pasted.fileName, { type: "text/plain" }));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) loadFile(file);
    },
    [loadFile]
  );

  const { layoutMode } = settings;
  // Not from memory: it's the sheet itself
  const original = originalShown && !fromMemory ? doc?.original : undefined;
  const videoShown = !!doc && video?.song === doc.id && layoutMode === "sheet";
  // Another song: its video doesn't open by itself, nor this one on the way back
  if (video && doc && video.song !== doc.id) setVideo(null);
  const setLayout = (mode: LayoutMode) => {
    if (mode !== "sheet") setVideo(null);
    updateSettings({ layoutMode: mode });
    setAppMode("practice");
  };
  const beside: Beside =
    layoutMode !== "sheet" ? null : videoShown ? "video" : original ? "original" : null;
  // A phone leaves the keyboard out where the music wouldn't fit with it: on its
  // side for the sheet, and for both when the browser's bars take the height
  const noKeyboard = !doc
    ? small
    : (low && layoutMode === "sheet") || (veryLow && layoutMode === "all");

  const showBeside = (next: Beside) => {
    if (next && layoutMode !== "sheet") setLayout("sheet");
    else if (!next && videoShown) setLayout(video.from);
    setOriginalShown(next === "original");
    setVideo(next === "video" && doc ? { song: doc.id, from: layoutMode } : null);
  };

  return (
    <div
      className="flex flex-col"
      // (not vh: on a phone the browser's own bar would cover the bottom)
      style={{ height: "100dvh" }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      {/* Flex layout with absolutely-centered tabs:
          - Left group: flex, takes natural width (never truncates)
          - Center tabs: position:absolute left:50% transform:translateX(-50%) - true viewport center
          - Right group: marginLeft:auto, pushes to far right
          This pattern is immune to left/right asymmetry that breaks grid-based centering. */}
      {/* gap: logo-to-tabs spacing (a global reset in index.css zeroes margin
          utilities, so spacing here comes from gap, which it doesn't touch).
          On an upright phone the view tabs get a row of their own, and a phone
          on its side has a slimmer header: .app-header in index.css */}
      <header
        className={`app-header ${appMode === "practice" ? "with-views" : ""} flex-shrink-0 flex items-center gap-1.5 min-[900px]:gap-3`}
        style={{
          // Hidden, not removed, in focus mode: everything keeps its state
          display: focus ? "none" : undefined,
          position: "relative",
          background: "var(--color-surface)",
          borderBottom: "1.5px solid var(--color-line)",
          paddingLeft: "max(10px, var(--safe-left))",
          paddingRight: "max(10px, var(--safe-right))",
        }}
      >
        {/* Left: the whole logo, name included → links to GitHub repo */}
        <a
          href="https://github.com/gigliof/bach-to-basics"
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0"
          aria-label="Bach to Basics on GitHub"
        >
          <img
            src={appFile(settings.theme === "dark" ? "logo-header-dark.png" : "logo-header.png")}
            alt=""
            draggable={false}
            className="header-logo"
            style={{ width: "auto", display: "block" }}
          />
        </a>

        {/* App modes: what the screen is for. Practice is the default; a score
            editor (Edit) will join this switcher, and each
            mode brings its own controls in the centre of the header and its own
            toolbar at the bottom. Styled apart from the view tabs (selected =
            raised, not purple) so the two levels don't read as one. */}
        <div
          role="tablist"
          aria-label="Mode"
          className="header-modes flex items-center shrink-0"
          style={{
            gap: 2,
          }}
        >
          {APP_MODES.map(({ mode, label, title, Icon }) => {
            const active = mode === appMode;
            return (
              <button
                key={mode}
                role="tab"
                aria-selected={active}
                data-testid={`mode-${mode}`}
                aria-label={label}
                onClick={() => setAppMode(mode)}
                title={title}
                className="flex items-center gap-1.5 transition-all font-semibold touch-hit hit-mode"
                style={{
                  padding: "4px 11px",
                  fontSize: 12,
                  borderRadius: 10,
                  border: `1.5px solid ${active ? "var(--color-line)" : "transparent"}`,
                  background: active ? "var(--color-segment-raised)" : "transparent",
                  color: active ? "var(--color-text)" : "var(--color-text-muted)",
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <Icon />
                {/* Icons only below 900 px (iPad in portrait): the view tabs and,
                    while playing, the live score need the room */}
                <span className="hidden min-[900px]:inline">{label}</span>
              </button>
            );
          })}
        </div>

        {/* The centre holds the current mode's controls: in Practice, the view
            tabs. From 1180 px (iPad in landscape, laptops) exactly centred in the
            header, apart from the mode switcher. Narrower (iPad in portrait):
            next to the mode switcher, a little further from it so the two
            groups don't read as one; centring there would collide with the
            right-hand group once it grows (device name, live score). */}
        {appMode === "practice" && (
          <div className="header-views flex flex-none items-center min-[1180px]:absolute min-[1180px]:left-1/2 min-[1180px]:-translate-x-1/2">
            {/* Extra space from the mode switcher, only while they sit side by side */}
            <span aria-hidden="true" className="min-[1180px]:hidden" style={{ width: 8 }} />
            <div
              role="radiogroup"
              aria-label="View"
              className="flex items-center"
              style={{ gap: 2 }}
            >
              {(["falling", "sheet", "all"] as LayoutMode[]).map((mode) => (
                <button
                  key={mode}
                  role="radio"
                  aria-checked={layoutMode === mode}
                  onClick={() => setLayout(mode)}
                  // (the falling notes would give it all away)
                  disabled={fromMemory && mode !== "sheet"}
                  title={
                    fromMemory && mode !== "sheet"
                      ? "Not while playing from memory"
                      : TAB_TITLES[mode]
                  }
                  aria-label={TAB_TITLES[mode]}
                  className="transition-all font-semibold touch-hit hit-seg"
                  style={{
                    padding: "4px 12px",
                    fontSize: 12,
                    borderRadius: 10,
                    border: `1.5px solid ${layoutMode === mode ? "var(--color-line)" : "transparent"}`,
                    background: layoutMode === mode ? "var(--color-accent)" : "transparent",
                    color:
                      layoutMode === mode ? "var(--color-on-accent)" : "var(--color-text-muted)",
                    cursor: fromMemory ? "default" : "pointer",
                    opacity: fromMemory && mode !== "sheet" ? 0.4 : 1,
                  }}
                >
                  {TAB_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Right: live score + MIDI device chip + theme toggle + settings gear */}
        <div className="header-right flex items-center gap-1.5 shrink-0">
          <ScorePill />
          <DevicePanel />
          <button
            onClick={() => updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" })}
            title={settings.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-label={settings.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              background: "var(--color-surface-2)",
              border: "1.5px solid var(--color-line)",
              color: "var(--color-text-muted)",
            }}
          >
            {settings.theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            aria-label="Open settings"
            className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              background: "var(--color-surface-2)",
              border: "1.5px solid var(--color-line)",
              color: "var(--color-text-muted)",
            }}
          >
            <GearIcon />
          </button>
        </div>
      </header>

      {/* The hardest bars being practised, or the step of today's routine */}
      {!focus && (practising ? <PractiseBar /> : <RoutineBar />)}

      {/* ── Main content - layout-aware ──────────────────────────────────────
          Single vertical column. The piano keyboard is a SINGLETON pinned at the
          bottom (keyed) so PixiJS never re-inits on a view switch. FallingNotesView
          is keyed too, so it stays mounted across the falling<->all toggle (the
          sheet band appears above it in "all" without remounting it).

          "all" mode = three full-width horizontal bands stacked vertically:
          sheet (top, horizontal strip) / falling notes (middle) / piano (bottom).
          The dedicated "sheet" mode keeps a full vertical page (better for reading). */}
      <main className="flex flex-1 overflow-hidden min-h-0 relative" inert={appMode !== "practice"}>
        <div
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
          style={{
            // Behind the sheet and the notes alike, up to the screen's edges
            background: "var(--color-notes-bg)",
            // (a phone's camera would cover the sheet; the keys go to the edges)
            ...(layoutMode === "sheet" && {
              paddingLeft: "var(--safe-left)",
              paddingRight: "var(--safe-right)",
            }),
          }}
        >
          {/* Dedicated Sheet mode: full-height vertical page */}
          {layoutMode === "sheet" &&
            (original ? (
              // Side by side from 900 px, one above the other below (iPad upright)
              <div key="sheet-split" className="original-split">
                <OriginalPanel original={original} onClose={() => setOriginalShown(false)} />
                <SheetMusicView key="sheet-full" />
              </div>
            ) : videoShown ? (
              <div key="sheet-video" className="original-split with-video">
                <VideoPanel key={doc.id} onClose={() => showBeside(null)} />
                <SheetMusicView key="sheet-full" />
              </div>
            ) : (
              <SheetMusicView key="sheet-full" />
            ))}

          {/* All mode: sheet as a full-width horizontal band at the top */}
          {layoutMode === "all" && (
            <div
              key="sheet-band"
              className="flex flex-col min-h-0 overflow-hidden"
              style={{
                flex: veryLow ? "0 0 50%" : "0 0 32%",
                minHeight: low ? 90 : 130,
                paddingLeft: "var(--safe-left)",
                paddingRight: "var(--safe-right)",
              }}
            >
              <SheetMusicView />
            </div>
          )}

          {/* Falling notes: middle (all) or full (falling). Keyed so it stays
              mounted across the falling<->all toggle (no PixiJS re-init). */}
          {(layoutMode === "falling" || layoutMode === "all") && <FallingNotesView key="falling" />}

          {/* Piano keyboard: always the bottom singleton (keyed). The 3D one
              also stands in for the flat one while the hands are on. A video
              takes its place. */}
          {videoShown || noKeyboard ? null : (settings.keyboardStyle === "3d" ||
              settings.showHands) &&
            !no3D ? (
            <Suspense key="kbd-3d" fallback={<KeyboardPlace />}>
              <Keyboard3DView onFail={() => setNo3D(true)} />
            </Suspense>
          ) : (
            <PianoKeyboardView key="kbd" />
          )}
        </div>

        {/* ── Empty state overlay (above the keyboard) ───────────────────── */}
        {/* Not while a song is opening, which takes a moment; reading a photo or a
            recording takes longer, and says so there */}
        {!doc && !starting && (!isLoadingDocument || loadingMessage) && (
          <EmptyState onImport={loadFile} />
        )}
      </main>

      {/* ── Library, Exercises and Stats (full screen under the header) ──────────────── */}
      {appMode === "library" && (
        <LibraryView onImport={loadFile} onDemo={() => void openDemo(loadFile)} />
      )}
      {appMode === "exercises" && <ExercisesView />}
      {appMode === "stats" && <StatsView />}

      {/* ── Error toast / notice ───────────────────────────────────────────── */}
      {loadError && <ErrorToast message={loadError} onDismiss={clearLoadError} />}
      {!loadError && notice && <ErrorToast tone="info" message={notice} onDismiss={clearNotice} />}
      {/* A new version can wait: not over the music, nor while a file is being read */}
      {!loadError &&
        !notice &&
        status !== "playing" &&
        status !== "waiting" &&
        !focus &&
        !isLoadingDocument &&
        updated && (
          <ErrorToast
            tone="info"
            message="The app has been updated."
            action={{ label: "Refresh", onClick: refreshToUpdate }}
            onDismiss={dismissUpdate}
          />
        )}

      {/* ── Transport bar ───────────────────────────────────── */}
      {/* Under the other modes they're covered, so they're inert there: out of the
          Tab order and hidden from screen readers. */}
      <div inert={appMode !== "practice"} style={{ display: focus ? "none" : "contents" }}>
        <TransportControls beside={beside} onBeside={showBeside} onFocus={() => setFocus(true)} />
      </div>

      {focus && <FocusControls onExit={() => setFocus(false)} />}

      {/* ── Settings panel (managed here, gear is in header) ───────────────── */}
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* ── Test Mode setup / results ──────────────────────────────────────── */}
      <TestDialogs />
      <ScanCropDialog />
      <PasteScoreDialog onImport={loadFile} />
      <ChooseTuneDialog />
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────

/** The file types the app opens, shown on the empty screen: [label, tooltip] */
/** What the app opens: a name, and on hover what it is and what's done with it */
const FORMAT_CHIPS: [label: string, title: string, scan?: boolean][] = [
  ["MIDI", "MIDI file (.mid, .midi): played as it is, with its sheet music made from it"],
  [
    "MusicXML",
    "MusicXML (.musicxml, .xml, .mxl), or MusicXML text pasted: the cleanest sheet music",
  ],
  ["ABC", "ABC notation (.abc), or ABC text pasted: made into sheet music"],
  ["PDF", "PDF of printed sheet music (.pdf): made into sheet music you can play", true],
  [
    "Photo",
    "Photo or screenshot of sheet music (PNG, JPG, TIFF, HEIC): made into sheet music you can play",
    true,
  ],
  ["Audio", "Recording (MP3, WAV, M4A, OGG, FLAC, AAC): turned into notes"],
];

/** The demo piece bundled with the app (public domain; see NOTICE) */
const DEMO_URL = appFile("demo.musicxml");
const DEMO_NAME = "Minuet in G major, BWV Anh. 114.musicxml";

/** Open the bundled demo piece through the normal import */
async function openDemo(onImport: (file: File) => void) {
  try {
    const res = await fetch(DEMO_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    useAppStore.getState().setAppMode("practice");
    onImport(new File([blob], DEMO_NAME, { type: "application/vnd.recordare.musicxml+xml" }));
  } catch {
    useAppStore.setState({ loadError: "Couldn't open the demo piece. Check your connection." });
  }
}

/** One line of a recent-song button: ellipsised to the button's width */
const recentLine = (fontSize: number, fontWeight: number, color: string): React.CSSProperties => ({
  maxWidth: "100%",
  fontSize,
  fontWeight,
  color,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

/** A link within the line under Import */
const textLink: React.CSSProperties = {
  pointerEvents: "all",
  padding: 0,
  border: "none",
  background: "none",
  color: "var(--color-accent-text)",
  fontSize: 11,
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  textDecoration: "underline",
  textUnderlineOffset: 2,
};

/** How far a slow import is; still empty, it's getting ready */
function LoadingBar({ progress }: { progress: number }) {
  return (
    <>
      <div
        role="progressbar"
        aria-label="Import progress"
        aria-valuenow={Math.round(progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{
          width: 260,
          maxWidth: "100%",
          height: 6,
          borderRadius: 3,
          overflow: "hidden",
          background: "var(--color-surface-3)",
        }}
      >
        <div
          style={{
            width: `${progress * 100}%`,
            height: "100%",
            borderRadius: 3,
            background: "var(--color-accent)",
            transition: "width 200ms linear",
          }}
        />
      </div>
      <div style={{ fontSize: 13, color: "var(--color-text-muted)", textAlign: "center" }}>
        {progress > 0 ? "It stays on this device" : "The first time takes a little longer"}
      </div>
    </>
  );
}

/** How many recent songs the start screen offers */
const RECENT_COUNT = 3;

function EmptyState({ onImport }: { onImport: (file: File) => void }) {
  const onDemo = () => void openDemo(onImport);
  const entries = useAppStore((s) => s.library);
  const library = useMemo(() => importedSongs(entries), [entries]);
  const recent = visibleSongs(library, { sort: "recent" }).slice(0, RECENT_COUNT);
  const loading = useAppStore((s) => s.isLoadingDocument);
  const loadingMessage = useAppStore((s) => s.loadingMessage);
  const loadingProgress = useAppStore((s) => s.loadingProgress);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // In the space above the keyboard, so nothing lands on the keys
  const [keyboardHeight, setKeyboardHeight] = useState(() => keyboardHeightFor(window.innerWidth));
  useEffect(() => {
    const onResize = () => setKeyboardHeight(keyboardHeightFor(window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const small = useSmallWindow(); // no keyboard there
  return (
    <div
      className="halftone"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: small ? 0 : keyboardHeight,
        zIndex: 10,
        overflow: "auto",
        padding: small ? "0 max(22px, var(--safe-right)) 0 max(22px, var(--safe-left))" : "0 32px",
        // A file can be dropped on it, and the notes behind it aren't needed
        // (on a small phone a finger may have to scroll it)
        pointerEvents: small ? "auto" : "none",
      }}
    >
      <div className="start-scene">
        <Bach mood={loading ? "listening" : "awake"} />
        <Balloon>
          {loading ? (
            <div
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}
            >
              <h2 className="title-hand" style={{ fontSize: 28, textAlign: "center" }}>
                {loadingMessage || "Opening"}
              </h2>
              {loadingProgress !== null && <LoadingBar progress={loadingProgress} />}
            </div>
          ) : (
            <div className="start-words">
              <div>
                <h2 className="title-hand start-title">
                  {recent.length > 0 ? "Pick up where you left off" : "Open a piece to practise"}
                </h2>
                <div
                  className="start-hint"
                  style={{ fontSize: 13, color: "var(--color-text-muted)", lineHeight: 1.6 }}
                >
                  {recent.length > 0
                    ? "One of your recent songs, or a new file"
                    : "Sheet music, a MIDI file or a recording"}
                </div>
              </div>

              {recent.length > 0 ? (
                /* Returning user: the songs practised last, instead of the file types */
                <div
                  data-testid="recent-songs"
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    gap: 8,
                    maxWidth: 600,
                  }}
                >
                  {recent.map((song) => (
                    <button
                      key={song.id}
                      onClick={() => void useAppStore.getState().openSong(song.id)}
                      title={`Open ${song.title}`}
                      className="recent-song"
                      style={{
                        pointerEvents: "all",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        gap: 1,
                        padding: "7px 12px",
                        borderRadius: 10,
                        border: "1.5px solid var(--color-line)",
                        background: "var(--color-surface)",
                        textAlign: "left",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <span
                        className="title-hand"
                        style={{ ...recentLine(18, 400, "var(--color-text)"), lineHeight: 1.15 }}
                      >
                        {song.title}
                      </span>
                      <span style={recentLine(11, 400, "var(--color-text-muted)")}>
                        {song.composer ??
                          (song.playedAt
                            ? `Played ${relativeDay(song.playedAt)}`
                            : "Not played yet")}
                      </span>
                    </button>
                  ))}
                  {library.length > RECENT_COUNT && (
                    <button
                      onClick={() => useAppStore.getState().setAppMode("library")}
                      className="press"
                      style={{
                        pointerEvents: "all",
                        alignSelf: "center",
                        padding: "6px 12px",
                        borderRadius: 10,
                        border: "1.5px solid var(--color-line)",
                        background: "var(--color-surface-2)",
                        color: "var(--color-text-muted)",
                        fontSize: 11,
                        fontWeight: 600,
                        fontFamily: "inherit",
                        cursor: "pointer",
                      }}
                    >
                      All {library.length} songs →
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* What the app opens */}
                  <div
                    className="start-formats"
                    style={{
                      flexWrap: "wrap",
                      justifyContent: "center",
                      gap: 6,
                      maxWidth: 340,
                    }}
                  >
                    {FORMAT_CHIPS.map(([label, title, scan]) => (
                      <span
                        key={label}
                        title={scan && !HAS_SERVER ? NO_SERVER : title}
                        style={{
                          opacity: scan && !HAS_SERVER ? 0.45 : undefined,
                          pointerEvents: "all",
                          cursor: "default",
                          padding: "3px 9px",
                          borderRadius: 10,
                          fontSize: 11,
                          fontWeight: 500,
                          color: "var(--color-text-muted)",
                          border: "1.5px solid var(--color-line)",
                          background: "var(--color-surface-2)",
                        }}
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                </>
              )}

              <div className="start-do">
                {/* Primary CTA */}
                <ImportFileButton onClick={() => fileInputRef.current?.click()} />

                <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
                  or <span className="start-drop">drag &amp; drop anywhere, </span>
                  <button
                    data-testid="paste-music"
                    onClick={() => useAppStore.getState().setPasteOpen(true)}
                    title="Paste music written as text: ABC notation or MusicXML"
                    style={textLink}
                  >
                    paste ABC or MusicXML
                  </button>
                  <span className="start-drop">,</span> or{" "}
                  <button
                    data-testid="try-demo"
                    onClick={onDemo}
                    title="Open the demo piece: Minuet in G major, BWV Anh. 114 (J. S. Bach, attr. C. Petzold)"
                    style={textLink}
                  >
                    try a demo piece
                  </button>
                </span>
              </div>
            </div>
          )}
        </Balloon>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImport(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// ── Error toast ───────────────────────────────────────────────────────────────
// Shown whenever loadError is non-null. An error stays until dismissed with ✕
// (it may hold setup steps to follow); a notice goes away on its own.

function ErrorToast({
  message,
  onDismiss,
  tone = "error",
  action,
}: {
  message: string;
  onDismiss: () => void;
  /** "info": a message that isn't a failure, in the accent colour */
  tone?: "error" | "info";
  /** What to do about it. It stays until then, or until dismissed */
  action?: { label: string; onClick: () => void };
}) {
  const stays = !!action;
  useEffect(() => {
    if (tone !== "info" || stays) return;
    const t = setTimeout(onDismiss, 6_000);
    return () => clearTimeout(t);
  }, [message, onDismiss, tone, stays]);

  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      style={{
        position: "fixed",
        bottom: 88, // above the transport bar
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2000,
        maxWidth: 520,
        width: "calc(100% - 32px)",
        background: "var(--color-surface)",
        border:
          tone === "info"
            ? "1.5px solid var(--color-line)"
            : "1px solid color-mix(in srgb, var(--color-danger) 50%, transparent)",
        borderRadius: 10,
        boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
        padding: "10px 14px",
        display: "flex",
        alignItems: action ? "center" : "flex-start",
        gap: 10,
        fontSize: 12,
        color: "var(--color-text)",
        lineHeight: 1.5,
      }}
    >
      {/* Warning / info icon */}
      <span
        style={{
          color: tone === "info" ? "var(--color-accent-text)" : "var(--color-danger-text)",
          fontSize: 16,
          lineHeight: 1.2,
          flexShrink: 0,
        }}
      >
        {tone === "info" ? "♪" : "⚠"}
      </span>
      <span style={{ flex: 1, wordBreak: "break-word" }}>
        {message.split("\n").map((line, i) => (
          <span key={i}>
            {line}
            {i < message.split("\n").length - 1 && <br />}
          </span>
        ))}
        {installingHelps(message) && (
          <>
            {" "}
            <InstallLink />
          </>
        )}
      </span>
      {action && <DialogButton onClick={action.onClick}>{action.label}</DialogButton>}
      <button
        onClick={onDismiss}
        aria-label={tone === "info" ? "Dismiss" : "Dismiss error"}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--color-text-muted)",
          fontSize: 16,
          lineHeight: 1,
          flexShrink: 0,
          padding: "0 2px",
        }}
      >
        ✕
      </button>
    </div>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────

const LibraryIcon = () => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4 4v16M9 4v16" />
    <path d="M14 5l4 15" />
  </svg>
);

/** Notes going up, one step at a time */
const ExercisesIcon = () => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 20h5v-5h5v-5h5V5h3" />
  </svg>
);

const StatsIcon = () => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M5 20V12M12 20V5M19 20v-9" />
  </svg>
);

const PracticeIcon = () => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M8 5v9M12 5v9M16 5v9" />
  </svg>
);

const SunIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2v-2H2v2zm18 0h2v-2h-2v2zM11 2v2h2V2h-2zm0 18v2h2v-2h-2zM5.64 6.35 4.22 4.93a1 1 0 0 0-1.41 1.41l1.41 1.42 1.42-1.41zM18.36 17.65l1.42 1.41a1 1 0 0 0 1.41-1.41l-1.41-1.42-1.42 1.42zM5.64 17.66l-1.42 1.41a1 1 0 0 1-1.41-1.41l1.41-1.42 1.42 1.42zM19.78 4.93l-1.42 1.42-1.41-1.42 1.42-1.41a1 1 0 0 1 1.41 1.41z" />
  </svg>
);
const MoonIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z" />
  </svg>
);
const GearIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);
