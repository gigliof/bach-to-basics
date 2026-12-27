/** A small button in the panels next to the sheet music (the original, the video) */
export function BarButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex items-center justify-center rounded transition-colors shrink-0 touch-hit hit-icon"
      style={{
        width: 28,
        height: 28,
        fontSize: 15,
        lineHeight: 1,
        background: "var(--color-surface-2)",
        border: "1px solid var(--color-border)",
        color: "var(--color-text-muted)",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        fontFamily: "inherit",
      }}
    >
      {children}
    </button>
  );
}
