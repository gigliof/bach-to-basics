/** The chosen one may be past the edge */
const intoView = (el: HTMLElement | null) =>
  el?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** A row of choices, like the Library's "Sort by"; its name is for screen readers */
export function PillGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    // On a phone they slide sideways rather than shrink. The room above and
    // below is for the buttons' touch areas, which this would cut
    <div
      style={{
        maxWidth: "100%",
        margin: "-9px 0",
        padding: "9px 0",
        overflowX: "auto",
        overflowY: "hidden",
        scrollbarWidth: "none",
      }}
    >
      <div
        role="group"
        aria-label={label}
        style={{
          display: "flex",
          width: "max-content",
          padding: 3,
          background: "var(--color-surface-2)",
          border: "1px solid var(--color-border)",
          borderRadius: 999,
        }}
      >
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              onClick={() => onChange(o.value)}
              aria-pressed={active}
              ref={active ? intoView : undefined}
              className="font-semibold touch-hit hit-seg"
              style={{
                padding: "4px 12px",
                fontSize: 12,
                borderRadius: 999,
                border: "none",
                background: active ? "var(--color-accent)" : "transparent",
                color: active ? "var(--color-on-accent)" : "var(--color-text-muted)",
                cursor: "pointer",
                fontFamily: "inherit",
                whiteSpace: "nowrap",
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
