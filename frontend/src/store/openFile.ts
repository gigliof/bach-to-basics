import { fileKind, unsupportedFileMessage } from "../utils/fileKinds";
import { useAppStore } from "./useAppStore";

/** Open a file someone chose, dropped or pasted, whatever kind it is */
export function openFile(file: File) {
  const s = useAppStore.getState();
  switch (fileKind(file.name)) {
    case "midi":
      return void s.loadMidiFile(file);
    case "musicxml":
      return void s.loadMusicXmlFile(file);
    case "abc":
      return void s.loadAbcFile(file);
    case "scan":
      return s.openScanFile(file);
    case "audio":
      return void s.loadAudioFile(file);
    default:
      useAppStore.setState({ loadError: unsupportedFileMessage(file.name) });
  }
}
