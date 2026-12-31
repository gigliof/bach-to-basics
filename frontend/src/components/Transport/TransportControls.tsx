import { useAppState, useAppStore } from "../../store/useAppStore";
import { syncEngine } from "../../engine/SyncEngine";
import { usePopover } from "../../hooks/usePopover";
import { ChipBtn } from "./ChipBtn";
import { formatTime } from "../../utils/formatTime";
import { ProgressBar } from "./ProgressBar";
import { SongMenu } from "./SongMenu";
import { ToolsMenu, type ToolsMenuProps } from "./ToolsMenu";

export function TransportControls(tools: ToolsMenuProps) {
  const {
    status,
    tempoMultiplier,
    loopStart,
    loopEnd,
    waitMode,
    videoOn,
    document: doc,
    play,
    pause,
    stop,
    setTempoMultiplier,
    setLoopPoints,
    setWaitMode,
    setMetronome,
    settings,
    testState,
  } = useAppState(
    "status",
    "tempoMultiplier",
    "loopStart",
    "loopEnd",
    "waitMode",
    "videoOn",
    "document",
    "play",
    "pause",
    "stop",
    "setTempoMultiplier",
    "setLoopPoints",
    "setWaitMode",
    "setMetronome",
    "settings",
    "testState"
  );
  const testRunning = testState?.phase === "running";

  const {
    ref: speedRef,
    open: speedOpen,
    place: speedPlace,
    toggle: toggleSpeed,
  } = usePopover("right");

  const total = doc?.totalDuration ?? 0;
  const loopActive = loopStart !== null && loopEnd !== null;
  const isPlaying = status === "playing";
  const isPaused = status === "paused";
  const isStopped = status === "stopped";

  const toggleHand = (hand: "left" | "right") => {
    const next = new Set(settings.activeHands);
    if (next.has(hand)) {
      if (next.size > 1) next.delete(hand);
    } else next.add(hand);
    useAppStore.getState().setActiveHands(next);
  };

  const now = () => useAppStore.getState().currentSeconds;
  const startLoop = () => {
    const start = now();
    const end = Math.min(total, start + 30);
    setLoopPoints(start, end > start ? end : total);
  };
  const clearLoop = () => setLoopPoints(null, null);
  const setLoopA = () => {
    if (loopEnd !== null) setLoopPoints(Math.min(now(), loopEnd - 1), loopEnd);
  };
  const setLoopB = () => {
    if (loopStart !== null) setLoopPoints(loopStart, Math.max(now(), loopStart + 1));
  };

  return (
    <div
      className="transport flex flex-col flex-shrink-0 select-none"
      style={{
        borderTop: "1.5px solid var(--color-line)",
        background: "var(--color-surface)",
        // So the play button doesn't touch the edge of the window (here: a global
        // reset in index.css zeroes padding utilities)
        padding:
          "0 max(12px, var(--safe-right)) var(--transport-bottom) max(12px, var(--safe-left))",
      }}
    >
      <ProgressBar />

      {/* ── Controls row ──────────────────────────────────────────────────── */}
      <div
        className="items-center min-w-0"
        // The song, playback in the middle, practice on the right; where they
        // don't fit so, playback gives up the middle rather than overlap.
        // The padding (cancelled by the margin) gives the buttons' touch areas
        // room: this row scrolls sideways, so it clips anything outside its box
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(130px, 1fr) auto minmax(max-content, 1fr)",
          gap: 12,
          overflowX: "auto",
          scrollbarWidth: "none",
          padding: "4px 0 var(--transport-row-bottom)",
          // To the left, so the song's name lines up with the time above it
          margin: "-4px 0 -8px -8px",
        }}
      >
        <SongMenu />

        {/* ── Zone 2: Playback controls ───────────────────────── */}
        <div className="flex items-center shrink-0" style={{ gap: 4 }}>
          <Btn
            onClick={stop}
            title="Stop and return to start"
            aria-label="Stop"
            disabled={isStopped}
          >
            <StopIcon />
          </Btn>
          <Btn
            onClick={() => syncEngine.skipBy(-10)}
            title="Skip back 10 seconds"
            aria-label="Skip back 10 seconds"
            disabled={!doc}
          >
            <SkipBackIcon />
          </Btn>
          <Btn
            primary
            onClick={isPlaying ? pause : () => play()}
            title={isPlaying ? "Pause" : isPaused ? "Resume" : "Play"}
            aria-label={isPlaying ? "Pause" : isPaused ? "Resume playback" : "Play"}
            disabled={!doc}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </Btn>
          <Btn
            onClick={() => syncEngine.skipBy(10)}
            title="Skip forward 10 seconds"
            aria-label="Skip forward 10 seconds"
            disabled={!doc}
          >
            <SkipFwdIcon />
          </Btn>
        </div>

        <div className="flex items-center" style={{ gap: 4, justifySelf: "end" }}>
          {/* ── Zone 4: Hands ───────────────────────────────────── */}
          <div className="flex items-center shrink-0" style={{ gap: 5 }}>
            {(["left", "right"] as const).map((h) => {
              const active = settings.activeHands.has(h);
              const isLeft = h === "left";
              return (
                <button
                  key={h}
                  onClick={() => toggleHand(h)}
                  title={`${active ? "Mute" : "Unmute"} ${h} hand`}
                  aria-label={`${active ? "Mute" : "Unmute"} ${h} hand`}
                  aria-pressed={active}
                  className="text-xs font-bold transition-all touch-hit"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 10,
                    cursor: "pointer",
                    fontFamily: "inherit",
                    ...(active
                      ? {
                          background: isLeft
                            ? "var(--color-left-hand-subtle)"
                            : "var(--color-right-hand-subtle)",
                          color: isLeft
                            ? "var(--color-left-hand-text)"
                            : "var(--color-right-hand-text)",
                          border: isLeft
                            ? "1.5px solid var(--color-line)"
                            : "1.5px solid var(--color-line)",
                        }
                      : {
                          background: "var(--color-surface-2)",
                          color: "var(--color-text-muted)",
                          border: "1.5px solid var(--color-line)",
                          opacity: 0.5,
                        }),
                  }}
                >
                  {isLeft ? "L" : "R"}
                </button>
              );
            })}
          </div>

          <Divider />

          {/* ── Zone 5: Practice tools ──────────────────────────── */}
          <div className="flex items-center shrink-0" style={{ gap: 4 }}>
            {/* A test is played straight through: Wait is switched off for the run
              (and restored afterwards), so the button can't be used meanwhile. */}
            <ChipBtn
              active={waitMode && !videoOn}
              onClick={() => setWaitMode(!waitMode)}
              disabled={testRunning || videoOn}
              title={
                testRunning
                  ? "Wait is off during a test"
                  : videoOn
                    ? "A video can't wait for you: hide it to use Wait"
                    : "Pause until you play the correct note"
              }
              aria-label="Wait mode"
              aria-pressed={waitMode && !videoOn}
            >
              <WaitIcon /> <span className="hidden min-[900px]:inline">Wait</span>
            </ChipBtn>

            {/* ── A / Loop / B - single compound grouped control ── */}
            <div
              className="flex items-center shrink-0"
              style={{
                border: "1.5px solid var(--color-line)",
                borderRadius: 10,
                background: "var(--color-surface-2)",
              }}
            >
              {/* A marker */}
              <button
                onClick={setLoopA}
                disabled={!loopActive}
                title="Set loop start (A) to current position"
                aria-label="Set loop start to current position"
                className="touch-hit loop-mark"
                style={{
                  height: 30,
                  padding: "0 8px",
                  background: "transparent",
                  border: "none",
                  borderRight: "1.5px solid var(--color-line)",
                  color: loopActive ? "var(--color-accent-text)" : "var(--color-text-muted)",
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: "inherit",
                  cursor: loopActive ? "pointer" : "default",
                  opacity: loopActive ? 1 : 0.5,
                  transition: "all 0.12s",
                }}
              >
                A
              </button>

              {/* Loop toggle (middle) */}
              <button
                onClick={loopActive ? clearLoop : startLoop}
                disabled={!doc}
                title={loopActive ? "Clear loop" : "Start A/B loop from current position"}
                aria-label={loopActive ? "Clear loop" : "Start loop"}
                className="touch-hit hit-inner"
                aria-pressed={loopActive}
                style={{
                  height: 30,
                  padding: "0 9px",
                  background: loopActive ? "var(--color-accent-subtle)" : "transparent",
                  border: "none",
                  color: loopActive ? "var(--color-accent-text)" : "var(--color-text-muted)",
                  fontSize: 11,
                  fontWeight: 500,
                  fontFamily: "inherit",
                  cursor: doc ? "pointer" : "default",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  transition: "all 0.12s",
                }}
              >
                <LoopIcon />
                {loopActive ? (
                  `${formatTime(loopStart!)}-${formatTime(loopEnd!)}`
                ) : (
                  <span className="hidden min-[900px]:inline">Loop</span>
                )}
              </button>

              {/* B marker */}
              <button
                onClick={setLoopB}
                disabled={!loopActive}
                title="Set loop end (B) to current position"
                aria-label="Set loop end to current position"
                className="touch-hit loop-mark"
                style={{
                  height: 30,
                  padding: "0 8px",
                  background: "transparent",
                  border: "none",
                  borderLeft: "1.5px solid var(--color-line)",
                  color: loopActive ? "var(--color-accent-text)" : "var(--color-text-muted)",
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: "inherit",
                  cursor: loopActive ? "pointer" : "default",
                  opacity: loopActive ? 1 : 0.5,
                  transition: "all 0.12s",
                }}
              >
                B
              </button>
            </div>

            <ChipBtn
              active={settings.metronomeEnabled && !videoOn}
              disabled={videoOn}
              onClick={() => setMetronome(!settings.metronomeEnabled)}
              title={
                videoOn
                  ? "The metronome can't follow a video: hide it first"
                  : "Metronome (auto-syncs to MIDI BPM)"
              }
              aria-label="Toggle metronome"
              aria-pressed={settings.metronomeEnabled && !videoOn}
            >
              <MetronomeIcon />
            </ChipBtn>

            {/* ── Speed chip with popover ─────────────────────────── */}
            <div className="relative shrink-0" ref={speedRef}>
              <ChipBtn
                active={tempoMultiplier !== 1.0 || speedOpen}
                onClick={toggleSpeed}
                title="Playback speed"
                aria-label="Playback speed"
                aria-expanded={speedOpen}
              >
                <SpeedIcon />
                {`${Math.round(tempoMultiplier * 100)}%`}
              </ChipBtn>

              {speedPlace && (
                <div
                  style={{
                    ...speedPlace,
                    width: 220,
                    background: "var(--color-surface)",
                    border: "1.5px solid var(--color-line)",
                    borderRadius: 10,
                    boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
                    zIndex: 100,
                    padding: "12px 14px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 10,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text)" }}>
                      Playback speed
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "var(--color-accent-text)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {Math.round(tempoMultiplier * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={200}
                    step={5}
                    value={Math.round(tempoMultiplier * 100)}
                    onChange={(e) => setTempoMultiplier(Number(e.target.value) / 100)}
                    aria-label="Playback speed"
                    style={{ width: "100%", accentColor: "var(--color-accent)" }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 10,
                      color: "var(--color-text-muted)",
                      marginTop: 4,
                    }}
                  >
                    <span>25%</span>
                    <span>100%</span>
                    <span>200%</span>
                  </div>
                  {tempoMultiplier !== 1.0 && (
                    <button
                      onClick={() => setTempoMultiplier(1.0)}
                      style={{
                        marginTop: 10,
                        width: "100%",
                        background: "var(--color-surface-2)",
                        border: "1.5px solid var(--color-line)",
                        borderRadius: 6,
                        color: "var(--color-accent-text)",
                        fontSize: 11,
                        fontWeight: 600,
                        fontFamily: "inherit",
                        padding: "5px 0",
                        cursor: "pointer",
                      }}
                    >
                      Reset to 100%
                    </button>
                  )}
                </div>
              )}
            </div>

            <ToolsMenu {...tools} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Btn({
  onClick,
  title,
  "aria-label": ariaLabel,
  children,
  primary,
  disabled,
}: {
  onClick: () => void;
  title?: string;
  "aria-label"?: string;
  children: React.ReactNode;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={`t-btn${primary ? " primary press" : ""}`}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Divider() {
  return (
    <div
      className="shrink-0"
      style={{ width: 1, height: 20, background: "var(--color-border)", margin: "0 2px" }}
    />
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────
const PlayIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 5v14l11-7z" />
  </svg>
);
const PauseIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
  </svg>
);
const StopIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
    <rect x="5" y="5" width="14" height="14" rx="1" />
  </svg>
);
const SkipBackIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z" />
    <text x="12" y="16" fontSize="7" fontWeight="bold" textAnchor="middle" fontFamily="inherit">
      10
    </text>
  </svg>
);
const SkipFwdIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
    <path d="M18 13c0 3.31-2.69 6-6 6s-6-2.69-6-6 2.69-6 6-6v4l5-5-5-5v4c-4.42 0-8 3.58-8 8s3.58 8 8 8 8-3.58 8-8h-2z" />
    <text x="12" y="16" fontSize="7" fontWeight="bold" textAnchor="middle" fontFamily="inherit">
      10
    </text>
  </svg>
);
const WaitIcon = () => (
  <svg width="10" height="10" viewBox="0 0 20 20" fill="currentColor">
    <rect x="3.5" y="10" width="13" height="7" rx="1.5" />
    <rect x="4" y="2.5" width="2.5" height="9" rx="1.25" />
    <rect x="7.5" y="1" width="2.5" height="10.5" rx="1.25" />
    <rect x="11" y="1.5" width="2.5" height="10" rx="1.25" />
    <rect x="14" y="4" width="2.5" height="7.5" rx="1.25" />
  </svg>
);

const LoopIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.68 14.72 20 13.41 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.32 9.28 4 10.59 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z" />
  </svg>
);

const SpeedIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
    <path d="M7 2v11h3v9l7-12h-4l4-8z" />
  </svg>
);

const MetronomeIcon = () => (
  <svg
    width="10"
    height="10"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M10 2L2 18h16L10 2z" />
    <line x1="10" y1="15" x2="13.5" y2="6" />
  </svg>
);
