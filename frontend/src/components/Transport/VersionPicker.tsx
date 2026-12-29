/** In the song's menu: the piece as written, or an easier version of it */
import { useMemo } from "react";
import type { SongVersion } from "@bach-to-basics/shared";
import { useSongChoice } from "../../hooks/useSongChoice";
import { saveVersionAsSong, switchVersion } from "../../store/versions";
import { VERSION_HINTS, VERSION_LABELS, versionFacts } from "../../utils/easierVersions";
import { SONG_VERSIONS, versionOf } from "../../utils/versions";
import { MenuItem } from "./Menu";
import { SongChoice } from "./SongChoice";

export function VersionPicker({ onClose }: { onClose: () => void }) {
  const { doc, playable, why } = useSongChoice();
  const facts = useMemo(() => playable && versionFacts(playable), [playable]);
  const version = doc ? versionOf(doc) : "original";

  return (
    <>
      <SongChoice<SongVersion>
        label="Version"
        fact={facts ? `Level ${facts[version].level} · ${facts[version].notes} notes` : ""}
        testId="version-facts"
        value={version}
        onChange={(v) => void switchVersion(v)}
        options={SONG_VERSIONS.map((v) => {
          const no =
            why ?? (facts?.[v].same && v !== version ? "No easier than the version before" : null);
          return {
            value: v,
            label: VERSION_LABELS[v],
            disabled: !!no,
            title: no ?? VERSION_HINTS[v],
          };
        })}
        hint={why ? `${why}.` : VERSION_HINTS[version]}
      />
      <MenuItem
        label="Save as a new song"
        sublabel="to edit it"
        enabled={!!doc?.version && !why}
        title="Keep this version as a song of its own, whose notes can be fixed"
        disabledReason={why ?? "Choose Medium or Easy first"}
        onClick={() => {
          onClose();
          void saveVersionAsSong();
        }}
      />
    </>
  );
}
