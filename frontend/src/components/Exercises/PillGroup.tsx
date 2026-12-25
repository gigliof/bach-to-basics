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
    <div
      role="group"
      aria-label={label}
      style={{
        display: "flex",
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
            className="font-semibold touch-hit hit-seg"
            style={{
              padding: "4px clamp(7px, 2vw, 12px)", // five fit on a phone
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
  );
}
