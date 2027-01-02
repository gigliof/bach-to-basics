import { useEffect, useRef, useState } from "react";
import { midiToPitch, type MusicDocument } from "@bach-to-basics/shared";
import bus from "../../engine/EventBus";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { VERSION_LABELS } from "../../utils/easierVersions";
import { usePopover } from "../../hooks/usePopover";
import { useMicrophone } from "../../store/microphone";
import { usePractiseBars } from "../../store/practiseBars";
import { useAppState } from "../../store/useAppStore";
import { openFile } from "../../store/openFile";
import { FILE_ACCEPT } from "../../utils/fileKinds";
import { isFlat } from "../../utils/noteSpelling";
import { keyChoiceLabel } from "../../utils/easierKeys";
import { ExportItems } from "./ExportItems";
import { Menu, MenuHeading, MenuItem, MenuLine } from "./Menu";
import { KeyPicker } from "./KeyPicker";
import { VersionPicker } from "./VersionPicker";
import { mainTempo } from "../../utils/sheetEditing";

/** The open song: its name, key and speed, and a menu to import another or export it */
export function SongMenu() {
  const { ref, open, place, toggle, close } = usePopover("left");
  const fileInput = useRef<HTMLInputElement>(null);
  const waiting = useAppState("status").status === "waiting";

  return (
    <div ref={ref} style={{ minWidth: 0, justifySelf: "start", maxWidth: "100%" }}>
      <SongButton open={open} onClick={toggle} />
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

      {place && (
        <Menu place={{ ...place, width: 270 }}>
          <VersionPicker onClose={close} />
          <MenuLine />
          <KeyPicker />
          <MenuLine />
          <ImportItems
            onClose={close}
            onChooseFile={() => fileInput.current?.click()}
            onPaste={() => ref.current?.querySelector("button")?.focus()}
          />
          <MenuLine />
          <ExportItems onClose={close} />
        </Menu>
      )}
    </div>
  );
}

function SongButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const {
    document: doc,
    isLoadingDocument,
    isExportingPdf,
    isExportingMp3,
    isExportingWav,
  } = useAppState(
    "document",
    "isLoadingDocument",
    "isExportingPdf",
    "isExportingMp3",
    "isExportingWav"
  );
  const busy = isLoadingDocument || isExportingPdf || isExportingMp3 || isExportingWav;
  const name = doc?.title ?? "Import a piece";

  return (
    <button
      onClick={onClick}
      className="song-menu touch-hit"
      data-testid="song-menu"
      title={
        doc
          ? `${name}: choose an easier version or key, import another piece, or export this one`
          : "Import a piece"
      }
      aria-label={doc ? `${name}: version, key, import and export` : name}
      aria-haspopup="menu"
      aria-expanded={open}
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
          <SongStatus />
        </span>
      </span>
      <span style={{ display: "flex", flexShrink: 0, color: "var(--color-text-muted)" }}>
        {busy ? <SpinnerIcon /> : <ChevronIcon />}
      </span>
    </button>
  );
}

/** Under the name: what's going on, or the song's version, key and speed */
function SongStatus() {
  const {
    document: doc,
    status,
    settings,
    tempoMultiplier,
  } = useAppState("document", "status", "settings", "tempoMultiplier");
  const { isLoadingDocument, loadingMessage, loadingProgress } = useAppState(
    "isLoadingDocument",
    "loadingMessage",
    "loadingProgress"
  );
  const played = usePlayedNote();
  // (bars practised in steps are scored, so the microphone stays out of them)
  const practising = usePractiseBars((s) => !!s.session);
  const listening = useMicrophone((s) => s.status === "on") && !practising;

  if (isLoadingDocument) {
    const percent = loadingProgress ? `, ${Math.round(loadingProgress * 100)}%` : "";
    return `${loadingMessage || "Opening"}${percent}`;
  }
  if (!doc) return "Or drop a file anywhere";

  const now = status === "waiting" ? (listening ? "Listening" : "Waiting") : played;
  const version = doc.version && VERSION_LABELS[doc.version];
  const bpm = mainTempo(doc.tempoMap, doc.ppq);
  const about = [
    keyLabel(doc, settings.transposeSemitones, settings.useFlats),
    bpm && `${Math.round(bpm * tempoMultiplier)} BPM`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      {now !== null && <Accent>{now}</Accent>}
      {now !== null && (version || about) && " · "}
      {version && <Accent>{version}</Accent>}
      {version && about && " · "}
      {about}
    </>
  );
}

/** With Transpose on, the key it's played (and drawn) in, and the written one */
function keyLabel({ keySignature }: MusicDocument, transpose: number, useFlats: boolean) {
  if (!keySignature) return null;
  const written = keyChoiceLabel(keySignature, 0, useFlats);
  if (!transpose) return written;
  return `${keyChoiceLabel(keySignature, transpose, useFlats)} (from ${written})`;
}

const Accent = ({ children }: { children: React.ReactNode }) => (
  <span style={{ color: "var(--color-accent-text)", fontWeight: 600 }}>{children}</span>
);

function ImportItems({
  onClose,
  onChooseFile,
  onPaste,
}: {
  onClose: () => void;
  onChooseFile: () => void;
  onPaste: () => void;
}) {
  const { setPasteOpen } = useAppState("setPasteOpen");
  return (
    <>
      <MenuHeading>Import</MenuHeading>
      <MenuItem
        label="Choose a file"
        sublabel=""
        title="Open MIDI, MusicXML, ABC, PDF or photo of sheet music (PNG/JPG), or an audio recording (MP3/WAV/etc.)"
        enabled
        onClick={() => {
          onClose();
          onChooseFile();
        }}
      />
      <MenuItem
        label="Paste ABC or MusicXML"
        sublabel=""
        title="Paste music written as text"
        enabled
        onClick={() => {
          onClose();
          onPaste();
          setPasteOpen(true);
        }}
      />
    </>
  );
}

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
