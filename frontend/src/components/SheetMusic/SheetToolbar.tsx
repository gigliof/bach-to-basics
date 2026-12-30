/** What the bars of tools over the sheet share (SheetInk, SheetFix) */
import { DialogButton } from "../Dialog/Dialog";
import { useEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { iconProps } from "./sheetToolbarStyle";

/** Docks a bar to the sheet's visible area (the button that opens it is in the
 * transport bar): along its bottom edge, or below it when it's a short strip.
 * `corner`: at the right of that edge */
export function SheetDock({
  areaRef,
  below,
  corner = false,
  children,
}: {
  areaRef: RefObject<HTMLElement | null>;
  below: boolean;
  corner?: boolean;
  children: (style: CSSProperties) => ReactNode;
}) {
  const [area, setArea] = useState<DOMRect | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const update = () => setArea(el.getBoundingClientRect());
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [areaRef, below]);

  if (!area || area.width === 0) return null;
  if (corner)
    return children({
      position: "fixed",
      left: area.right - 12,
      top: area.bottom - 12,
      transform: "translate(-100%, -100%)",
      zIndex: 40,
    });
  return children({
    position: "fixed",
    left: area.left + area.width / 2,
    top: below ? area.bottom + 8 : area.bottom - 12,
    transform: below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
    zIndex: 40,
  });
}

export function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 34,
        height: 34,
        flexShrink: 0, // on a phone the bar scrolls instead
        borderRadius: 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.35 : 1,
        border: `1px solid ${active ? "var(--color-accent)" : "transparent"}`,
        background: active ? "var(--color-accent-subtle)" : "transparent",
        color: active ? "var(--color-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}

export const Divider = () => (
  <span
    style={{ width: 1, alignSelf: "stretch", margin: "4px 2px", background: "var(--color-border)" }}
  />
);

export const UndoIcon = ({ flip = false }: { flip?: boolean }) => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    {...iconProps}
    style={flip ? { transform: "scaleX(-1)" } : undefined}
  >
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
  </svg>
);

/** Asks once more, in its place, before it does it */
export function ConfirmButton({
  testId,
  label,
  confirm,
  title,
  disabled,
  onConfirm,
}: {
  testId: string;
  label: string;
  confirm: string;
  title: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(false), 3000);
    return () => clearTimeout(t);
  }, [asked]);
  const asking = asked && !disabled;
  return (
    <button
      type="button"
      className="press"
      data-testid={testId}
      disabled={disabled}
      title={title}
      onClick={() => {
        setAsked(!asked);
        if (asked) onConfirm();
      }}
      style={{
        height: 32,
        flexShrink: 0,
        padding: "0 10px",
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "inherit",
        whiteSpace: "nowrap",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1,
        border: `1.5px solid ${asking ? "color-mix(in srgb, var(--color-danger) 55%, transparent)" : "var(--color-line)"}`,
        background: asking
          ? "color-mix(in srgb, var(--color-danger) 8%, transparent)"
          : "var(--color-surface-2)",
        color: asking ? "var(--color-danger-text)" : "var(--color-text-muted)",
      }}
    >
      {asking ? confirm : label}
    </button>
  );
}

export function DoneButton({
  testId,
  title,
  onClick,
}: {
  testId: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <DialogButton primary testId={testId} title={title} onClick={onClick}>
      Done
    </DialogButton>
  );
}
