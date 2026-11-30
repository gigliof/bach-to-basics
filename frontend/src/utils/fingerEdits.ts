/**
 * Hand edits to finger numbers, and a way back to what the song had before.
 *
 * The first hand edit takes a snapshot of every finger (and the fingering
 * version). Fingers from a new source - a fresh import, Generate - replace the
 * snapshot, so "original" always means "before my own edits".
 */
import type { Finger, FingerSnapshot, MusicDocument } from "@bach-to-basics/shared";

export function snapshotFingers(doc: MusicDocument): FingerSnapshot {
  const fingers: Record<string, Finger> = {};
  for (const n of doc.notes) if (n.finger !== null) fingers[n.id] = n.finger;
  return { version: doc.fingeringVersion, fingers };
}

/** The finger a note had before any hand edit (null = none). */
export function originalFinger(doc: MusicDocument, noteId: string): Finger | null {
  const snap = doc.fingerSnapshot;
  if (!snap) return doc.notes.find((n) => n.id === noteId)?.finger ?? null;
  return snap.fingers[noteId] ?? null;
}

/** How many notes now have a different finger than before the hand edits. */
export function countFingerEdits(doc: MusicDocument | null): number {
  const snap = doc?.fingerSnapshot;
  if (!doc || !snap) return 0;
  let count = 0;
  for (const n of doc.notes) if ((snap.fingers[n.id] ?? null) !== n.finger) count++;
  return count;
}

/** Set (or clear) one note's finger. Returns the same doc if nothing changes. */
export function editFinger(
  doc: MusicDocument,
  noteId: string,
  finger: Finger | null
): MusicDocument {
  const target = doc.notes.find((n) => n.id === noteId);
  if (!target || target.finger === finger) return doc;
  const fingerSnapshot = doc.fingerSnapshot ?? snapshotFingers(doc);
  const notes = doc.notes.map((n) => (n.id === noteId ? { ...n, finger } : n));
  const edited: MusicDocument = { ...doc, notes, fingerSnapshot, fingeringVersion: "manual" };
  // Back to exactly the original fingers: no edits left to revert
  return countFingerEdits(edited) === 0 ? revertFingerEdits(edited) : edited;
}

/** Put every finger back as it was before the hand edits. */
export function revertFingerEdits(doc: MusicDocument): MusicDocument {
  const snap = doc.fingerSnapshot;
  if (!snap) return doc;
  const notes = doc.notes.map((n) => {
    const finger = snap.fingers[n.id] ?? null;
    return n.finger === finger ? n : { ...n, finger };
  });
  return { ...doc, notes, fingeringVersion: snap.version, fingerSnapshot: undefined };
}
