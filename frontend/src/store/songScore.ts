/** The notes of a score, and the sheet music of notes: here, or by the server */
import { syncEngine } from "../engine/SyncEngine";
import type { MusicDocument } from "@bach-to-basics/shared";
import { askServer, UNUSUAL_SCORE } from "../utils/askServer";
import { HAS_SERVER } from "../utils/site";
import { playScore } from "../utils/scoreDocument";
import { parseMidiInWorker } from "./songWorkers";
import { applyFingeringFromXml } from "../utils/xmlFingering";
import { useAppStore } from "./useAppStore";

/** The server couldn't say how a score is played: work it out here */
async function playWithoutServer(doc: MusicDocument): Promise<void> {
  let played: MusicDocument | null = null;
  try {
    played = doc.musicXml ? playScore(doc.id, doc.title, doc.musicXml) : null;
  } catch (err) {
    console.warn(err);
  }
  if (useAppStore.getState().document?.id !== doc.id) return;
  if (!played?.notes.length) {
    useAppStore.setState({
      loadError: UNUSUAL_SCORE,
    });
    return;
  }
  const fingers = played.fingeringVersion === "manual";
  useAppStore.setState((s) => ({
    document: played,
    settings: fingers ? { ...s.settings, showFingering: true } : s.settings,
  }));
  await syncEngine.loadDocument(played);
}

export async function fetchMidiFromXml(
  xmlBytes: ArrayBuffer,
  filename: string,
  doc: import("@bach-to-basics/shared").MusicDocument,
  id: string
): Promise<void> {
  const blob = new Blob([xmlBytes], { type: "application/xml" });
  const form = new FormData();
  form.append("file", blob, filename);

  let midiBuffer: ArrayBuffer;
  try {
    if (!HAS_SERVER) throw new Error("There's no server");
    const res = await fetch("/api/transcribe/musicxml2midi", { method: "POST", body: form });
    if (!res.ok) throw new Error(`The server answered ${res.status}`);
    midiBuffer = await res.arrayBuffer();
  } catch {
    await playWithoutServer(doc);
    return;
  }
  const bufferForDoc = midiBuffer.slice(0);

  // Parse notes from the returned MIDI
  const updatedDoc = await parseMidiInWorker(midiBuffer, id, doc.title);
  updatedDoc.musicXml = doc.musicXml;
  updatedDoc.sourceType = "musicxml";

  // Preserve editorial fingerings from the source MusicXML when present
  // (e.g. publisher scores from Henle, Barenreiter). Without this the
  // round-trip through MIDI would strip them, since MIDI has no fingering
  // field. Same matching helper as Generate - any standard <fingering>
  // elements with <staff> hints are honored.
  let manualFingeringsFound = false;
  if (doc.musicXml) {
    const notesWithFingerings = applyFingeringFromXml(updatedDoc.notes, doc.musicXml);
    if (notesWithFingerings.some((n) => n.finger !== null)) {
      updatedDoc.notes = notesWithFingerings;
      updatedDoc.fingeringVersion = "manual";
      manualFingeringsFound = true;
    }
  }

  const { document: currentDoc } = useAppStore.getState();
  if (currentDoc?.id === id) {
    const finalDoc = { ...updatedDoc, midiBuffer: bufferForDoc };
    useAppStore.setState((s) => ({
      document: finalDoc,
      settings: manualFingeringsFound ? { ...s.settings, showFingering: true } : s.settings,
    }));
    await syncEngine.loadDocument(finalDoc);
  }
}

/**
 * Write the sheet music of a song that has none. Its notes stay as they are:
 * they may have fingers and practice of your own.
 */
export async function writeSheetFor(doc: MusicDocument, midi: ArrayBuffer): Promise<void> {
  useAppStore.setState({ sheetProblem: null });
  let musicXml: string | null = null;
  try {
    const { sheetOf } = await import("../utils/midiScore");
    musicXml = sheetOf(doc);
  } catch (err) {
    console.warn(err);
  }
  if (!musicXml) return fetchMusicXml(midi.slice(0), doc);
  const { document: current } = useAppStore.getState();
  if (current?.id === doc.id && current.version === doc.version)
    useAppStore.setState({ document: { ...current, musicXml } });
}

/** Have the server write a song's sheet music from its MIDI, when the app couldn't */
export async function fetchMusicXml(buffer: ArrayBuffer, doc: MusicDocument): Promise<void> {
  useAppStore.setState({ sheetProblem: null });
  const blob = new Blob([buffer], { type: "audio/midi" });
  const form = new FormData();
  form.append("file", blob, "track.mid");

  const titleParam = encodeURIComponent(doc.title ?? "");
  try {
    const res = await askServer(`/api/transcribe/midi2musicxml?title=${titleParam}`, {
      method: "POST",
      body: form,
    });
    const { musicxml } = (await res.json()) as { musicxml: string };
    doc.musicXml = musicxml;
  } catch (err) {
    if (useAppStore.getState().document?.id === doc.id)
      useAppStore.setState({ sheetProblem: err instanceof Error ? err.message : String(err) });
    return;
  }

  // Notify sheet view that MusicXML is now available
  const { document: currentDoc } = useAppStore.getState();
  if (currentDoc?.id === doc.id && currentDoc.version === doc.version) {
    useAppStore.setState({ document: { ...doc } });
  }
}
