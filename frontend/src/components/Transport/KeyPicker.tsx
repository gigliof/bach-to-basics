/** In the song's menu: the key it's written in, or a nearby one with fewer black keys (Transpose) */
import { useMemo } from "react";
import { useSongChoice } from "../../hooks/useSongChoice";
import { useAppStore } from "../../store/useAppStore";
import { blackShare, easierKeys, keyChoiceLabel, semitonesLabel } from "../../utils/easierKeys";
import { originalOf } from "../../utils/versions";
import { SongChoice } from "./SongChoice";

export function KeyPicker() {
  const { doc, playable, why } = useSongChoice();
  const transpose = useAppStore((s) => s.settings.transposeSemitones);
  const useFlats = useAppStore((s) => s.settings.useFlats);
  const updateSettings = useAppStore((s) => s.updateSettings);
  // The same keys for every version of the piece
  const keys = useMemo(() => (playable ? easierKeys(originalOf(playable).notes) : []), [playable]);
  const hint = why
    ? `${why}.`
    : transpose
      ? `${semitonesLabel(transpose)}${keys.includes(transpose) ? "" : ", from Settings"}.`
      : keys.length
        ? "As written."
        : "No nearby key is easier.";

  return (
    <SongChoice<string>
      label="Key"
      fact={
        playable ? `${Math.round(blackShare(playable.notes, transpose) * 100)}% black keys` : ""
      }
      testId="key-facts"
      value={String(transpose)}
      onChange={(t) => updateSettings({ transposeSemitones: Number(t) })}
      options={[0, ...keys].map((t) => ({
        value: String(t),
        label: keyChoiceLabel(doc?.keySignature ?? null, t, useFlats),
        disabled: !!why,
        title: why ?? (t ? semitonesLabel(t) : "The key it's written in"),
      }))}
      hint={hint}
    />
  );
}
