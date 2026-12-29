import { useEffect, useRef, useState } from "react";

/** A setting that shows only its value; its options open below it, in a menu like the Library's */
export function ChoiceMenu<T extends string | number>({
  label,
  options,
  value,
  onChange,
  align = "left",
  up = false,
}: {
  /** What it sets, for screen readers: the options say it themselves ("Both hands") */
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** The side of the button the menu lines up with (the left, if there's no room for the right) */
  align?: "left" | "right";
  /** Opens above the button: for one at the bottom of the screen */
  up?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // A press anywhere else closes it
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation(); // only the menu: Escape on the screen goes back to Practice
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const items = [
        ...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]"),
      ];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const to =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[to]?.focus();
    }
  };

  const current = options.find((o) => o.value === value)?.label;
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button
        ref={button}
        aria-label={`${label}: ${current}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || open) return;
          e.preventDefault();
          setOpen(true);
        }}
        className="font-semibold touch-hit choice-menu"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          padding: "5px 8px",
          fontSize: 12,
          fontFamily: "inherit",
          border: "none",
          borderRadius: 10,
          color: "var(--color-text)",
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        {current}
        <svg
          aria-hidden="true"
          width="9"
          height="9"
          viewBox="0 0 10 10"
          fill="none"
          stroke="var(--color-text-muted)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 3.5 5 6.5 8 3.5" />
        </svg>
      </button>
      {open && (
        <div
          ref={(menu) => {
            // On a narrow screen the row wraps, and the button can end up at the left
            if (!menu || menu.getBoundingClientRect().left >= 0) return;
            menu.style.right = "auto";
            menu.style.left = "0";
          }}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          style={{
            position: "absolute",
            [up ? "bottom" : "top"]: "calc(100% + 4px)",
            maxHeight: "min(300px, 50vh)",
            overflowY: "auto",
            [align]: 0,
            zIndex: 5,
            minWidth: 140,
            padding: 6,
            background: "var(--color-surface)",
            border: "1.5px solid var(--color-line)",
            borderRadius: 10,
            boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          {options.map((o) => {
            const chosen = o.value === value;
            return (
              <button
                key={o.value}
                role="menuitemradio"
                aria-checked={chosen}
                autoFocus={chosen}
                onClick={() => {
                  onChange(o.value);
                  close();
                }}
                className="choice-menu"
                style={{
                  padding: "8px 10px",
                  border: "none",
                  borderRadius: 5,
                  textAlign: "left",
                  fontSize: 13,
                  fontWeight: chosen ? 600 : 500,
                  fontFamily: "inherit",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  cursor: "pointer",
                  color: chosen ? "var(--color-accent-text)" : "var(--color-text)",
                }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
