/**
 * "Make it easier": choose how much to simplify a song, see the level it
 * would have, and add the easier version to the library (utils/easier.ts).
 * The original stays as it is.
 */
import { useEffect, useMemo, useState } from "react";
import type { MusicDocument } from "@bach-to-basics/shared";
import { useAppStore } from "../../store/useAppStore";
import { LEVEL_NAMES, estimateLevel, loadSong } from "../../store/library";
import {
  DEFAULT_EASIER,
  buildEasierMidi,
  easierLevel,
  simplifyNotes,
  type EasierOptions,
  type LeftHandStyle,
  type RightHandStyle,
} from "../../utils/easier";
import { Buttons, Dialog, DialogButton, Segmented, Switch } from "../Dialog/Dialog";
import { originalOf } from "../../utils/versions";

// Remembered for the next song
let lastOptions: EasierOptions = DEFAULT_EASIER;

const LEFT_HINTS: Record<LeftHandStyle, string> = {
  bassBeat: "The lowest note of each beat, held until the next.",
  bassBar: "One bass note at the start of each bar.",
  chordBar: "A three-note chord at the start of each bar, from the notes heard in it.",
  asWritten: "The left hand as written.",
  none: "No left hand: practise the melody alone.",
};

export function EasierDialog({ songId, onClose }: { songId: string; onClose: () => void }) {
  const [doc, setDoc] = useState<MusicDocument | null>(null);
  const [options, setOptions] = useState<EasierOptions>({ ...DEFAULT_EASIER, ...lastOptions });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EasierOptions>) => setOptions((o) => ({ ...o, ...patch }));

  useEffect(() => {
    let alive = true;
    void loadSong(songId).then((d) => alive && setDoc(d && originalOf(d)));
    return () => {
      alive = false;
    };
  }, [songId]);

  const result = useMemo(() => {
    if (!doc?.notes.length) return null;
    const notes = simplifyNotes(doc, options);
    return {
      notes,
      from: estimateLevel(doc),
      to: easierLevel(doc, notes),
    };
  }, [doc, options]);

  const make = async () => {
    if (!doc || !result?.notes.length) return;
    setBusy(true);
    lastOptions = options;
    const title = `${doc.title} (easier)`;
    const bytes = buildEasierMidi(doc, result.notes, title);
    const store = useAppStore.getState();
    onClose();
    store.setAppMode("practice");
    await store.loadMidiFile(
      new File([bytes.slice().buffer as ArrayBuffer], `${title}.mid`, { type: "audio/midi" })
    );
  };

  return (
    <Dialog title="Make it easier" onClose={onClose} maxWidth={460}>
      <p style={{ margin: 0, color: "var(--color-text-muted)" }}>
        A simpler copy{doc ? ` of “${doc.title}”` : ""}, added to your library. The original stays
        as it is.
      </p>

      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Right hand</div>
        <Segmented<RightHandStyle>
          label="Right hand"
          value={options.right}
          onChange={(right) => set({ right })}
          options={[
            { value: "melody", label: "Melody" },
            { value: "asWritten", label: "As written" },
          ]}
        />
        <div style={{ marginTop: 6, fontSize: 12, color: "var(--color-text-muted)" }}>
          {options.right === "melody"
            ? "The top note of each moment: the tune, one note at a time."
            : "The right hand as written."}
        </div>
      </div>

      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Left hand</div>
        <Segmented<LeftHandStyle>
          label="Left hand"
          value={options.left}
          onChange={(left) => set({ left })}
          options={[
            { value: "bassBeat", label: "Beat" },
            { value: "bassBar", label: "Bar" },
            { value: "chordBar", label: "Chords" },
            { value: "asWritten", label: "As written" },
            { value: "none", label: "None" },
          ]}
        />
        <div style={{ marginTop: 6, fontSize: 12, color: "var(--color-text-muted)" }}>
          {LEFT_HINTS[options.left]}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <SwitchRow
          label="Simpler rhythm"
          sublabel="one right-hand note per beat: runs and broken chords slow down"
          checked={options.simpleRhythm}
          onChange={(simpleRhythm) => set({ simpleRhythm })}
        />
        <SwitchRow
          label="Small hands"
          sublabel="no chord wider than a fifth"
          checked={options.smallHands}
          onChange={(smallHands) => set({ smallHands })}
        />
        <SwitchRow
          label="Leave out ornaments"
          sublabel="trills, turns and grace notes"
          checked={options.dropOrnaments}
          onChange={(dropOrnaments) => set({ dropOrnaments })}
        />
      </div>

      <div
        data-testid="easier-preview"
        style={{
          padding: "8px 12px",
          borderRadius: 10,
          background: "var(--color-surface-2)",
          border: "1.5px solid var(--color-line)",
          fontSize: 12,
          color: "var(--color-text-muted)",
        }}
      >
        {!doc ? (
          "Reading the song"
        ) : !result?.notes.length ? (
          "Nothing would be left to play: choose a hand to keep."
        ) : (
          <>
            Level{" "}
            <strong style={{ color: "var(--color-text)" }}>
              {result.from} → {result.to}
            </strong>{" "}
            ({LEVEL_NAMES[result.to - 1]}) · {doc.notes.length} → {result.notes.length} notes
          </>
        )}
      </div>

      <Buttons>
        <DialogButton onClick={onClose}>Cancel</DialogButton>
        <DialogButton
          primary
          autoFocus
          disabled={busy || !result?.notes.length}
          onClick={() => void make()}
        >
          {busy ? "Making" : "Make easier version"}
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}

function SwitchRow({
  label,
  sublabel,
  checked,
  onChange,
}: {
  label: string;
  sublabel: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div
      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
    >
      <div>
        <div style={{ fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 12, color: "var(--color-text-muted)" }}>{sublabel}</div>
      </div>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
}
