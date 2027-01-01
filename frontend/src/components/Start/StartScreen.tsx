/** What the app shows before a song is open: Bach, Import, recent songs and the file types */
import { NO_SERVER } from "../../utils/askServer";
import { openDemo } from "./demo";
import { HAS_SERVER } from "../../utils/site";
import { Bach } from "../Bach/Bach";
import { Balloon } from "../Bach/Balloon";
import { useEffect, useRef, useState, useMemo } from "react";
import { useAppStore } from "../../store/useAppStore";
import { FILE_ACCEPT } from "../../utils/fileKinds";
import { keyboardHeightFor } from "../../utils/keyboardSize";
import { ImportFileButton } from "../ImportFileButton/ImportFileButton";
import { useSmallWindow } from "../../hooks/usePhone";
import { importedSongs, relativeDay, visibleSongs } from "../../store/library";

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

export function EmptyState({ onImport }: { onImport: (file: File) => void }) {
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
