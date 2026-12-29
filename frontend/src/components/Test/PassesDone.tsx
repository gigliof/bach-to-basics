/** The end of practising a few bars step by step: how it went, and what to do next. */
import type { ReactNode } from "react";
import { scoreColor } from "../../utils/scoreColor";
import { Bach } from "../Bach/Bach";
import { Buttons, Dialog } from "../Dialog/Dialog";

export function PassesDone({
  title,
  score,
  verdict,
  note,
  onClose,
  children,
}: {
  title: string;
  /** Null: the last step wasn't played */
  score: number | null;
  verdict: string;
  note: string;
  onClose: () => void;
  /** Its buttons */
  children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div style={{ textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <Bach size={96} mood="happy" />
        </div>
        {score === null ? (
          <div style={{ fontWeight: 600 }}>All steps done</div>
        ) : (
          <>
            <div
              style={{ fontSize: 48, fontWeight: 700, lineHeight: 1.1, color: scoreColor(score) }}
              aria-label={`Score ${score} percent`}
            >
              {score}%
            </div>
            <div style={{ fontWeight: 600 }}>{verdict}</div>
          </>
        )}
        <div style={{ marginTop: 4, fontSize: 12, color: "var(--color-text-muted)" }}>{note}</div>
      </div>
      <Buttons>{children}</Buttons>
    </Dialog>
  );
}
