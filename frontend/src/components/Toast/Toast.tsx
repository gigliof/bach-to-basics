import { InstallLink } from "../InstallLink";
import { installingHelps } from "../../utils/askServer";
import { useEffect } from "react";
import { DialogButton } from "../Dialog/Dialog";

// Shown whenever loadError is non-null. An error stays until dismissed with ✕
// (it may hold setup steps to follow); a notice goes away on its own.

export function ErrorToast({
  message,
  onDismiss,
  tone = "error",
  action,
}: {
  message: string;
  onDismiss: () => void;
  /** "info": a message that isn't a failure, in the accent colour */
  tone?: "error" | "info";
  /** What to do about it. It stays until then, or until dismissed */
  action?: { label: string; onClick: () => void };
}) {
  const stays = !!action;
  useEffect(() => {
    if (tone !== "info" || stays) return;
    const t = setTimeout(onDismiss, 6_000);
    return () => clearTimeout(t);
  }, [message, onDismiss, tone, stays]);

  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      style={{
        position: "fixed",
        bottom: 88, // above the transport bar
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2000,
        maxWidth: 520,
        width: "calc(100% - 32px)",
        background: "var(--color-surface)",
        border:
          tone === "info"
            ? "1.5px solid var(--color-line)"
            : "1px solid color-mix(in srgb, var(--color-danger) 50%, transparent)",
        borderRadius: 10,
        boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
        padding: "10px 14px",
        display: "flex",
        alignItems: action ? "center" : "flex-start",
        gap: 10,
        fontSize: 12,
        color: "var(--color-text)",
        lineHeight: 1.5,
      }}
    >
      {/* Warning / info icon */}
      <span
        style={{
          color: tone === "info" ? "var(--color-accent-text)" : "var(--color-danger-text)",
          fontSize: 16,
          lineHeight: 1.2,
          flexShrink: 0,
        }}
      >
        {tone === "info" ? "♪" : "⚠"}
      </span>
      <span style={{ flex: 1, wordBreak: "break-word" }}>
        {message.split("\n").map((line, i) => (
          <span key={i}>
            {line}
            {i < message.split("\n").length - 1 && <br />}
          </span>
        ))}
        {installingHelps(message) && (
          <>
            {" "}
            <InstallLink />
          </>
        )}
      </span>
      {action && <DialogButton onClick={action.onClick}>{action.label}</DialogButton>}
      <button
        onClick={onDismiss}
        aria-label={tone === "info" ? "Dismiss" : "Dismiss error"}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--color-text-muted)",
          fontSize: 16,
          lineHeight: 1,
          flexShrink: 0,
          padding: "0 2px",
        }}
      >
        ✕
      </button>
    </div>
  );
}
