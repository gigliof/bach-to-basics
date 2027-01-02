import { refreshToUpdate, useAppUpdate } from "../utils/appUpdate";
import { appFile } from "../utils/site";
import { type ComponentType, lazy, Suspense, useCallback, useEffect, useState } from "react";
import { FallingNotesView } from "../components/FallingNotes/FallingNotesView";
import { HeardKeys } from "../components/PianoKeyboard/HeardKeys";
import { PianoKeyboardView } from "../components/PianoKeyboard/PianoKeyboardView";
import { SheetMusicView } from "../components/SheetMusic/SheetMusicView";
import { TransportControls } from "../components/Transport/TransportControls";
import type { Beside } from "../components/Transport/toolItems";
import { SettingsPanel } from "../components/Settings/SettingsPanel";
import { DevicePanel } from "../components/DevicePanel/DevicePanel";
import { TakeBar } from "../components/Takes/TakeBar";
import { TakesDialogs } from "../components/Takes/TakesDialogs";
import { PractiseBar } from "../components/Test/PractiseBar";
import { TestDialogs } from "../components/Test/TestDialogs";
import { ScanCropDialog } from "../components/ScanCrop/ScanCropDialog";
import { ScorePill } from "../components/ScorePill/ScorePill";
import { openFile } from "../store/openFile";
import { useTakes } from "../store/takes";
import { usePractiseBars } from "../store/practiseBars";
import { useAppState, useAppStore } from "../store/useAppStore";
import { COLOR_PRESET_VALUES } from "../store/settings";
import type { LayoutMode } from "../store/settings";
import { syncEngine } from "../engine/SyncEngine";
import { keyboardHeightFor } from "../utils/keyboardSize";
import { LibraryView } from "../components/Library/LibraryView";
import { ExercisesView } from "../components/Exercises/ExercisesView";
import { CourseBar } from "../components/Exercises/CourseBar";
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
import { openDemo } from "../components/Start/demo";
import { EmptyState } from "../components/Start/StartScreen";
import { ErrorToast } from "../components/Toast/Toast";
import {
  LibraryIcon,
  ExercisesIcon,
  StatsIcon,
  PracticeIcon,
  SunIcon,
  MoonIcon,
  GearIcon,
} from "./practiceIcons";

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
  const listening = useTakes((s) => !!s.listening);
  const practising = usePractiseBars((s) => !!s.session && !s.session.done);
  // The photo / PDF a score was read from, next to it (Sheet view)
  const [originalShown, setOriginalShown] = useState(false);
  // The YouTube video, in the same place: open for this song only, and only
  // while it's in view. `from` is the view to go back to when it closes.
  const [video, setVideo] = useState<{ song: string; from: LayoutMode } | null>(null);

  const {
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

  // Pasting ABC or MusicXML text anywhere (not into a text field) opens it
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA"].includes(t.tagName))) return;
      const pasted = scoreFromText(e.clipboardData?.getData("text") ?? "");
      if (!pasted) return;
      e.preventDefault();
      openFile(new File([pasted.text], pasted.fileName, { type: "text/plain" }));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) openFile(file);
  }, []);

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

      {/* The take being listened to, the hardest bars being practised, or the step of today's routine or of the course */}
      {!focus &&
        (listening ? (
          <TakeBar />
        ) : practising ? (
          <PractiseBar />
        ) : (
          <>
            <RoutineBar />
            <CourseBar />
          </>
        ))}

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
          {!videoShown && !noKeyboard && (
            <div key="kbd" className="relative shrink-0">
              {(settings.keyboardStyle === "3d" || settings.showHands) && !no3D ? (
                <Suspense fallback={<KeyboardPlace />}>
                  <Keyboard3DView onFail={() => setNo3D(true)} />
                </Suspense>
              ) : (
                <PianoKeyboardView />
              )}
              <HeardKeys />
            </div>
          )}
        </div>

        {/* ── Empty state overlay (above the keyboard) ───────────────────── */}
        {/* Not while a song is opening, which takes a moment; reading a photo or a
            recording takes longer, and says so there */}
        {!doc && !starting && (!isLoadingDocument || loadingMessage) && (
          <EmptyState onImport={openFile} />
        )}
      </main>

      {/* ── Library, Exercises and Stats (full screen under the header) ──────────────── */}
      {appMode === "library" && (
        <LibraryView onImport={openFile} onDemo={() => void openDemo(openFile)} />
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
      <TakesDialogs />
      <ScanCropDialog />
      <PasteScoreDialog onImport={openFile} />
      <ChooseTuneDialog />
    </div>
  );
}
