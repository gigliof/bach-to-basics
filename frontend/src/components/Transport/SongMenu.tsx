import { useEffect, useRef, useState } from "react";
import { midiToPitch } from "@bach-to-basics/shared";
import bus from "../../engine/EventBus";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { VERSION_LABELS } from "../../utils/easierVersions";
import { usePopover } from "../../hooks/usePopover";
import { INSTRUMENT_LABELS, useAppState, useAppStore } from "../../store/useAppStore";
import { FILE_ACCEPT, fileKind, unsupportedFileMessage } from "../../utils/fileKinds";
import { isFlat } from "../../utils/noteSpelling";
import { printScore } from "../../utils/printScore";
import { keyChoiceLabel } from "../../utils/easierKeys";
import { Menu, MenuHeading, MenuItem, MenuLine } from "./Menu";
import { KeyPicker } from "./KeyPicker";
import { VersionPicker } from "./VersionPicker";
import { mainTempo } from "../../utils/sheetEditing";

/** The open song: its name, key and speed, and a menu to import another or export it */
export function SongMenu() {
  const {
    document: doc,
    status,
    settings,
    tempoMultiplier,
    loadMidiFile,
    loadMusicXmlFile,
    openScanFile,
    loadAudioFile,
    setPasteOpen,
    isLoadingDocument,
    loadingMessage,
    loadingProgress,
    exportMidi,
    exportMusicXml,
    exportPdf,
    exportMp3,
    exportWav,
    isExportingPdf,
    isExportingMp3,
    isExportingWav,
  } = useAppState(
    "document",
    "status",
    "settings",
    "tempoMultiplier",
    "loadMidiFile",
    "loadMusicXmlFile",
    "openScanFile",
    "loadAudioFile",
    "setPasteOpen",
    "isLoadingDocument",
    "loadingMessage",
    "loadingProgress",
    "exportMidi",
    "exportMusicXml",
    "exportPdf",
    "exportMp3",
    "exportWav",
    "isExportingPdf",
    "isExportingMp3",
    "isExportingWav"
  );
  const {
    ref: menuRef,
    open: menuOpen,
    place: menuPlace,
    toggle: toggleMenu,
    close: closeMenu,
  } = usePopover("left");
  const fileInput = useRef<HTMLInputElement>(null);
  const played = usePlayedNote();

  const openFile = (file: File) => {
    const kind = fileKind(file.name);
    if (kind === "midi") void loadMidiFile(file);
    else if (kind === "musicxml") void loadMusicXmlFile(file);
    else if (kind === "abc") void useAppStore.getState().loadAbcFile(file);
    else if (kind === "scan") openScanFile(file);
    else if (kind === "audio") void loadAudioFile(file);
    else useAppStore.setState({ loadError: unsupportedFileMessage(file.name) });
  };

  const { transposeSemitones, useFlats } = settings;
  const bpm = doc && mainTempo(doc.tempoMap, doc.ppq);
  // With Transpose on, the key it's played (and drawn) in, and the written one
  const key =
    doc?.keySignature &&
    (transposeSemitones
      ? `${keyChoiceLabel(doc.keySignature, transposeSemitones, useFlats)} (from ${keyChoiceLabel(doc.keySignature, 0, useFlats)})`
      : keyChoiceLabel(doc.keySignature, 0, useFlats));
  const about = [key, bpm && `${Math.round(bpm * tempoMultiplier)} BPM`].filter(Boolean);
  const version = doc?.version && VERSION_LABELS[doc.version];
  const waiting = status === "waiting";
  const busy = isLoadingDocument || isExportingPdf || isExportingMp3 || isExportingWav;
  const name = doc?.title ?? "Import a piece";

  return (
    <div ref={menuRef} style={{ minWidth: 0, justifySelf: "start", maxWidth: "100%" }}>
      <button
        onClick={toggleMenu}
        className="song-menu touch-hit"
        data-testid="song-menu"
        title={
          doc
            ? `${name}: choose an easier version or key, import another piece, or export this one`
            : "Import a piece"
        }
        aria-label={doc ? `${name}: version, key, import and export` : name}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <span style={{ minWidth: 0 }}>
          <span className="truncate title-hand" style={{ display: "block", fontSize: 18 }}>
            {name}
          </span>
          <span
            className="truncate"
            style={{
              display: "block",
              fontSize: 11,
              color: "var(--color-text-muted)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {isLoadingDocument ? (
              `${loadingMessage || "Opening"}${loadingProgress ? `, ${Math.round(loadingProgress * 100)}%` : ""}`
            ) : !doc ? (
              "Or drop a file anywhere"
            ) : (
              <>
                {waiting && <Accent>Waiting</Accent>}
                {!waiting && played !== null && <Accent>{played}</Accent>}
                {(waiting || played !== null) && (version || about.length > 0) && " · "}
                {version && <Accent>{version}</Accent>}
                {version && about.length > 0 && " · "}
                {about.join(" · ")}
              </>
            )}
          </span>
        </span>
        <span style={{ display: "flex", flexShrink: 0, color: "var(--color-text-muted)" }}>
          {busy ? <SpinnerIcon /> : <ChevronIcon />}
        </span>
      </button>
      <span className="sr-only" role="status">
        {waiting ? "Waiting for you to play the correct note" : ""}
      </span>
      <input
        ref={fileInput}
        type="file"
        accept={FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openFile(f);
          e.target.value = "";
        }}
      />

      {menuPlace && (
        <Menu place={{ ...menuPlace, width: 270 }}>
          <VersionPicker onClose={closeMenu} />
          <MenuLine />
          <KeyPicker />
          <MenuLine />
          <MenuHeading>Import</MenuHeading>
          <MenuItem
            label="Choose a file"
            sublabel=""
            title="Open MIDI, MusicXML, ABC, PDF or photo of sheet music (PNG/JPG), or an audio recording (MP3/WAV/etc.)"
            enabled
            onClick={() => {
              closeMenu();
              fileInput.current?.click();
            }}
          />
          <MenuItem
            label="Paste ABC or MusicXML"
            sublabel=""
            title="Paste music written as text"
            enabled
            onClick={() => {
              closeMenu();
              menuRef.current?.querySelector("button")?.focus();
              setPasteOpen(true);
            }}
          />
          <MenuLine />
          <MenuHeading>
            Export
            {doc && transposeSemitones !== 0 && (
              <span data-testid="export-transposed">
                {" · "}
                {transposedLabel(doc.keySignature, transposeSemitones, useFlats)}
              </span>
            )}
          </MenuHeading>
          <MenuItem
            label="MIDI"
            sublabel=".midi"
            enabled={!!doc?.midiBuffer}
            onClick={() => {
              exportMidi();
              closeMenu();
            }}
            disabledReason="No MIDI data in this document"
          />
          <MenuItem
            label="MusicXML"
            sublabel=".musicxml"
            enabled={!!doc?.musicXml}
            onClick={() => {
              exportMusicXml();
              closeMenu();
            }}
            disabledReason="No MusicXML data in this document"
          />
          <MenuItem
            label="PDF sheet music"
            sublabel={isExportingPdf ? "rendering" : ".pdf"}
            enabled={!!doc?.musicXml && !isExportingPdf}
            onClick={() => {
              void exportPdf();
              closeMenu();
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
              closeMenu();
              void printScore();
            }}
            disabledReason="No sheet music in this document"
          />
          <MenuItem
            label="MP3 audio"
            sublabel={
              isExportingMp3
                ? "rendering"
                : `.mp3 · ${INSTRUMENT_LABELS[settings.instrument] ?? INSTRUMENT_LABELS.grand}`
            }
            enabled={!!doc?.notes?.length && !isExportingMp3}
            onClick={() => {
              void exportMp3();
              closeMenu();
            }}
            disabledReason={!doc?.notes?.length ? "No notes to render" : "Already rendering an MP3"}
          />
          <MenuItem
            label="WAV audio"
            sublabel={
              isExportingWav
                ? "rendering"
                : `.wav · ${INSTRUMENT_LABELS[settings.instrument] ?? INSTRUMENT_LABELS.grand}`
            }
            enabled={!!doc?.notes?.length && !isExportingWav}
            onClick={() => {
              void exportWav();
              closeMenu();
            }}
            disabledReason={!doc?.notes?.length ? "No notes to render" : "Already rendering a WAV"}
          />
        </Menu>
      )}
    </div>
  );
}

const Accent = ({ children }: { children: React.ReactNode }) => (
  <span style={{ color: "var(--color-accent-text)", fontWeight: 600 }}>{children}</span>
);

/** The name of the note just played on the piano, for two seconds */
function usePlayedNote(): string | null {
  const flats = useFlatPitches();
  const [midi, setMidi] = useState<number | null>(null);
  useEffect(() => {
    let timer = 0;
    const onNote = ({ midi }: { midi: number }) => {
      setMidi(midi);
      clearTimeout(timer);
      timer = window.setTimeout(() => setMidi(null), 2000);
    };
    bus.on("input:note:on", onNote as never);
    return () => {
      bus.off("input:note:on", onNote as never);
      clearTimeout(timer);
    };
  }, []);
  return midi === null ? null : midiToPitch(midi, isFlat(flats, midi));
}

/** The Export menu's note when Transpose is on: every format is in the new key */
function transposedLabel(
  keySignature: { key: string; scale: "major" | "minor" } | null | undefined,
  semitones: number,
  useFlats: boolean
): string {
  if (keySignature) return `in ${keyChoiceLabel(keySignature, semitones, useFlats)} (transposed)`;
  return `transposed ${semitones > 0 ? "+" : ""}${semitones} semitones`;
}

const ChevronIcon = () => (
  <svg
    width="10"
    height="10"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 15l6-6 6 6" />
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
