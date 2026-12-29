import { Segmented } from "../Dialog/Dialog";

/** A choice in the song's menu: its name, a fact about what's chosen, and a line about it */
export function SongChoice<T extends string>({
  label,
  fact,
  testId,
  value,
  onChange,
  options,
  hint,
}: {
  label: string;
  fact: string;
  testId: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  hint: string;
}) {
  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          padding: "4px 10px",
          fontSize: 11,
          color: "var(--color-text-muted)",
        }}
      >
        <span>{label}</span>
        <span data-testid={testId}>{fact}</span>
      </div>
      <div style={{ margin: "0 6px" }}>
        <Segmented<T> label={label} value={value} onChange={onChange} options={options} />
      </div>
      <div style={{ padding: "6px 10px 4px", fontSize: 12, color: "var(--color-text-muted)" }}>
        {hint}
      </div>
    </>
  );
}
