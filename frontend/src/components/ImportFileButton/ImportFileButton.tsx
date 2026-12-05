/**
 * The big "Import a file" button of the empty screens (Practice with nothing
 * open, an empty Library): accent fill, a soft glow that grows on hover.
 */
export function ImportFileButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        pointerEvents: "all",
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "11px 28px",
        background: "var(--color-accent)",
        color: "var(--color-on-accent)",
        border: "none",
        borderRadius: 10,
        fontSize: 14,
        fontWeight: 600,
        cursor: "pointer",
        boxShadow: "0 0 24px var(--color-accent-glow)",
        fontFamily: "inherit",
        transition: "all 0.15s",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "translateY(-1px)";
        e.currentTarget.style.boxShadow =
          "0 0 34px color-mix(in srgb, var(--color-accent) 60%, transparent)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "";
        e.currentTarget.style.boxShadow = "0 0 24px var(--color-accent-glow)";
      }}
    >
      <UploadIcon />
      Import a file
    </button>
  );
}

const UploadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5v-2z" />
  </svg>
);
