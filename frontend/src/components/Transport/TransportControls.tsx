import { useEffect, useRef, useState } from "react";
import { printScore } from "../../utils/printScore";
import { useScoreFix } from "../../store/scoreFix";
import { INSTRUMENT_LABELS, useAppStore } from "../../store/useAppStore";
import { syncEngine } from "../../engine/SyncEngine";
import { FILE_ACCEPT, fileKind, unsupportedFileMessage } from "../../utils/fileKinds";
import { isExerciseId } from "../../utils/exerciseId";
import { transposeKeyName } from "../../utils/sheetTranspose";

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${Math.floor(s % 60)
    .toString()
    .padStart(2, "0")}`;
}

export function TransportControls() {
  const {
    status,
    currentSeconds,
    tempoMultiplier,
    loopStart,
    loopEnd,
    waitMode,
    videoOn,
    document: doc,
    play,
    pause,
    stop,
    seek,
    setTempoMultiplier,
    setLoopPoints,
    setWaitMode,
    setMetronome,
    settings,
    loadMidiFile,
    loadMusicXmlFile,
    openScanFile,
    setPasteOpen,
    loadAudioFile,
    isLoadingDocument,
    loadingMessage,
    exportMidi,
    exportMusicXml,
    exportPdf,
    exportMp3,
    exportWav,
    isExportingPdf,
    isExportingMp3,
    isExportingWav,
    isExportingMusicXml,
    testState,
    openTestSetup,
    cancelTest,
    inkMode,
    setInkMode,
  } = useAppStore();
  // Drawing on the score: offered while the sheet music is on screen
  const sheetShown =
    (settings.layoutMode === "sheet" || settings.layoutMode === "all") &&
    !!(doc?.musicXml || doc?.mxlBuffer);
  const testRunning = testState?.phase === "running";
  const { fixing, setFixing } = useScoreFix();
  // (Not before its notes are in: they'd come without what was fixed)
  const canFix = !!doc?.musicXml && doc.notes.length > 0 && !isExerciseId(doc.id) && !testRunning;

  const [speedOpen, setSpeedOpen] = useState(false);
  const [speedRect, setSpeedRect] = useState<{ bottom: number; right: number } | null>(null);
  const speedContainerRef = useRef<HTMLDivElement>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importRect, setImportRect] = useState<{ bottom: number; left: number } | null>(null);
  const importContainerRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportRect, setExportRect] = useState<{ bottom: number; left: number } | null>(null);
  const exportContainerRef = useRef<HTMLDivElement>(null);

  // When opening, capture fixed position so popover escapes the overflow:auto container
  const toggleSpeed = () => {
    if (!speedOpen && speedContainerRef.current) {
      const r = speedContainerRef.current.getBoundingClientRect();
      setSpeedRect({ bottom: window.innerHeight - r.top + 8, right: window.innerWidth - r.right });
    }
    setSpeedOpen((v) => !v);
  };

  const toggleExport = () => {
    if (!exportOpen && exportContainerRef.current) {
      const r = exportContainerRef.current.getBoundingClientRect();
      setExportRect({ bottom: window.innerHeight - r.top + 8, left: r.left });
    }
    setExportOpen((v) => !v);
  };

  const toggleImport = () => {
    if (!importOpen && importContainerRef.current) {
      const r = importContainerRef.current.getBoundingClientRect();
      setImportRect({ bottom: window.innerHeight - r.top + 8, left: r.left });
    }
    setImportOpen((v) => !v);
  };

  // Close import popover on outside click
  useEffect(() => {
    if (!importOpen) return;
    const handler = (e: MouseEvent) => {
      if (!importContainerRef.current?.contains(e.target as Node)) setImportOpen(false);
    };
    // Escape closes it and puts focus back on the button that opened it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setImportOpen(false);
      importContainerRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [importOpen]);

  // Close export popover on outside click
  useEffect(() => {
    if (!exportOpen) return;
    const handler = (e: MouseEvent) => {
      if (!exportContainerRef.current?.contains(e.target as Node)) setExportOpen(false);
    };
    // Escape closes it and puts focus back on the button that opened it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setExportOpen(false);
      exportContainerRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  // Close speed popover on outside click
  useEffect(() => {
    if (!speedOpen) return;
    const handler = (e: MouseEvent) => {
      if (!speedContainerRef.current?.contains(e.target as Node)) setSpeedOpen(false);
    };
    // Escape closes it and puts focus back on the button that opened it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSpeedOpen(false);
      speedContainerRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [speedOpen]);

  const openFile = (file: File) => {
    const kind = fileKind(file.name);
    if (kind === "midi") loadMidiFile(file);
    else if (kind === "musicxml") loadMusicXmlFile(file);
    else if (kind === "abc") void useAppStore.getState().loadAbcFile(file);
    else if (kind === "scan") openScanFile(file);
    else if (kind === "audio") loadAudioFile(file);
    else useAppStore.setState({ loadError: unsupportedFileMessage(file.name) });
  };

  const total = doc?.totalDuration ?? 0;
  const progress = total > 0 ? Math.min(1, currentSeconds / total) : 0;
  const loopActive = loopStart !== null && loopEnd !== null;
  const isPlaying = status === "playing";
  const isPaused = status === "paused";
  const isStopped = status === "stopped";

  // Progress bar: click or drag (mouse, finger, Pencil) to move through the
  // piece. Playback pauses while dragging and carries on from where you let go;
  // seeks are batched to one per frame so a fast drag stays smooth.
  const drag = useRef<{ resume: boolean; frame: number | null; to: number } | null>(null);
  const positionAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * total;
  };
  const seekSoon = (to: number) => {
    const d = drag.current;
    if (!d) return;
    d.to = to;
    if (d.frame === null)
      d.frame = requestAnimationFrame(() => {
        if (!drag.current) return;
        drag.current.frame = null;
        seek(drag.current.to);
      });
  };
  const onProgressDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!total || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = useAppStore.getState().status;
    const resume = s === "playing" || s === "waiting";
    if (resume) useAppStore.getState().pause();
    drag.current = { resume, frame: null, to: 0 };
    seekSoon(positionAt(e));
  };
  const onProgressMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current) seekSoon(positionAt(e));
  };
  const onProgressUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.frame !== null) cancelAnimationFrame(d.frame);
    if (e.type !== "pointercancel") seek(positionAt(e));
    if (d.resume) useAppStore.getState().play();
  };
  const toggleHand = (hand: "left" | "right") => {
    const next = new Set(settings.activeHands);
    if (next.has(hand)) {
      if (next.size > 1) next.delete(hand);
    } else next.add(hand);
    useAppStore.getState().setActiveHands(next);
  };

  const startLoop = () => {
    const start = currentSeconds;
    const end = Math.min(total, start + 30);
    setLoopPoints(start, end > start ? end : total);
  };
  const clearLoop = () => setLoopPoints(null, null);
  const setLoopA = () => {
    if (loopEnd !== null) setLoopPoints(Math.min(currentSeconds, loopEnd - 1), loopEnd);
  };
  const setLoopB = () => {
    if (loopStart !== null) setLoopPoints(loopStart, Math.max(currentSeconds, loopStart + 1));
  };

  return (
    <div
      className="flex flex-col gap-1.5 pt-2 pb-2 flex-shrink-0 select-none"
      style={{
        borderTop: "1px solid var(--color-border)",
        background: "var(--color-surface)",
        paddingLeft: 12,
        paddingRight: 12,
      }}
    >
      {/* ── Progress bar ──────────────────────────────────────────────────── */}
      <div className="flex items-center gap-2" style={{ marginLeft: -12, marginRight: -12 }}>
        <span
          className="text-xs tabular-nums w-9 shrink-0 text-right"
          style={{ color: "var(--color-text-muted)", paddingLeft: 12 }}
          aria-label="current time"
        >
          {formatTime(currentSeconds)}
        </span>

        {/* Enlarged hit area (vertical padding) around the visual bar */}
        <div
          className="flex-1 relative cursor-pointer"
          // touch-action none: a finger drag scrubs instead of scrolling the page
          style={{ padding: "8px 0", margin: "-8px 0", touchAction: "none" }}
          onPointerDown={onProgressDown}
          onPointerMove={onProgressMove}
          onPointerUp={onProgressUp}
          onPointerCancel={onProgressUp}
          role="slider"
          aria-label="Playback position"
          aria-valuenow={Math.round(progress * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="relative rounded-full"
            style={{ height: 6, background: "var(--color-surface-3)" }}
          >
            {/* Loop region */}
            {loopActive && total > 0 && (
              <div
                className="absolute top-0 h-full"
                style={{
                  left: `${(loopStart! / total) * 100}%`,
                  width: `${((loopEnd! - loopStart!) / total) * 100}%`,
                  background: "var(--color-accent)",
                  opacity: 0.25,
                }}
              />
            )}
            {/* Playhead fill */}
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${progress * 100}%`, background: "var(--color-accent)" }}
            />
            {/* Thumb - clamped so it never bleeds outside the track */}
            <div
              style={{
                position: "absolute",
                top: "50%",
                left: `clamp(7px, ${progress * 100}%, calc(100% - 7px))`,
                transform: "translate(-50%, -50%)",
                width: 14,
                height: 14,
                borderRadius: "50%",
                background: "white",
                boxShadow: "0 0 0 2px var(--color-accent), 0 1px 4px rgba(0,0,0,0.3)",
                pointerEvents: "none",
              }}
            />
          </div>
        </div>

        <span
          className="text-xs tabular-nums w-9 shrink-0"
          style={{ color: "var(--color-text-muted)", paddingRight: 12 }}
          aria-label="total duration"
        >
          {formatTime(total)}
        </span>
      </div>

      {/* ── Controls row ──────────────────────────────────────────────────── */}
      <div
        className="flex items-center min-w-0"
        // The padding (cancelled by the margin) gives the buttons' touch areas
        // room: this row scrolls sideways, so it clips anything outside its box
        style={{
          gap: 6,
          overflowX: "auto",
          scrollbarWidth: "none",
          padding: "4px 0 8px",
          margin: "-4px 0 -8px",
        }}
      >
        {/* ── Zone 1: File import - accent-styled to stand out ── */}
        <div ref={importContainerRef} style={{ position: "relative", flexShrink: 0 }}>
          <button
            onClick={toggleImport}
            className="touch-hit"
            title="Open MIDI, MusicXML, ABC, PDF or photo of sheet music (PNG/JPG), or an audio recording (MP3/WAV/etc.)"
            aria-label="Import a piece"
            aria-haspopup="menu"
            aria-expanded={importOpen}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              height: 32,
              padding: "0 12px",
              borderRadius: 7,
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
              fontFamily: "inherit",
              flexShrink: 0,
              background: "color-mix(in srgb, var(--color-accent) 14%, transparent)",
              border: "1px solid color-mix(in srgb, var(--color-accent) 35%, transparent)",
              color: "var(--color-accent-text)",
              transition: "background 0.12s",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background =
                "color-mix(in srgb, var(--color-accent) 24%, transparent)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background =
                "color-mix(in srgb, var(--color-accent) 14%, transparent)";
            }}
          >
            {isLoadingDocument ? <SpinnerIcon /> : <UploadIcon />}
            {isLoadingDocument && loadingMessage ? (
              <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
                {loadingMessage}
              </span>
            ) : (
              <span>Import</span>
            )}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept={FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              e.target.value = "";
            }}
          />
          {importOpen && importRect && (
            <div role="menu" style={{ ...popoverMenu, ...importRect }}>
              <MenuItem
                label="Choose a file…"
                sublabel=""
                title="Open a file from this device"
                enabled
                onClick={() => {
                  setImportOpen(false);
                  importInputRef.current?.click();
                }}
              />
              <MenuItem
                label="Paste ABC or MusicXML…"
                sublabel=""
                title="Paste music written as text"
                enabled
                onClick={() => {
                  setImportOpen(false);
                  importContainerRef.current?.querySelector("button")?.focus();
                  setPasteOpen(true);
                }}
              />
            </div>
          )}
        </div>

        {/* ── Zone 1b: Export dropdown - visually paired with Import (same accent style) ── */}
        <div ref={exportContainerRef} style={{ position: "relative", flexShrink: 0 }}>
          <button
            onClick={toggleExport}
            title={
              doc ? "Save the current score in another format" : "Load a file to enable export"
            }
            aria-label="Export current score"
            className="touch-hit"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            disabled={!doc}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              height: 32,
              width: 32,
              padding: 0,
              borderRadius: 7,
              cursor: doc ? "pointer" : "not-allowed",
              flexShrink: 0,
              background: doc
                ? "color-mix(in srgb, var(--color-accent) 14%, transparent)"
                : "var(--color-surface-2)",
              border: doc
                ? "1px solid color-mix(in srgb, var(--color-accent) 35%, transparent)"
                : "1px solid var(--color-border)",
              color: doc ? "var(--color-accent-text)" : "var(--color-text-muted)",
              opacity: doc ? 1 : 0.55,
              transition: "background 0.12s",
              fontFamily: "inherit",
            }}
            onMouseEnter={(e) => {
              if (doc)
                (e.currentTarget as HTMLElement).style.background =
                  "color-mix(in srgb, var(--color-accent) 24%, transparent)";
            }}
            onMouseLeave={(e) => {
              if (doc)
                (e.currentTarget as HTMLElement).style.background =
                  "color-mix(in srgb, var(--color-accent) 14%, transparent)";
            }}
          >
            {isExportingPdf || isExportingMp3 || isExportingWav || isExportingMusicXml ? (
              <SpinnerIcon />
            ) : (
              <DownloadIcon />
            )}
          </button>
          {exportOpen && exportRect && (
            <div role="menu" style={{ ...popoverMenu, ...exportRect }}>
              {settings.transposeSemitones !== 0 && (
                <div
                  data-testid="export-transposed"
                  style={{
                    padding: "4px 10px 6px",
                    fontSize: 11,
                    color: "var(--color-text-muted)",
                    borderBottom: "1px solid var(--color-border)",
                    marginBottom: 2,
                  }}
                >
                  {transposedLabel(
                    doc?.keySignature,
                    settings.transposeSemitones,
                    settings.useFlats
                  )}
                </div>
              )}
              <MenuItem
                label="MIDI"
                sublabel=".midi"
                enabled={!!doc?.midiBuffer}
                onClick={() => {
                  exportMidi();
                  setExportOpen(false);
                }}
                disabledReason="No MIDI data in this document"
              />
              <MenuItem
                label="MusicXML"
                sublabel={isExportingMusicXml ? "converting..." : ".musicxml"}
                enabled={!!doc?.musicXml && !isExportingMusicXml}
                onClick={() => {
                  void exportMusicXml();
                  setExportOpen(false);
                }}
                disabledReason={
                  !doc?.musicXml
                    ? "No MusicXML data in this document"
                    : "Already converting the MusicXML"
                }
              />
              <MenuItem
                label="PDF sheet music"
                sublabel={isExportingPdf ? "rendering..." : ".pdf"}
                enabled={!!doc?.musicXml && !isExportingPdf}
                onClick={() => {
                  void exportPdf();
                  setExportOpen(false);
                }}
                disabledReason={
                  !doc?.musicXml ? "No MusicXML data in this document" : "Already rendering a PDF"
                }
              />
              <MenuItem
                label="Print"
                sublabel="with annotations"
                title="Print the sheet music as it is on screen, with your annotations (or save it as a PDF from the print dialog)"
                enabled={!!(doc?.musicXml || doc?.mxlBuffer)}
                onClick={() => {
                  setExportOpen(false);
                  void printScore();
                }}
                disabledReason="No sheet music in this document"
              />
              <MenuItem
                label="MP3 audio"
                sublabel={
                  isExportingMp3
                    ? "rendering..."
                    : `.mp3 · ${INSTRUMENT_LABELS[settings.instrument] ?? INSTRUMENT_LABELS.grand}`
                }
                enabled={!!doc?.notes?.length && !isExportingMp3}
                onClick={() => {
                  void exportMp3();
                  setExportOpen(false);
                }}
                disabledReason={
                  !doc?.notes?.length ? "No notes to render" : "Already rendering an MP3"
                }
              />
              <MenuItem
                label="WAV audio"
                sublabel={
                  isExportingWav
                    ? "rendering..."
                    : `.wav · ${INSTRUMENT_LABELS[settings.instrument] ?? INSTRUMENT_LABELS.grand}`
                }
                enabled={!!doc?.notes?.length && !isExportingWav}
                onClick={() => {
                  void exportWav();
                  setExportOpen(false);
                }}
                disabledReason={
                  !doc?.notes?.length ? "No notes to render" : "Already rendering a WAV"
                }
              />
            </div>
          )}
        </div>

        <Divider />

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

        <Divider />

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
                  borderRadius: 7,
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
                          ? "1px solid var(--color-left-hand-subtle-border)"
                          : "1px solid var(--color-right-hand-subtle-border)",
                      }
                    : {
                        background: "var(--color-surface-2)",
                        color: "var(--color-text-muted)",
                        border: "1px solid var(--color-border)",
                        opacity: 0.5,
                      }),
                }}
              >
                {isLeft ? "L" : "R"}
              </button>
            );
          })}
        </div>

        {/* Spacer */}
        <div className="flex-1 min-w-0" />

        {/* ── Zone 5: Practice tools ──────────────────────────── */}
        <div className="flex items-center shrink-0" style={{ gap: 4 }}>
          {/* In the toolbar, not floating over the score, so it never covers
              the music; the drawing tools open on the sheet */}
          {sheetShown && (
            <ChipBtn
              testId="ink-toggle"
              active={inkMode}
              onClick={() => setInkMode(!inkMode)}
              title="Draw on the score with the Pencil or the mouse"
              aria-label="Draw on the score"
              aria-pressed={inkMode}
            >
              {/* Icons only below 900 px (iPad in portrait), as in the header,
                  so the whole bar fits */}
              <PenIcon /> <span className="hidden min-[900px]:inline">Draw</span>
            </ChipBtn>
          )}
          {sheetShown && (
            <ChipBtn
              testId="fix-toggle"
              active={fixing}
              onClick={() => setFixing(!fixing)}
              disabled={!canFix}
              title={
                canFix
                  ? "Fix a note on the score that was read or written wrong"
                  : doc && isExerciseId(doc.id)
                    ? "Notes can be fixed in your own songs, not in the app's exercises"
                    : "Notes can't be fixed yet: the score isn't ready to play, or a test is running"
              }
              aria-label="Fix notes on the score"
              aria-pressed={fixing}
            >
              <FixIcon /> <span className="hidden min-[900px]:inline">Fix</span>
            </ChipBtn>
          )}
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
            <WaitIcon /> Wait
          </ChipBtn>

          <ChipBtn
            active={testRunning}
            onClick={testRunning ? cancelTest : openTestSetup}
            disabled={!doc || doc.notes.length === 0 || videoOn}
            title={
              testRunning
                ? "Cancel the test"
                : videoOn
                  ? "Hide the video to take a test"
                  : "Play the piece once and get a score"
            }
            aria-label={testRunning ? "Cancel test" : "Test"}
            aria-pressed={testRunning}
          >
            <TestIcon /> {testRunning ? "Testing…" : "Test"}
          </ChipBtn>

          {/* ── A / Loop / B - single compound grouped control ── */}
          <div
            className="flex items-center shrink-0"
            style={{
              border: "1px solid var(--color-border)",
              borderRadius: 7,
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
                borderRight: "1px solid var(--color-border)",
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
              {loopActive ? `${formatTime(loopStart!)}-${formatTime(loopEnd!)}` : "Loop"}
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
                borderLeft: "1px solid var(--color-border)",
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
            <MetronomeIcon /> <span className="hidden min-[900px]:inline">Metronome</span>
          </ChipBtn>

          {/* ── Speed chip with popover ─────────────────────────── */}
          <div className="relative shrink-0" ref={speedContainerRef}>
            <ChipBtn
              active={tempoMultiplier !== 1.0 || speedOpen}
              onClick={toggleSpeed}
              title="Playback speed"
              aria-label="Playback speed"
              aria-pressed={speedOpen}
            >
              <SpeedIcon />
              {tempoMultiplier !== 1.0 ? `${Math.round(tempoMultiplier * 100)}%` : "Speed"}
            </ChipBtn>

            {speedOpen && speedRect && (
              <div
                style={{
                  position: "fixed",
                  bottom: speedRect.bottom,
                  right: speedRect.right,
                  width: 220,
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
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
                      border: "1px solid var(--color-border)",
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
        </div>

        {/* Waiting status pill */}
        {status === "waiting" && (
          <span
            className="text-xs animate-pulse ml-1 shrink-0"
            style={{ color: "var(--color-accent-text)" }}
            aria-live="polite"
            aria-label="Waiting for you to play the correct note"
          >
            ● Waiting…
          </span>
        )}
      </div>
    </div>
  );
}

/** The Export menu's note when Transpose is on: every format is in the new key */
function transposedLabel(
  keySignature: { key: string; scale: "major" | "minor" } | null | undefined,
  semitones: number,
  useFlats: boolean
): string {
  if (keySignature)
    return `In ${transposeKeyName(keySignature.key, keySignature.scale, semitones, useFlats)} ${keySignature.scale} (transposed)`;
  return `Transposed ${semitones > 0 ? "+" : ""}${semitones} semitones`;
}

/** The box of the Import and Export menus, above their button (`fixed`: it
 *  escapes the row, which clips) */
const popoverMenu: React.CSSProperties = {
  position: "fixed",
  zIndex: 1100,
  minWidth: 180,
  padding: 6,
  background: "var(--color-surface)",
  border: "1px solid var(--color-border)",
  borderRadius: 8,
  boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
  display: "flex",
  flexDirection: "column",
  gap: 2,
};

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
      className={`t-btn${primary ? " primary" : ""}`}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function ChipBtn({
  testId,
  active,
  onClick,
  title,
  "aria-label": ariaLabel,
  "aria-pressed": ariaPressed,
  children,
  disabled,
}: {
  testId?: string;
  active: boolean;
  onClick: () => void;
  title?: string;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      aria-pressed={ariaPressed}
      disabled={disabled}
      className="flex items-center gap-1 text-xs font-medium transition-all shrink-0 touch-hit"
      style={{
        height: 32,
        borderRadius: 7,
        padding: "0 8px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        fontFamily: "inherit",
        ...(active
          ? {
              background: "var(--color-accent-subtle)",
              color: "var(--color-accent-text)",
              border: "1px solid var(--color-accent-subtle-border)",
            }
          : {
              background: "var(--color-surface-2)",
              color: "var(--color-text-muted)",
              border: "1px solid var(--color-border)",
            }),
      }}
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

// ── Sub-components ───────────────────────────────────────────────────────────

function MenuItem({
  label,
  sublabel,
  enabled,
  onClick,
  disabledReason,
  title,
}: {
  label: string;
  sublabel: string;
  enabled: boolean;
  onClick: () => void;
  disabledReason?: string;
  /** In place of "Save as <sublabel>" */
  title?: string;
}) {
  return (
    <button
      role="menuitem"
      onClick={enabled ? onClick : undefined}
      disabled={!enabled}
      title={enabled ? (title ?? `Save as ${sublabel}`) : disabledReason}
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
        padding: "8px 10px",
        background: "transparent",
        border: "none",
        borderRadius: 5,
        cursor: enabled ? "pointer" : "not-allowed",
        opacity: enabled ? 1 : 0.45,
        color: "var(--color-text)",
        fontSize: 13,
        fontWeight: 500,
        fontFamily: "inherit",
        textAlign: "left",
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => {
        if (enabled) (e.currentTarget as HTMLElement).style.background = "var(--color-surface-2)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = "transparent";
      }}
    >
      <span>{label}</span>
      <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{sublabel}</span>
    </button>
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
const UploadIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5v-2z" />
  </svg>
);
const DownloadIcon = () => (
  // Vertical mirror of UploadIcon - same stem width, same bar at bottom, arrow flipped.
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M9 4h6v6h4l-7 7-7-7h4v-6zm-4 14h14v2H5v-2z" />
  </svg>
);
const SpinnerIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ animation: "spin 1s linear infinite" }}
  >
    <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z" />
  </svg>
);

/** A note with an arrow up and one down */
const FixIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <ellipse cx="6.5" cy="18" rx="4" ry="3" fill="currentColor" />
    <path d="M10.5 18V4" />
    <path d="M19 5v14M16 8l3-3 3 3M16 16l3 3 3-3" />
  </svg>
);

const PenIcon = () => (
  <svg
    width="11"
    height="11"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M17 3l4 4L8 20l-5 1 1-5L17 3z" />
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

const TestIcon = () => (
  <svg width="11" height="11" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M7 2a1 1 0 0 0-1 1H4.5A1.5 1.5 0 0 0 3 4.5v13A1.5 1.5 0 0 0 4.5 19h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 15.5 3H14a1 1 0 0 0-1-1H7zm0 1.5h6V5H7V3.5zm6.03 5.47a.75.75 0 0 1 0 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-1.5-1.5a.75.75 0 1 1 1.06-1.06l.97.97 2.97-2.97a.75.75 0 0 1 1.06 0z" />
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
