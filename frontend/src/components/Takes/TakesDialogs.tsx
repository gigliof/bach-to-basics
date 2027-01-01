/** The list of what you played of the open song, and two of them compared bar by bar. */
import { useMemo, useState } from "react";
import { useTakes } from "../../store/takes";
import { useAppStore } from "../../store/useAppStore";
import { barsLabel, capital, hardBars, playedBars } from "../../utils/hardBars";
import { scoreColor } from "../../utils/scoreColor";
import {
  compareTakes,
  howTaken,
  takeDate,
  takeInfo,
  takeToCompare,
  type Take,
} from "../../utils/takes";
import { Buttons, Dialog, DialogButton } from "../Dialog/Dialog";

export function TakesDialogs() {
  const { listOpen, comparing, listening } = useTakes();
  if (comparing && listening) return <CompareTakes take={listening.take} />;
  return listOpen ? <TakeList /> : null;
}

const quiet = { margin: 0, fontSize: 12, color: "var(--color-text-muted)" };

// ── The list ──────────────────────────────────────────────────────────────────

function TakeList() {
  const { last, kept, setListOpen } = useTakes();
  const doc = useAppStore((s) => s.document);
  const bars = useMemo(() => (doc ? playedBars(doc) : []), [doc]);
  const close = () => setListOpen(false);
  if (!doc) return null;
  // The newest first
  const takes = [...(last ? [last] : []), ...[...kept].reverse()];
  return (
    <Dialog title="Your takes" onClose={close} maxWidth={480}>
      {takes.length ? (
        <div
          style={{ maxHeight: "50vh", overflow: "hidden auto", padding: "0 2px 4px" }}
          role="list"
        >
          {takes.map((t, i) => (
            <TakeRow
              key={t.id}
              take={t}
              held={t === last}
              info={takeInfo(t, doc, bars)}
              first={i === 0}
            />
          ))}
        </div>
      ) : (
        <p style={{ margin: 0 }}>
          Nothing yet. Press Play and play along, on a MIDI keyboard or the keys on the screen.
        </p>
      )}
      <p style={quiet}>
        The last time you play is held here until you play again. Keep the ones you like.
      </p>
      <Buttons>
        <DialogButton autoFocus onClick={close}>
          Close
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}

function TakeRow({
  take,
  held,
  info,
  first,
}: {
  take: Take;
  /** Not kept yet */
  held: boolean;
  info: string;
  first: boolean;
}) {
  const { listen, keep, remove } = useTakes.getState();
  const [sure, setSure] = useState(false);
  const name = held ? "Just now" : takeDate(take.at);
  const { score } = take.result;
  return (
    <div
      role="listitem"
      data-testid="take"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        minHeight: 52,
        padding: "6px 0",
        borderTop: first ? "none" : "1px solid var(--color-border)",
      }}
    >
      <DialogButton label={`Listen to ${name}`} title="Listen" onClick={() => listen(take)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
      </DialogButton>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{name}</div>
        <div style={quiet}>{info}</div>
      </div>
      {sure ? (
        <>
          <DialogButton onClick={() => setSure(false)}>Cancel</DialogButton>
          <DialogButton
            primary
            autoFocus
            label={`Delete ${name}`}
            onClick={() => void remove(take.id)}
          >
            Delete
          </DialogButton>
        </>
      ) : (
        <>
          <span
            aria-label={`Score ${score} percent`}
            style={{ fontSize: 18, color: scoreColor(score), fontVariantNumeric: "tabular-nums" }}
          >
            {score}%
          </span>
          {held ? (
            <DialogButton primary label="Keep this take" onClick={() => void keep()}>
              Keep
            </DialogButton>
          ) : (
            <DeleteButton name={name} onClick={() => setSure(true)} />
          )}
        </>
      )}
    </div>
  );
}

const DeleteButton = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button
    aria-label={`Delete ${name}`}
    title="Delete"
    onClick={onClick}
    className="touch-hit hit-icon"
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: 32,
      height: 32,
      border: "none",
      borderRadius: 10,
      background: "transparent",
      color: "var(--color-text-muted)",
      cursor: "pointer",
    }}
  >
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  </button>
);

// ── Two of them, bar by bar ───────────────────────────────────────────────────

const PER_ROW = 8;

function CompareTakes({ take }: { take: Take }) {
  const { last, kept, setComparing, practise } = useTakes();
  const doc = useAppStore((s) => s.document);
  const other = takeToCompare(take, last ? [...kept, last] : kept);
  const compared = useMemo(
    () => (doc && other ? compareTakes(take, other, doc) : null),
    [doc, take, other]
  );
  const weak = useMemo(
    () => (doc && compared ? hardBars(compared.now.result, doc)[0] : undefined),
    [doc, compared]
  );
  const close = () => setComparing(false);
  if (!compared) return null;
  const { then, now, bars, improved } = compared;
  const name = (t: Take) => (t.id === last?.id ? "Just now" : takeDate(t.at));
  const rows = Array.from({ length: Math.ceil(bars.length / PER_ROW) }, (_, i) =>
    bars.slice(i * PER_ROW, (i + 1) * PER_ROW)
  );
  const alike = then.tempoPct === now.tempoPct && then.hands.join() === now.hands.join();
  const hardest = weak && barsLabel(weak.from, weak.to);
  return (
    <Dialog title="Then and now" onClose={close} maxWidth={560}>
      <div style={{ maxHeight: "50vh", overflowY: "auto", display: "grid", gap: 14 }}>
        {rows.map((row) => (
          <table
            key={row[0]!.bar}
            style={{ width: "100%", tableLayout: "fixed", borderCollapse: "separate" }}
          >
            <thead>
              <tr style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
                <th style={{ width: 84, textAlign: "left", fontWeight: 400 }}>Bar</th>
                {Array.from({ length: PER_ROW }, (_, i) => (
                  <th key={i} style={{ fontWeight: 400 }}>
                    {row[i] ? row[i].bar + 1 : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["then", "now"] as const).map((which) => (
                <tr key={which}>
                  <th style={{ textAlign: "left", fontWeight: 400, fontSize: 12, lineHeight: 1.2 }}>
                    {name(compared[which])}
                  </th>
                  {Array.from({ length: PER_ROW }, (_, i) => (
                    <BarCell key={i} score={row[i]?.[which]} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <p style={{ margin: 0 }}>
        From {then.result.score}% to {now.result.score}%.
        {improved !== null && ` Bar ${improved + 1} improved the most.`}
        {weak && ` ${capital(hardest!)} ${weak.from === weak.to ? "needs" : "need"} the most work.`}
      </p>
      {!alike && (
        <p style={quiet}>
          They weren't played the same way: {howTaken(then)}, then {howTaken(now)}.
        </p>
      )}
      <Buttons>
        <DialogButton onClick={close}>Close</DialogButton>
        <DialogButton
          primary
          autoFocus
          testId="take-practise"
          disabled={!weak}
          title="The hardest bars, step by step"
          onClick={() => practise(now)}
        >
          {hardest ? `Practise ${hardest}` : "Practise bars"}
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}

/** Undefined: no such bar; null: not played in this take */
function BarCell({ score }: { score: number | null | undefined }) {
  const color = typeof score === "number" ? scoreColor(score) : "var(--color-text-muted)";
  return (
    <td
      style={{
        height: 32,
        borderRadius: 6,
        textAlign: "center",
        fontSize: 12,
        color,
        background:
          typeof score === "number"
            ? `color-mix(in srgb, ${color} 14%, var(--color-surface))`
            : "transparent",
      }}
    >
      {score === undefined ? "" : (score ?? "-")}
    </td>
  );
}
