import { useRef, useState } from "react";
import {
  backupFileName,
  backupFromJson,
  backupToJson,
  makeBackup,
  restoreBackup,
  type Backup,
} from "../../store/backup";
import { clearAllData } from "../../store/persistence";
import { useAppStore } from "../../store/useAppStore";
import { DialogButton } from "../Dialog/Dialog";
import { ConfirmButton, Row, SmallButton, SubHead } from "./controls";

/** Save everything to a file, bring a saved file back (store/backup.ts), or start again */
export function BackupGroup() {
  const resetSettings = useAppStore((s) => s.resetSettings);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<Backup | null>(null);

  const backUp = async () => {
    setBusy("backup");
    setMessage(null);
    try {
      const backup = await makeBackup();
      const file = new File([backupToJson(backup)], backupFileName(), {
        type: "application/json",
      });
      const n = backup.songs.length;
      // On a touch screen (the iPad) the share sheet: Save to Files, AirDrop
      const share = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (matchMedia("(pointer: coarse)").matches && share.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] }).catch(() => {});
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      setMessage(`Backed up ${n} ${n === 1 ? "song" : "songs"}, with your settings and stats.`);
    } catch {
      setMessage("Couldn't make the backup.");
    } finally {
      setBusy(null);
    }
  };

  const choose = async (file: File) => {
    setMessage(null);
    try {
      setPending(backupFromJson(await file.text()));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Couldn't read the backup.");
    }
  };

  const restore = async () => {
    if (!pending) return;
    setBusy("restore");
    try {
      await restoreBackup(pending);
      window.location.reload();
    } catch {
      setBusy(null);
      setPending(null);
      setMessage("Couldn't restore the backup.");
    }
  };

  return (
    <>
      <Row
        label="Back up"
        hint="songs, settings, scores and stats"
        title="Save your songs (with finger edits and annotations), settings, best scores and stats to a file, to keep or to move to another device"
      >
        <SmallButton testId="backup" busy={busy === "backup"} onClick={() => void backUp()}>
          {busy === "backup" ? "Backing up" : "Back up"}
        </SmallButton>
      </Row>
      <Row
        label="Restore a backup"
        hint="its songs are added to your library"
        title="Bring back a backup file: its songs are added to this library"
      >
        <SmallButton
          testId="restore"
          disabled={busy !== null || !!pending}
          onClick={() => fileRef.current?.click()}
        >
          Restore
        </SmallButton>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="restore-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void choose(f);
            e.target.value = "";
          }}
        />
      </Row>
      {pending && (
        <div
          role="alertdialog"
          aria-label="Restore backup"
          style={{
            margin: "4px 0 8px",
            padding: "10px 12px 13px",
            borderRadius: 10,
            border: "1px solid var(--color-accent-subtle-border)",
            background: "var(--color-accent-subtle)",
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          Restore {pending.songs.length} {pending.songs.length === 1 ? "song" : "songs"} from{" "}
          {new Date(pending.exportedAt).toLocaleDateString()}? They&apos;re added to the library
          here (a song already here is replaced), and your settings are replaced. Stats and best
          scores are merged.
          {pending.damaged &&
            ` ${pending.damaged} damaged ${pending.damaged === 1 ? "song is" : "songs are"} left out.`}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
            <DialogButton onClick={() => setPending(null)}>Cancel</DialogButton>
            <DialogButton
              primary
              autoFocus
              testId="restore-confirm"
              disabled={busy === "restore"}
              onClick={() => void restore()}
            >
              {busy === "restore" ? "Restoring" : "Restore"}
            </DialogButton>
          </div>
        </div>
      )}
      {message && (
        <p
          role="status"
          style={{ fontSize: 12, padding: "4px 0 6px", color: "var(--color-text-muted)" }}
        >
          {message}
        </p>
      )}

      <SubHead>Start again</SubHead>
      <Row
        label="Reset settings"
        hint="your songs and scores stay"
        title="Put every setting back to its default. Your songs, finger edits, best scores, MIDI device and light/dark theme are kept."
      >
        <ConfirmButton
          testId="reset-settings"
          confirm="Confirm reset"
          title="Put every setting back to its default"
          onConfirm={resetSettings}
        >
          Reset
        </ConfirmButton>
      </Row>
      <Row
        label="Clear all data"
        hint="everything the app keeps on this device"
        title="Forget everything this app keeps on this device: your library with its finger edits, annotations and takes, settings, theme, best scores, stats and the MIDI device. Then reload."
      >
        <ConfirmButton
          testId="clear-all-data"
          confirm="Erase everything"
          busyLabel="Clearing"
          title="Forget everything this app keeps on this device"
          onConfirm={() => clearAllData().finally(() => window.location.reload())}
        >
          Clear all
        </ConfirmButton>
      </Row>

      <SubHead>Your privacy</SubHead>
      <p
        data-testid="privacy-note"
        style={{
          fontSize: 12,
          lineHeight: 1.5,
          padding: "4px 0",
          color: "var(--color-text-muted)",
        }}
      >
        Your songs, edits and scores stay on this device. Files are only sent to the app&apos;s own
        server to be converted, and nothing is collected. The sounds of the instruments are
        downloaded from a public website. YouTube is contacted only when you open a video.
      </p>
    </>
  );
}
