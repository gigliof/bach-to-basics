/** Switching the open piece between its versions, in place (utils/versions.ts) */
import type { SongVersion } from "@bach-to-basics/shared";
import { syncEngine } from "../engine/SyncEngine";
import { makeVersion } from "../utils/easierVersions";
import { newId } from "../utils/id";
import { madeVersion, openVersion, versionOf } from "../utils/versions";
import { usePractiseBars } from "./practiseBars";
import { useScoreFix } from "./scoreFix";
import { useAppStore } from "./useAppStore";

/** Open another version at the same moment, with the same speed and loop */
export async function switchVersion(version: SongVersion): Promise<void> {
  const asked = useAppStore.getState().document;
  if (!asked || versionOf(asked) === version) return;
  const { sheetOf } = await import("../utils/midiScore");

  const app = useAppStore.getState();
  const { document: doc, testState } = app;
  if (!doc || doc.id !== asked.id || versionOf(doc) === version) return;
  if (testState?.phase === "running") return;
  const part =
    madeVersion(doc, version) ??
    (version === "original" ? null : makeVersion(doc, version, sheetOf));
  if (!part?.notes.length) return;

  // These are about the notes of the version being left
  usePractiseBars.getState().end();
  usePractiseBars.getState().setChoosing(false);
  useScoreFix.getState().setFixing(false);
  if (app.inkMode) app.setInkMode(false);
  const playing = app.status === "playing" || app.status === "waiting";
  if (playing) app.pause();

  const next = openVersion(doc, version, part);
  useAppStore.setState({
    document: next,
    testState: null,
    testReview: null,
    reviewOpen: false,
    inkHistory: { docId: null, past: [], future: [] },
    sheetProblem: null,
  });
  syncEngine.replaceNotes(next);
  // (lets go of the keys of the notes that were sounding)
  syncEngine.seek(syncEngine.state.currentSeconds);
  if (playing) useAppStore.getState().play();
  useAppStore.getState().writeSheet();
}

/** The easier version that's open, as a song of its own: its notes can be fixed */
export async function saveVersionAsSong(): Promise<void> {
  const { document: doc } = useAppStore.getState();
  if (!doc?.version) return;
  const song = {
    ...doc,
    id: newId(),
    title: `${doc.title} (${doc.version})`,
    sourceType: "midi" as const,
    // The photo it was read from has other notes
    original: undefined,
    version: undefined,
    versions: undefined,
  };
  useAppStore.setState({
    document: song,
    notice: `"${song.title}" is now a song of its own in your library.`,
  });
  await syncEngine.loadDocument(song);
}
