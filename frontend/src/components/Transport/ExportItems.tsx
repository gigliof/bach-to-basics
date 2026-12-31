/** In the song's menu: every format it can be saved in */
import { INSTRUMENT_LABELS, useAppState } from "../../store/useAppStore";
import { keyChoiceLabel } from "../../utils/easierKeys";
import { printScore } from "../../utils/printScore";
import { MenuHeading, MenuItem, type MenuItemProps } from "./Menu";

export function ExportItems({ onClose }: { onClose: () => void }) {
  const { document: doc, settings } = useAppState("document", "settings");
  const { transposeSemitones, useFlats } = settings;
  return (
    <>
      <MenuHeading>
        Export
        {doc && transposeSemitones !== 0 && (
          <span data-testid="export-transposed">
            {" · "}
            {transposedLabel(doc.keySignature, transposeSemitones, useFlats)}
          </span>
        )}
      </MenuHeading>
      {useFormats().map(({ onClick, ...format }) => (
        <MenuItem
          key={format.label}
          {...format}
          onClick={() => {
            onClose();
            onClick();
          }}
        />
      ))}
    </>
  );
}

function useFormats(): MenuItemProps[] {
  const { document: doc, settings } = useAppState("document", "settings");
  const { exportMidi, exportMusicXml, exportPdf, isExportingPdf } = useAppState(
    "exportMidi",
    "exportMusicXml",
    "exportPdf",
    "isExportingPdf"
  );
  const { exportMp3, exportWav, isExportingMp3, isExportingWav } = useAppState(
    "exportMp3",
    "exportWav",
    "isExportingMp3",
    "isExportingWav"
  );
  const instrument = INSTRUMENT_LABELS[settings.instrument] ?? INSTRUMENT_LABELS.grand;

  /** What takes a while to make: not twice at once */
  const slow = (extension: string, has: boolean, busy: boolean, missing: string, name: string) => ({
    sublabel: busy ? "rendering" : extension,
    enabled: has && !busy,
    disabledReason: has ? `Already rendering ${name}` : missing,
  });
  const noXml = "No MusicXML data in this document";
  const hasNotes = !!doc?.notes.length;

  return [
    {
      label: "MIDI",
      sublabel: ".midi",
      enabled: !!doc?.midiBuffer,
      disabledReason: "No MIDI data in this document",
      onClick: exportMidi,
    },
    {
      label: "MusicXML",
      sublabel: ".musicxml",
      enabled: !!doc?.musicXml,
      disabledReason: noXml,
      onClick: exportMusicXml,
    },
    {
      label: "PDF sheet music",
      ...slow(".pdf", !!doc?.musicXml, isExportingPdf, noXml, "a PDF"),
      onClick: () => void exportPdf(),
    },
    {
      label: "Print",
      sublabel: "with annotations",
      title:
        "Print the sheet music as it is on screen, with your annotations (or save it as a PDF from the print dialog)",
      enabled: !!(doc?.musicXml || doc?.mxlBuffer),
      disabledReason: "No sheet music in this document",
      onClick: () => void printScore(),
    },
    {
      label: "MP3 audio",
      ...slow(`.mp3 · ${instrument}`, hasNotes, isExportingMp3, "No notes to render", "an MP3"),
      onClick: () => void exportMp3(),
    },
    {
      label: "WAV audio",
      ...slow(`.wav · ${instrument}`, hasNotes, isExportingWav, "No notes to render", "a WAV"),
      onClick: () => void exportWav(),
    },
  ];
}

/** When Transpose is on: every format is in the new key */
function transposedLabel(
  keySignature: { key: string; scale: "major" | "minor" } | null | undefined,
  semitones: number,
  useFlats: boolean
): string {
  if (keySignature) return `in ${keyChoiceLabel(keySignature, semitones, useFlats)} (transposed)`;
  return `transposed ${semitones > 0 ? "+" : ""}${semitones} semitones`;
}
