/**
 * The big "Import a file" button of the empty screens (Practice with nothing
 * open, an empty Library).
 */
export function ImportFileButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="press"
      onClick={onClick}
      style={{
        pointerEvents: "all",
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "11px 28px",
        background: "var(--color-accent)",
        color: "var(--color-on-accent)",
        border: "1.5px solid var(--color-line)",
        borderRadius: 10,
        fontSize: 14,
        fontWeight: 600,
        cursor: "pointer",
        fontFamily: "inherit",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--color-accent-hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "var(--color-accent)";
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
