/** An ABC file with several tunes: which one to open. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "../../store/useAppStore";
import type { AbcTune } from "../../utils/abcTunes";
import { Buttons, Dialog, DialogButton } from "../Dialog/Dialog";

/** With more tunes than this, there's a field to search them */
const MANY = 12;

export function ChooseTuneDialog() {
  const tunes = useAppStore((s) => s.pendingTunes);
  return tunes ? <TuneList tunes={tunes} /> : null;
}

function TuneList({ tunes }: { tunes: AbcTune[] }) {
  const choose = useAppStore((s) => s.finishTuneChoice);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const close = useCallback(() => choose(null), [choose]);
  useEffect(() => list.current?.querySelector("button")?.focus(), []);

  const wanted = query.trim().toLowerCase();
  const shown = tunes.filter((t) => `${t.title} ${t.details}`.toLowerCase().includes(wanted));

  return (
    <Dialog title="Choose a tune" onClose={close} maxWidth={480}>
      <span style={{ color: "var(--color-text-muted)", marginTop: -12 }}>
        There are {tunes.length} tunes here. Each opens as a song of its own.
      </span>
      {tunes.length > MANY && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the tunes"
          aria-label="Search the tunes"
          style={{
            height: 34,
            flexShrink: 0,
            padding: "0 12px",
            fontSize: 13,
            fontFamily: "inherit",
            color: "var(--color-text)",
            background: "var(--color-surface-2)",
            border: "1.5px solid var(--color-line)",
            borderRadius: 10,
          }}
        />
      )}
      <ul
        ref={list}
        className="tune-list"
        data-testid="tune-list"
        // One height while searching, so the dialog doesn't jump
        style={{ height: tunes.length > MANY ? "min(44vh, 360px)" : undefined }}
      >
        {shown.map((tune) => (
          <li key={tunes.indexOf(tune)}>
            <button onClick={() => choose(tune)}>
              <span>{tune.title}</span>
              <span>{tune.details}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li style={{ padding: "8px 10px" }}>No tunes match.</li>}
      </ul>
      <Buttons>
        <DialogButton onClick={close}>Cancel</DialogButton>
      </Buttons>
    </Dialog>
  );
}
