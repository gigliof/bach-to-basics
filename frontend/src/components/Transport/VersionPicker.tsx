/** In the song's menu: the piece as written, or an easier version of it */
import { useMemo } from "react";
import type { SongVersion } from "@bach-to-basics/shared";
import { usePractiseBars } from "../../store/practiseBars";
import { useAppStore } from "../../store/useAppStore";
import { saveVersionAsSong, switchVersion } from "../../store/versions";
import {
  VERSION_HINTS,
  VERSION_LABELS,
  versionFacts,
  type VersionFacts,
} from "../../utils/easierVersions";
import { isExerciseId } from "../../utils/exerciseId";
import { isStudyId } from "../../utils/studies";
import { SONG_VERSIONS, versionOf } from "../../utils/versions";
import { Segmented } from "../Dialog/Dialog";
import { MenuItem } from "./Menu";

export function VersionPicker({ onClose }: { onClose: () => void }) {
  const doc = useAppStore((s) => s.document);
  const testing = useAppStore((s) => s.testState?.phase === "running");
  const practising = usePractiseBars((s) => !!s.session && !s.session.done);
  // The app's scales and reading pieces have levels of their own
  const own = !!doc && (!isExerciseId(doc.id) || isStudyId(doc.id));
  const facts = useMemo(() => (doc?.notes.length && own ? versionFacts(doc) : null), [doc, own]);
  const version = doc ? versionOf(doc) : "original";
  const why = !doc
    ? "Open a song first"
    : !own
      ? "Not in this exercise"
      : !facts
        ? "The song has no notes yet"
        : testing
          ? "Not during a test"
          : practising
            ? "End the practice first"
            : null;
  const reason = (v: SongVersion, f?: VersionFacts) =>
    why ?? (f?.same && v !== version ? "No easier than the version before" : null);

  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          padding: "4px 10px",
          fontSize: 11,
          color: "var(--color-text-muted)",
        }}
      >
        <span>Version</span>
        <span data-testid="version-facts">
          {facts && `Level ${facts[version].level} · ${facts[version].notes} notes`}
        </span>
      </div>
      <div style={{ margin: "0 6px" }}>
        <Segmented<SongVersion>
          label="Version"
          value={version}
          onChange={(v) => void switchVersion(v)}
          options={SONG_VERSIONS.map((v) => {
            const no = reason(v, facts?.[v]);
            return {
              value: v,
              label: VERSION_LABELS[v],
              disabled: !!no,
              title: no ?? VERSION_HINTS[v],
            };
          })}
        />
      </div>
      <div style={{ padding: "6px 10px 4px", fontSize: 12, color: "var(--color-text-muted)" }}>
        {why ? `${why}.` : VERSION_HINTS[version]}
      </div>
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
