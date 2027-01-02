/** Over the keyboard while the microphone listens: the keys it heard, and the ones it didn't. */
import { midiToPitch } from "@bach-to-basics/shared";
import { syncEngine } from "../../engine/SyncEngine";
import { keyCentre } from "../../hands/geometry";
import { useFlatPitches } from "../../hooks/useFlatPitches";
import { useMicrophone } from "../../store/microphone";
import { useAppStore } from "../../store/useAppStore";
import { keyWindowAt } from "../../utils/keyWindow";
import { isFlat } from "../../utils/noteSpelling";

/** Where a key is, in % of the keyboard's width */
function across(midi: number) {
  const { left, span } = keyWindowAt(syncEngine.state.currentSeconds);
  return ((keyCentre(midi) - left) / span) * 100;
}

export function HeardKeys() {
  const heard = useMicrophone((s) => s.heard);
  const missing = useMicrophone((s) => s.missing);
  const fromMemory = useAppStore((s) => s.fromMemory);
  const flats = useFlatPitches();
  const names = missing.map((midi) => midiToPitch(midi, isFlat(flats, midi)));
  // (the names would give it away)
  const which =
    names.length > 3 || (fromMemory && names.length > 1)
      ? "the notes"
      : fromMemory
        ? "it"
        : listed(names);
  const middle = missing.reduce((sum, midi) => sum + across(midi), 0) / (missing.length || 1);
  return (
    <>
      {heard.map((midi) => (
        <span
          key={midi}
          aria-hidden="true"
          className="heard-key"
          style={{ left: `${across(midi)}%` }}
        >
          ✓
        </span>
      ))}
      <div role="status" className="missing-keys">
        {missing.length > 0 && (
          <span
            className="missing-tip"
            style={{ "--at": `${Math.max(0, Math.min(100, middle))}%` } as React.CSSProperties}
          >
            Didn't hear {which}?{" "}
            {names.length > 1
              ? "Play them again, or tap the keys."
              : "Play it again, or tap the key."}
          </span>
        )}
      </div>
    </>
  );
}

const listed = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
