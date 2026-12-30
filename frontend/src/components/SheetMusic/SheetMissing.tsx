import { useAppStore } from "../../store/useAppStore";
import { UNREACHABLE, UNUSUAL_MIDI } from "../../utils/askServer";
import { HAS_SERVER } from "../../utils/site";
import { Bach } from "../Bach/Bach";
import { DialogButton } from "../Dialog/Dialog";
import { InstallLink } from "../InstallLink";

/**
 * In place of the sheet of a song that has none (a MIDI file holds only notes):
 * it's being written, or why it couldn't be. `band`: in the low strip above
 * the falling notes, so without Bach.
 */
export function SheetMissing({ band }: { band: boolean }) {
  const problem = useAppStore((s) => s.sheetProblem);
  const retry = useAppStore((s) => s.writeSheet);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        minHeight: "100%",
        padding: band ? "8px 20px" : "48px 20px",
        textAlign: "center",
        fontSize: 13,
        lineHeight: 1.6,
        color: "var(--color-text-muted)",
      }}
    >
      {!band && <Bach size={170} mood={problem ? "thinking" : "listening"} />}
      <h2 className="title-hand" style={{ fontSize: band ? 22 : 28, marginTop: band ? 0 : 14 }}>
        {problem ? "No sheet music yet" : "Writing the sheet music"}
      </h2>
      {problem && (
        <>
          <span style={{ maxWidth: 460 }}>
            {problem === UNREACHABLE ? UNUSUAL_MIDI : problem}
            {problem === UNREACHABLE && (
              <>
                {" "}
                <InstallLink />
              </>
            )}
          </span>
          {HAS_SERVER && (
            <div style={{ marginTop: 6 }}>
              <DialogButton onClick={retry}>Try again</DialogButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
