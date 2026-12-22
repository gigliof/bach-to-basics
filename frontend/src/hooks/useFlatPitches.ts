import { useAppStore } from "../store/useAppStore";
import { flatPitches } from "../utils/noteSpelling";

/** `flatPitches` for the open piece, in the key it's played in */
export const useFlatPitches = () =>
  useAppStore((s) =>
    flatPitches(s.document?.keySignature, s.settings.transposeSemitones, s.settings.useFlats)
  );
