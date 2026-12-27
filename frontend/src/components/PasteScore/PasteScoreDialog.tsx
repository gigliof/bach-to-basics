/**
 * "Paste music": a place to paste ABC or MusicXML text, saying what it is
 * before it opens. Ctrl/Cmd+V anywhere in the app does the same without it,
 * but nothing shows that, and an iPad has no keys for it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "../../store/useAppStore";
import { describePasted, scoreFromPasteBox } from "../../utils/pasteScore";
import { Buttons, Dialog, DialogButton } from "../Dialog/Dialog";

export function PasteScoreDialog({ onImport }: { onImport: (file: File) => void }) {
  const open = useAppStore((s) => s.pasteOpen);
  return open ? <PasteBox onImport={onImport} /> : null;
}

function PasteBox({ onImport }: { onImport: (file: File) => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const close = useCallback(() => useAppStore.getState().setPasteOpen(false), []);
  // Focus goes to the box, and back to what opened it
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);

  const score = scoreFromPasteBox(text);
  const open = () => {
    if (!score) return;
    close();
    useAppStore.getState().setAppMode("practice");
    onImport(new File([score.text], score.fileName, { type: "text/plain" }));
  };

  return (
    <Dialog title="Paste music" onClose={close} maxWidth={480}>
      <span style={{ color: "var(--color-text-muted)", marginTop: -12 }}>
        ABC or MusicXML text, copied from a website or a message.
      </span>
      <textarea
        ref={box}
        className="paste-text"
        data-testid="paste-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="ABC or MusicXML text"
        aria-describedby="paste-found"
        placeholder={"X:1\nT:Title\nM:4/4\nK:G\nGABc dedB|"}
        rows={9}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
      />
      {/* Always there, so the buttons don't move when it has something to say */}
      <span
        id="paste-found"
        aria-live="polite"
        style={{
          minHeight: 20,
          color: score ? "var(--color-text)" : "var(--color-text-muted)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {describePasted(text)}
      </span>
      <Buttons>
        <DialogButton onClick={close}>Cancel</DialogButton>
        <DialogButton primary disabled={!score} onClick={open}>
          Open
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}
