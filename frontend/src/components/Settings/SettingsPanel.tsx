import { appFile } from "../../utils/site";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAppStore } from "../../store/useAppStore";
import { SubHead } from "./controls";
import {
  CountIn,
  FingerNumbers,
  Hands,
  Instrument,
  SecondsOnScreen,
  SheetNoteNames,
  Transpose,
} from "./groups";
import { GROUPS, type Group } from "./groupList";

/**
 * The settings, beside the music so a change can be seen at once: the ones
 * changed most, and the rest a press away, in groups.
 */
export function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [group, setGroup] = useState<Group | null>(null);
  // It opens on the first page
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setGroup(null);
  }

  const closeRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** The group just left: the focus goes back to its button */
  const left = useRef<string | null>(null);

  const enter = (g: Group) => setGroup(g);
  const back = () => {
    left.current = group?.name ?? null;
    setGroup(null);
  };
  useEffect(() => {
    if (!open) return;
    bodyRef.current?.scrollTo(0, 0);
    if (group) backRef.current?.focus();
    else if (left.current) {
      bodyRef.current?.querySelector<HTMLElement>(`[data-group="${left.current}"]`)?.focus();
      left.current = null;
    }
  }, [open, group]);

  // A dialog while open: the focus moves into it, Escape goes back a page or
  // closes it, and then the focus returns to whatever opened it (the gear).
  // Closed, it is inert, so its controls aren't reachable with Tab while it
  // waits off-screen.
  const onEscape = useRef(onClose);
  useEffect(() => {
    onEscape.current = group ? back : onClose;
  });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // An open menu closes by itself
      if (e.key !== "Escape" || (e.target as Element).closest?.("[role=menu]")) return;
      e.stopPropagation();
      onEscape.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, [open]);

  return (
    <>
      {/* A press outside closes it. It stays clear: the music shows what changes */}
      {open && <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 999 }} />}

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        inert={!open}
        style={{
          position: "fixed",
          right: 0,
          top: 0,
          height: "100dvh",
          width: "min(360px + var(--safe-right), 100vw)",
          paddingRight: "var(--safe-right)",
          zIndex: 1000,
          transform: open ? "translateX(0)" : "translateX(100%)",
          transition: "transform 0.2s ease, box-shadow 0.2s ease",
          background: "var(--color-surface)",
          borderLeft: "1.5px solid var(--color-line)",
          // Closed, the panel waits just off the right edge: its shadow would
          // darken the edge of every view, so it only casts one while open
          boxShadow: open ? "-6px 0 24px rgba(0,0,0,0.14)" : "none",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexShrink: 0,
            padding: "14px 20px",
            borderBottom: "1px solid var(--color-border)",
          }}
        >
          {group && (
            <IconButton ref={backRef} label="Back to all settings" onClick={back}>
              <path d="M8 1.5 3.5 6 8 10.5" />
            </IconButton>
          )}
          <h2 className="title-hand" style={{ flex: 1, fontSize: 22 }}>
            {group?.name ?? "Settings"}
          </h2>
          <IconButton ref={closeRef} label="Close settings" onClick={onClose}>
            <path d="m2 2 8 8M10 2l-8 8" />
          </IconButton>
        </div>

        <div
          ref={bodyRef}
          style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "6px 20px 18px" }}
        >
          {group ? <group.Body /> : <FirstPage onEnter={enter} />}
        </div>
      </div>
    </>
  );
}

function IconButton({
  ref,
  label,
  onClick,
  children,
}: {
  ref: React.Ref<HTMLButtonElement>;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      onClick={onClick}
      title={label}
      aria-label={label}
      className="touch-hit"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: 28,
        height: 28,
        padding: 0,
        background: "var(--color-surface-2)",
        border: "1.5px solid var(--color-line)",
        borderRadius: 10,
        color: "var(--color-text)",
        cursor: "pointer",
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" {...LINES}>
        {children}
      </svg>
    </button>
  );
}

const LINES = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function FirstPage({ onEnter }: { onEnter: (g: Group) => void }) {
  const dark = useAppStore((s) => s.settings.theme === "dark");
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100%" }}>
      <Instrument />
      <Transpose />
      <CountIn />
      <SecondsOnScreen />
      <Hands />
      <FingerNumbers />
      <SheetNoteNames label="Note names on the sheet" />

      <SubHead>All settings</SubHead>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, paddingTop: 6 }}>
        {GROUPS.map((g) => (
          <button
            key={g.name}
            data-group={g.name}
            className="settings-group"
            onClick={() => onEnter(g)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              height: 42,
              padding: "0 11px",
              border: "1.5px solid var(--color-line)",
              borderRadius: 10,
              color: "var(--color-text)",
              fontSize: 13.5,
              fontFamily: "inherit",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              aria-hidden="true"
              style={{ flexShrink: 0, color: "var(--color-accent-text)" }}
              {...LINES}
            >
              <path d={g.icon} />
            </svg>
            {g.name}
          </button>
        ))}
      </div>

      <a
        href="https://ko-fi.com/gigliof"
        target="_blank"
        rel="noopener noreferrer"
        className="press"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          marginTop: 16,
          padding: "7px 0",
          borderRadius: 10,
          border: "1.5px solid var(--color-line)",
          background: "var(--color-accent-subtle)",
          color: "var(--color-accent-text)",
          fontSize: 12,
          textDecoration: "none",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...LINES}>
          <path d="M5 21 9 3h6l4 18zM11 21l4-18" />
          <circle cx="13" cy="12" r="1.5" />
        </svg>
        Buy me a metronome
      </a>
      {/* At the foot of the panel; right under the button when there's no room */}
      <div style={{ display: "flex", justifyContent: "center", marginTop: "auto", paddingTop: 16 }}>
        <a
          href="https://github.com/gigliof/bach-to-basics"
          target="_blank"
          rel="noopener noreferrer"
          style={{ lineHeight: 0 }}
        >
          <img
            src={appFile(dark ? "logo-header-dark.png" : "logo-header.png")}
            alt="Bach to Basics on GitHub"
            draggable={false}
            style={{ height: 50, width: "auto", display: "block" }}
          />
        </a>
      </div>
    </div>
  );
}
