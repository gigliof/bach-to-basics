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
import { SettingsPanel } from "../components/Transport/SettingsPanel";
import { DevicePanel } from "../components/DevicePanel/DevicePanel";
import { TestDialogs } from "../components/Test/TestDialogs";
import { ScanCropDialog } from "../components/ScanCrop/ScanCropDialog";
import { ScorePill } from "../components/ScorePill/ScorePill";
import { useAppStore } from "../store/useAppStore";
import type { LayoutMode } from "../store/useAppStore";
import bus from "../engine/EventBus";
import { midiToPitch, keySignatureToLabel } from "@bach-to-basics/shared";
import { syncEngine } from "../engine/SyncEngine";
import { FILE_ACCEPT, fileKind, unsupportedFileMessage } from "../utils/fileKinds";
import { transposeKeyName } from "../utils/sheetTranspose";
import { isFlat } from "../utils/noteSpelling";
import { useFlatPitches } from "../hooks/useFlatPitches";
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
import { FocusControls, FocusIcon } from "../components/Focus/FocusMode";
import { useFocusMode } from "../hooks/useFocusMode";
import { importedSongs, relativeDay, visibleSongs } from "../store/library";

const TAB_LABELS: Record<LayoutMode, string> = {
  piano: "Piano",
  falling: "Notes",
  sheet: "Sheet",
  all: "All",
};

const TAB_TITLES: Record<LayoutMode, string> = {
  piano: "Show only the piano keyboard view",
  falling: "Show only the falling notes view",
  sheet: "Show only the sheet music view",
  all: "Show all views at once",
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
  // The photo / PDF a score was read from, next to it (Sheet view)
  const [originalShown, setOriginalShown] = useState(false);
  // The YouTube video, in the same place: open for this song only
  const [videoFor, setVideoFor] = useState<string | null>(null);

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
    document: doc,
    isLoadingDocument,
    appMode,
    setAppMode,
  } = useAppStore();

  // Pre-warm sample loading so piano keys respond with minimal latency.
  // Sample fetch (CDN) does NOT need a user gesture - just creates an
  // AudioContext (suspended) and downloads samples in the background.
  useEffect(() => {
    syncEngine.audio.load().catch(() => {});
    const preWarm = () => syncEngine.audio.load().catch(() => {});
    document.addEventListener("pointermove", preWarm, { once: true });
    return () => document.removeEventListener("pointermove", preWarm);
  }, []);

  // Wake both audio contexts (Tone.js + smplr) on the FIRST real user gesture.
  // The pre-warm above creates contexts before any gesture, so browser autoplay
  // policy keeps them suspended. Without this, no sound ever plays.
  useEffect(() => {
    let woken = false;
    const wake = () => {
      if (woken) return;
      woken = true;
      syncEngine.wakeAudio();
    };
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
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
      if (kind === "midi") loadMidiFile(file);
      else if (kind === "musicxml") loadMusicXmlFile(file);
      else if (kind === "abc") void useAppStore.getState().loadAbcFile(file);
      else if (kind === "scan") openScanFile(file);
      else if (kind === "audio") loadAudioFile(file);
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
  const testing = useAppStore((s) => s.testState?.phase === "running");
  const hasSheet = !!(doc?.musicXml || doc?.mxlBuffer);
  const videoShown = !!doc && videoFor === doc.id && layoutMode === "sheet";
  const setLayout = (mode: LayoutMode) => {
    updateSettings({ layoutMode: mode });
    setAppMode("practice");
  };

  return (
    <div
      className="flex flex-col h-screen"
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
          utilities, so spacing here comes from gap, which it doesn't touch) */}
      <header
        className="flex-shrink-0 flex items-center gap-1.5 min-[900px]:gap-3"
        style={{
          // Hidden, not removed, in focus mode: everything keeps its state
          display: focus ? "none" : undefined,
          position: "relative",
          height: 44,
          background: "var(--color-surface)",
          borderBottom: "1px solid var(--color-border)",
          paddingLeft: 10,
          paddingRight: 10,
        }}
      >
        {/* Left: gradient logo + app name → links to GitHub repo */}
        <a
          href="https://github.com/gigliof/bach-to-basics"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 shrink-0"
          style={{ textDecoration: "none" }}
          aria-label="Bach to Basics on GitHub"
        >
          <div
            role="img"
            aria-hidden="true"
            className="flex items-center justify-center shrink-0 select-none"
            style={{
              width: 32,
              height: 32,
              background: "linear-gradient(135deg, #7c3aed 0%, #9333ea 100%)",
              borderRadius: 8,
              boxShadow: "0 3px 10px rgba(147,51,234,0.45)",
            }}
          >
            <PianoKeysIcon />
          </div>
          {/* Typographic pun: "Bach" and "Basics" bold, "to" muted */}
          {/* Name hidden below 1400 px (logo only) so the modes keep their labels
              and the view tabs their place in the centre */}
          <span
            className="hidden min-[1400px]:inline"
            style={{ fontSize: 15, whiteSpace: "nowrap", letterSpacing: "-0.3px", lineHeight: 1 }}
          >
            <span style={{ fontWeight: 700, color: "var(--color-text)" }}>Bach</span>
            <span style={{ fontWeight: 400, color: "var(--color-text-muted)", margin: "0 3px" }}>
              to
            </span>
            <span style={{ fontWeight: 700, color: "var(--color-text)" }}>Basics</span>
            <span className="sr-only"> on GitHub</span>
          </span>
        </a>

        {/* App modes: what the screen is for. Practice is the default; a score
            editor (Edit) will join this switcher, and each
            mode brings its own controls in the centre of the header and its own
            toolbar at the bottom. Styled apart from the view tabs (selected =
            raised, not purple) so the two levels don't read as one. */}
        <div
          role="tablist"
          aria-label="Mode"
          className="flex items-center shrink-0"
          style={{
            padding: 3,
            background: "var(--color-surface-2)",
            borderRadius: 999,
            border: "1px solid var(--color-border)",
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
                  borderRadius: 999,
                  border: "none",
                  background: active ? "var(--color-segment-raised)" : "transparent",
                  color: active ? "var(--color-text)" : "var(--color-text-muted)",
                  boxShadow: active ? "0 1px 4px rgba(0,0,0,0.14)" : "none",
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
          <div className="flex flex-none items-center min-[1180px]:absolute min-[1180px]:left-1/2 min-[1180px]:-translate-x-1/2">
            {/* Extra space from the mode switcher, only while they sit side by side */}
            <span aria-hidden="true" className="min-[1180px]:hidden" style={{ width: 8 }} />
            <div
              role="radiogroup"
              aria-label="View"
              className="flex items-center"
              style={{
                padding: 3,
                background: "var(--color-surface-2)",
                borderRadius: 999,
                border: "1px solid var(--color-border)",
              }}
            >
              {(["piano", "falling", "sheet", "all"] as LayoutMode[]).map((mode) => (
                <button
                  key={mode}
                  role="radio"
                  aria-checked={layoutMode === mode}
                  onClick={() => setLayout(mode)}
                  title={TAB_TITLES[mode]}
                  aria-label={TAB_TITLES[mode]}
                  className="transition-all font-semibold touch-hit hit-seg"
                  style={{
                    padding: "4px 12px",
                    fontSize: 12,
                    borderRadius: 999,
                    border: "none",
                    background: layoutMode === mode ? "var(--color-accent)" : "transparent",
                    color:
                      layoutMode === mode ? "var(--color-on-accent)" : "var(--color-text-muted)",
                    boxShadow:
                      layoutMode === mode
                        ? "0 0 12px color-mix(in srgb, var(--color-accent) 35%, transparent)"
                        : "none",
                    cursor: "pointer",
                  }}
                >
                  {TAB_LABELS[mode]}
                </button>
              ))}
            </div>
            {/* The photo or PDF this score was read from, beside it */}
            {doc?.original && (
              <>
                <span aria-hidden="true" style={{ width: 6 }} />
                <button
                  onClick={() => {
                    const show = !(originalShown && layoutMode === "sheet");
                    if (show) setVideoFor(null);
                    if (show && layoutMode !== "sheet") setLayout("sheet");
                    setOriginalShown(show);
                  }}
                  title="The photo or PDF this was read from, next to the sheet music"
                  aria-label="Show the original next to the sheet music"
                  aria-pressed={originalShown && layoutMode === "sheet"}
                  data-testid="original-toggle"
                  className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
                  style={{
                    width: 30,
                    height: 30,
                    background:
                      originalShown && layoutMode === "sheet"
                        ? "var(--color-accent-subtle)"
                        : "var(--color-surface-2)",
                    border: `1px solid ${originalShown && layoutMode === "sheet" ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
                    color:
                      originalShown && layoutMode === "sheet"
                        ? "var(--color-accent-text)"
                        : "var(--color-text-muted)",
                  }}
                >
                  <OriginalIcon />
                </button>
              </>
            )}
            {/* A YouTube video to play along with, beside it too */}
            {doc && (
              <>
                <span aria-hidden="true" style={{ width: 6 }} />
                <button
                  onClick={() => {
                    if (!videoShown) {
                      setOriginalShown(false);
                      if (layoutMode !== "sheet") setLayout("sheet");
                    }
                    setVideoFor(videoShown ? null : doc.id);
                  }}
                  disabled={!hasSheet || testing}
                  title={
                    testing
                      ? "Not during a test"
                      : hasSheet
                        ? "Play along with a YouTube video, next to the sheet music"
                        : "A video needs sheet music to go with"
                  }
                  aria-label="Show a video next to the sheet music"
                  aria-pressed={videoShown}
                  data-testid="video-toggle"
                  className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
                  style={{
                    width: 30,
                    height: 30,
                    background: videoShown
                      ? "var(--color-accent-subtle)"
                      : "var(--color-surface-2)",
                    border: `1px solid ${videoShown ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
                    color: videoShown ? "var(--color-accent-text)" : "var(--color-text-muted)",
                    opacity: hasSheet && !testing ? 1 : 0.45,
                    cursor: hasSheet && !testing ? "pointer" : "default",
                  }}
                >
                  <VideoIcon />
                </button>
              </>
            )}
            {/* Focus: only the music, full screen */}
            {doc && (
              <>
                <span aria-hidden="true" style={{ width: 6 }} />
                <button
                  onClick={() => setFocus(true)}
                  title="Focus: only the music, full screen (F)"
                  aria-label="Focus mode: show only the music"
                  data-testid="focus-enter"
                  className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
                  style={{
                    width: 30,
                    height: 30,
                    background: "var(--color-surface-2)",
                    border: "1px solid var(--color-border)",
                    color: "var(--color-text-muted)",
                  }}
                >
                  <FocusIcon />
                </button>
              </>
            )}
          </div>
        )}

        {/* Right: live score + MIDI device chip + theme toggle + settings gear */}
        <div className="flex items-center gap-1.5 shrink-0" style={{ marginLeft: "auto" }}>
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
              background: "var(--color-surface-2)",
              border: "1px solid var(--color-border)",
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
              background: "var(--color-surface-2)",
              border: "1px solid var(--color-border)",
              color: "var(--color-text-muted)",
            }}
          >
            <GearIcon />
          </button>
        </div>
      </header>

      {/* The step of today's routine being practised, if any */}
      {!focus && <RoutineBar />}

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
            // "all": one continuous glow on the whole column (sheet + falling
            // read transparently over it), so there's no seam and the overall
            // tone matches the other views (whose panes carry the same glow).
            // Anchored just above the piano (calc(100% - keyboard height)) so the
            // glow's brightest point lands where the other views' do - otherwise
            // it sits behind the opaque keybed and reads slightly dimmer (visible
            // in dark mode, where the purple contrasts more).
            background:
              layoutMode === "all"
                ? "radial-gradient(ellipse at 50% calc(100% - 160px), var(--color-accent-wash) 0%, transparent 65%), var(--color-notes-bg)"
                : undefined,
          }}
        >
          {/* Piano-only mode: decorative backdrop above the keyboard */}
          {layoutMode === "piano" && <PianoModeBackground key="piano-bg" />}

          {/* Dedicated Sheet mode: full-height vertical page */}
          {layoutMode === "sheet" &&
            (originalShown && doc?.original ? (
              // Side by side from 900 px, one above the other below (iPad upright)
              <div key="sheet-split" className="original-split">
                <OriginalPanel original={doc.original} onClose={() => setOriginalShown(false)} />
                <SheetMusicView key="sheet-full" />
              </div>
            ) : videoShown ? (
              <div key="sheet-video" className="original-split">
                <VideoPanel key={doc.id} />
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
              style={{ flex: "0 0 32%", minHeight: 130 }}
            >
              <SheetMusicView />
            </div>
          )}

          {/* Falling notes: middle (all) or full (falling). Keyed so it stays
              mounted across the falling<->all toggle (no PixiJS re-init). */}
          {(layoutMode === "falling" || layoutMode === "all") && <FallingNotesView key="falling" />}

          {/* Piano keyboard: always the bottom singleton (keyed). The 3D one
              also stands in for the flat one while the hands are on. */}
          {(settings.keyboardStyle === "3d" || settings.showHands) && !no3D ? (
            <Suspense key="kbd-3d" fallback={<KeyboardPlace />}>
              <Keyboard3DView onFail={() => setNo3D(true)} />
            </Suspense>
          ) : (
            <PianoKeyboardView key="kbd" />
          )}
        </div>

        {/* ── Empty state overlay (above the keyboard) ───────────────────── */}
        {!doc && !isLoadingDocument && <EmptyState onImport={loadFile} />}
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

      {/* ── Transport bar and status bar ───────────────────────────────────── */}
      {/* Under the other modes they're covered, so they're inert there: out of the
          Tab order and hidden from screen readers. */}
      <div inert={appMode !== "practice"} style={{ display: focus ? "none" : "contents" }}>
        <TransportControls />
        <StatusBar />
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
const FORMAT_CHIPS: [string, string][] = [
  ["MIDI", "MIDI file (.mid, .midi): played as it is, with its sheet music made from it"],
  [
    "MusicXML",
    "MusicXML (.musicxml, .xml, .mxl), or MusicXML text pasted: the cleanest sheet music",
  ],
  ["ABC", "ABC notation (.abc), or ABC text pasted: made into sheet music"],
  ["PDF", "PDF of printed sheet music (.pdf): read by Audiveris"],
  ["Photo", "Photo or screenshot of sheet music (PNG, JPG, TIFF, HEIC): read by Audiveris"],
  ["Audio", "Recording (MP3, WAV, M4A, OGG, FLAC, AAC): turned into notes by Basic Pitch"],
];

/** The demo piece bundled with the app (public domain; see NOTICE) */
const DEMO_URL = "/demo.musicxml";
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

/** How many recent songs the start screen offers */
const RECENT_COUNT = 3;

function EmptyState({ onImport }: { onImport: (file: File) => void }) {
  const onDemo = () => void openDemo(onImport);
  const entries = useAppStore((s) => s.library);
  const library = useMemo(() => importedSongs(entries), [entries]);
  const recent = visibleSongs(library, { sort: "recent" }).slice(0, RECENT_COUNT);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Centred in the space above the keyboard, so nothing lands on the keys
  const [keyboardHeight, setKeyboardHeight] = useState(() => keyboardHeightFor(window.innerWidth));
  useEffect(() => {
    const onResize = () => setKeyboardHeight(keyboardHeightFor(window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: keyboardHeight,
        zIndex: 10,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
        textAlign: "center",
        padding: 40,
        pointerEvents: "none",
      }}
    >
      {/* Illustration */}
      <div
        style={{
          width: 72,
          height: 72,
          borderRadius: 18,
          background:
            "linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 25%, transparent) 0%, color-mix(in srgb, var(--color-accent) 10%, transparent) 100%), var(--color-notes-bg)",
          border: "1px solid color-mix(in srgb, var(--color-accent) 25%, transparent)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--color-accent-text)",
        }}
      >
        <MusicNoteIcon />
      </div>

      <div style={{ maxWidth: 300 }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "var(--color-text)", marginBottom: 8 }}>
          {recent.length > 0 ? "Pick up where you left off" : "Open a piece to practise"}
        </div>
        <div style={{ fontSize: 13, color: "var(--color-text-muted)", lineHeight: 1.6 }}>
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
              style={{
                pointerEvents: "all",
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 1,
                width: 176,
                padding: "7px 12px",
                borderRadius: 10,
                border: "1px solid var(--color-border)",
                background: "var(--color-surface)",
                textAlign: "left",
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              <span style={recentLine(12, 600, "var(--color-text)")}>{song.title}</span>
              <span style={recentLine(11, 400, "var(--color-text-muted)")}>
                {song.composer ??
                  (song.playedAt ? `Played ${relativeDay(song.playedAt)}` : "Not played yet")}
              </span>
            </button>
          ))}
          {library.length > RECENT_COUNT && (
            <button
              onClick={() => useAppStore.getState().setAppMode("library")}
              style={{
                pointerEvents: "all",
                alignSelf: "center",
                padding: "6px 12px",
                borderRadius: 999,
                border: "1px solid var(--color-border)",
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
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 6,
              maxWidth: 340,
            }}
          >
            {FORMAT_CHIPS.map(([label, title]) => (
              <span
                key={label}
                title={title}
                style={{
                  pointerEvents: "all",
                  cursor: "default",
                  padding: "3px 9px",
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 500,
                  color: "var(--color-text-muted)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface-2)",
                }}
              >
                {label}
              </span>
            ))}
          </div>
        </>
      )}

      {/* Primary CTA */}
      <ImportFileButton onClick={() => fileInputRef.current?.click()} />

      <span style={{ fontSize: 11, color: "var(--color-text-muted)", marginTop: -10 }}>
        or drag &amp; drop anywhere,{" "}
        <button
          data-testid="paste-music"
          onClick={() => useAppStore.getState().setPasteOpen(true)}
          title="Paste music written as text: ABC notation or MusicXML"
          style={textLink}
        >
          paste ABC or MusicXML
        </button>
        , or{" "}
        <button
          data-testid="try-demo"
          onClick={onDemo}
          title="Open the demo piece: Minuet in G major, BWV Anh. 114 (J. S. Bach, attr. C. Petzold)"
          style={textLink}
        >
          try a demo piece
        </button>
      </span>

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

// ── Piano-mode background ─────────────────────────────────────────────────────
// Mirrors the grid drawn by FallingNotesRenderer so the piano-only view has the
// same dark background + black-key lanes + octave separator lines.

const MIDI_MIN_BG = 21; // A0
const MIDI_MAX_BG = 108; // C8

/** Precompute whiteKeyIndex (cumulative white-key counter per MIDI note). */
function buildWhiteKeyIndex() {
  const isBlk = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);
  const idx = new Array<number>(MIDI_MAX_BG + 1).fill(0);
  let wi = 0;
  for (let m = MIDI_MIN_BG; m <= MIDI_MAX_BG; m++) {
    idx[m] = wi;
    if (!isBlk(m)) wi++;
  }
  return { idx, totalWhite: wi };
}
const { idx: wkIdx, totalWhite: TOTAL_WHITE_BG } = buildWhiteKeyIndex();

function drawPianoGrid(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  if (width === 0 || height === 0) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const isBlk = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);
  const wW = width / TOTAL_WHITE_BG;

  // Clear to transparent - the CSS background on the parent div provides the colour.
  ctx.clearRect(0, 0, width, height);

  // Faint octave separator lines at every C - neutral, works on dark and light
  ctx.fillStyle = "rgba(128,128,144,0.2)";
  for (let m = MIDI_MIN_BG; m <= MIDI_MAX_BG; m++) {
    if (m % 12 === 0 && !isBlk(m)) {
      const x = wkIdx[m] * wW;
      ctx.fillRect(x, 0, 1, height);
    }
  }
}

function PianoModeBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { settings } = useAppStore();

  // Reusable draw callback
  const redraw = useMemo(
    () => () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      drawPianoGrid(canvas);
    },
    []
  );

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
      if (settings.showGrid) redraw();
    });
    ro.observe(container);

    // Initial size
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    if (settings.showGrid) redraw();

    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redraw]);

  // Redraw when showGrid toggles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (settings.showGrid) {
      redraw();
    } else {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [settings.showGrid, redraw]);

  return (
    <div
      ref={containerRef}
      className="flex-1 relative"
      style={{
        minHeight: 0,
        background:
          "radial-gradient(ellipse at 50% 100%, var(--color-accent-wash) 0%, transparent 65%), var(--color-notes-bg)",
        borderTop: "1px solid var(--color-notes-border)",
      }}
    >
      <canvas ref={canvasRef} style={{ display: "block", width: "100%", height: "100%" }} />
    </div>
  );
}

// ── Status bar ────────────────────────────────────────────────────────────────

function StatusBar() {
  const { document: doc, currentSeconds, tempoMultiplier, status, settings } = useAppStore();
  const [lastNote, setLastNote] = useState<number | null>(null);
  const flats = useFlatPitches();
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onNoteOn = ({ midi }: { midi: number; velocity: number }) => {
      setLastNote(midi);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      clearTimerRef.current = setTimeout(() => setLastNote(null), 2000);
    };
    bus.on("input:note:on", onNoteOn as never);
    return () => {
      bus.off("input:note:on", onNoteOn as never);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, []);

  const bpm = doc?.tempoMap[0]?.bpm ?? null;
  const effectiveBpm = bpm ? Math.round(bpm * tempoMultiplier) : null;
  const fmt = (s: number) =>
    `${Math.floor(s / 60)}:${Math.floor(s % 60)
      .toString()
      .padStart(2, "0")}`;
  // With Transpose on, the key it's played (and drawn) in, and the written one
  const keySig = doc?.keySignature
    ? settings.transposeSemitones
      ? `${transposeKeyName(
          doc.keySignature.key,
          doc.keySignature.scale,
          settings.transposeSemitones,
          settings.useFlats
        )} ${doc.keySignature.scale} (from ${keySignatureToLabel(doc.keySignature)})`
      : keySignatureToLabel(doc.keySignature)
    : null;
  const isActive = status === "playing" || status === "paused";

  return (
    <div
      className="flex items-center gap-3 border-t flex-shrink-0 min-w-0"
      style={{
        height: 26,
        background: "var(--color-surface)",
        borderColor: "var(--color-border-subtle)",
        fontSize: 11,
        color: "var(--color-text-muted)",
        fontVariantNumeric: "tabular-nums",
        paddingLeft: 10,
        paddingRight: 12,
      }}
    >
      {doc ? (
        <>
          {isActive && (
            <span
              style={{
                color:
                  status === "playing" ? "var(--color-accent-text)" : "var(--color-text-muted)",
                fontWeight: 600,
                flexShrink: 0,
              }}
            >
              {status === "playing" ? "Playing" : "Paused"}
            </span>
          )}
          <span className="truncate" style={{ minWidth: 0 }}>
            {doc.title}
          </span>
          {keySig && (
            <>
              <Dot />
              <span className="shrink-0">{keySig}</span>
            </>
          )}
          {effectiveBpm !== null && (
            <>
              <Dot />
              <span className="shrink-0">{effectiveBpm} BPM</span>
            </>
          )}
          {lastNote !== null && (
            <>
              <Dot />
              <span className="shrink-0" style={{ color: "var(--color-accent-text)" }}>
                {midiToPitch(lastNote, isFlat(flats, lastNote))}
              </span>
            </>
          )}
        </>
      ) : (
        <span>Drop a file anywhere, or use Import</span>
      )}
      <div className="flex-1 min-w-0" />
      {doc && (
        <span className="shrink-0">
          {fmt(currentSeconds)} / {fmt(doc.totalDuration)}
        </span>
      )}
    </div>
  );
}

const Dot = () => <span style={{ color: "var(--color-separator)" }}>·</span>;

// ── Error toast ───────────────────────────────────────────────────────────────
// Shown whenever loadError is non-null. An error stays until dismissed with ✕
// (it may hold setup steps to follow); a notice goes away on its own.

function ErrorToast({
  message,
  onDismiss,
  tone = "error",
}: {
  message: string;
  onDismiss: () => void;
  /** "info": a message that isn't a failure, in the accent colour */
  tone?: "error" | "info";
}) {
  useEffect(() => {
    if (tone !== "info") return;
    const t = setTimeout(onDismiss, 6_000);
    return () => clearTimeout(t);
  }, [message, onDismiss, tone]);

  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      style={{
        position: "fixed",
        bottom: 68, // above the transport bar
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2000,
        maxWidth: 520,
        width: "calc(100% - 32px)",
        background: "var(--color-surface)",
        border:
          tone === "info"
            ? "1px solid var(--color-accent-subtle-border)"
            : "1px solid rgba(239,68,68,0.5)",
        borderRadius: 10,
        boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
        padding: "10px 14px",
        display: "flex",
        alignItems: "flex-start",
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
      </span>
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

const MusicNoteIcon = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
  </svg>
);

/** Piano keyboard icon: 5 white keys with 3 black keys (C-D-E-F-G pattern) */
const PianoKeysIcon = () => (
  <svg width="18" height="14" viewBox="0 0 17 14" fill="none" aria-hidden="true">
    {/* White keys */}
    <rect x="0" y="0" width="3" height="13" rx="0.5" fill="white" fillOpacity="0.95" />
    <rect x="3.5" y="0" width="3" height="13" rx="0.5" fill="white" fillOpacity="0.95" />
    <rect x="7" y="0" width="3" height="13" rx="0.5" fill="white" fillOpacity="0.95" />
    <rect x="10.5" y="0" width="3" height="13" rx="0.5" fill="white" fillOpacity="0.95" />
    <rect x="14" y="0" width="3" height="13" rx="0.5" fill="white" fillOpacity="0.95" />
    {/* Black keys */}
    <rect x="2" y="0" width="2.5" height="8.5" rx="0.5" fill="rgba(0,0,0,0.5)" />
    <rect x="5.5" y="0" width="2.5" height="8.5" rx="0.5" fill="rgba(0,0,0,0.5)" />
    <rect x="12.5" y="0" width="2.5" height="8.5" rx="0.5" fill="rgba(0,0,0,0.5)" />
  </svg>
);

const SunIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2v-2H2v2zm18 0h2v-2h-2v2zM11 2v2h2V2h-2zm0 18v2h2v-2h-2zM5.64 6.35 4.22 4.93a1 1 0 0 0-1.41 1.41l1.41 1.42 1.42-1.41zM18.36 17.65l1.42 1.41a1 1 0 0 0 1.41-1.41l-1.41-1.42-1.42 1.42zM5.64 17.66l-1.42 1.41a1 1 0 0 1-1.41-1.41l1.41-1.42 1.42 1.42zM19.78 4.93l-1.42 1.42-1.41-1.42 1.42-1.41a1 1 0 0 1 1.41 1.41z" />
  </svg>
);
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

/** A screen with a play mark: the YouTube video */
const VideoIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2" y="5" width="20" height="14" rx="4" />
    <path d="M10 9l5 3-5 3z" />
  </svg>
);

/** A picture: the photo or page the score was read from */
const OriginalIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M21 16l-5-5-9 9" />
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
