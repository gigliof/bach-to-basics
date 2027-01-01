/** The drawing tools: pen, highlighter, stamps, text, shapes, eraser, with their colours and sizes */
import { useRef, useState } from "react";
import type { InkColor, InkStampKind } from "@bach-to-basics/shared";
import { useAppStore } from "../../store/useAppStore";
import { type InkToolChoice } from "../../store/settings";
import {
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  SHAPE_KINDS,
  STAMPS,
  STAMP_COLORS,
  STAMP_GROUPS,
  inkCss,
} from "../../utils/sheetInk";
import { ConfirmButton, Divider, DoneButton, ToolButton, UndoIcon } from "./SheetToolbar";
import { TOOLBAR } from "./sheetToolbarStyle";
import { SHAPE_LABELS, currentShape, currentStamp } from "./inkTools";
import { StampGlyph } from "./StampGlyph";
import {
  PenIcon,
  HighlighterIcon,
  StampIcon,
  TextIcon,
  ShapesIcon,
  ShapeKindIcon,
  EraserIcon,
} from "./inkIcons";

export function InkToolbar({ style, opensUp }: { style: React.CSSProperties; opensUp: boolean }) {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const hasStrokes = useAppStore((s) => (s.document?.annotations?.length ?? 0) > 0);
  const canUndo = useAppStore(
    (s) => s.inkHistory.docId === s.document?.id && s.inkHistory.past.length > 0
  );
  const canRedo = useAppStore(
    (s) => s.inkHistory.docId === s.document?.id && s.inkHistory.future.length > 0
  );
  const bar = useRef<HTMLDivElement>(null);
  const [palette, setPalette] = useState<DOMRect | null>(null);
  const togglePalette = () =>
    setPalette((open) => (open ? null : (bar.current?.getBoundingClientRect() ?? null)));

  const tool = settings.inkTool;
  const isStampTool = tool === "stamp";
  const isHighlighter = tool === "highlighter";
  const stamp = currentStamp(settings.stamp);
  const shape = currentShape(settings.shape);
  // Each tool keeps its own colour and size
  const options = {
    pen: { colors: PEN_COLORS, color: settings.penColor, size: settings.penSize },
    highlighter: {
      colors: HIGHLIGHTER_COLORS,
      color: settings.highlighterColor,
      size: settings.highlighterSize,
    },
    stamp: { colors: STAMP_COLORS, color: settings.stampColor, size: settings.stampSize },
    text: { colors: PEN_COLORS, color: settings.textColor, size: settings.textSize },
    shape: { colors: PEN_COLORS, color: settings.shapeColor, size: settings.shapeSize },
    eraser: { colors: [], color: "ink" as InkColor, size: 1 },
  }[tool];
  const { colors, color, size } = options;
  const sizeLabels =
    tool === "stamp" || tool === "text" ? ["Small", "Medium", "Large"] : ["Fine", "Medium", "Bold"];
  const setColor = (c: InkColor) =>
    updateSettings(
      {
        pen: { penColor: c },
        highlighter: { highlighterColor: c },
        stamp: { stampColor: c },
        text: { textColor: c },
        shape: { shapeColor: c },
        eraser: {},
      }[tool]
    );
  const setSize = (i: number) =>
    updateSettings(
      {
        pen: { penSize: i },
        highlighter: { highlighterSize: i },
        stamp: { stampSize: i },
        text: { textSize: i },
        shape: { shapeSize: i },
        eraser: {},
      }[tool]
    );
  const pickTool = (next: InkToolChoice) => {
    setPalette(null);
    updateSettings({ inkTool: next });
  };

  return (
    <>
      {palette && isStampTool && (
        <StampPalette
          anchor={palette}
          opensUp={opensUp}
          selected={stamp}
          onPick={(k) => {
            updateSettings({ stamp: k });
            setPalette(null);
          }}
        />
      )}
      <div
        ref={bar}
        data-sheet-control
        data-testid="ink-toolbar"
        role="toolbar"
        aria-label="Annotation tools"
        style={{
          ...style,
          ...TOOLBAR,
        }}
      >
        <ToolButton label="Pen" active={tool === "pen"} onClick={() => pickTool("pen")}>
          <PenIcon size={17} />
        </ToolButton>
        <ToolButton
          label="Highlighter"
          active={tool === "highlighter"}
          onClick={() => pickTool("highlighter")}
        >
          <HighlighterIcon />
        </ToolButton>
        <ToolButton
          label="Stamps (music symbols)"
          active={isStampTool}
          onClick={() => {
            if (isStampTool) return togglePalette();
            updateSettings({ inkTool: "stamp" });
            setPalette(bar.current?.getBoundingClientRect() ?? null);
          }}
        >
          <StampIcon />
        </ToolButton>
        <ToolButton
          label="Text (tap to type, tap a text to edit)"
          active={tool === "text"}
          onClick={() => pickTool("text")}
        >
          <TextIcon />
        </ToolButton>
        <ToolButton
          label="Shapes (line, arrow, ellipse, rectangle)"
          active={tool === "shape"}
          onClick={() => pickTool("shape")}
        >
          <ShapesIcon />
        </ToolButton>
        <ToolButton
          label="Eraser (removes whole strokes and objects)"
          active={tool === "eraser"}
          onClick={() => pickTool("eraser")}
        >
          <EraserIcon />
        </ToolButton>

        {tool !== "eraser" && (
          <>
            <Divider />
            {isStampTool && (
              <button
                type="button"
                data-testid="stamp-choose"
                aria-label={`Stamp: ${STAMPS[stamp].label} (choose another)`}
                aria-expanded={!!palette}
                title="Choose the symbol to place"
                onClick={togglePalette}
                style={{
                  minWidth: 44,
                  height: 34,
                  padding: "0 6px",
                  borderRadius: 10,
                  cursor: "pointer",
                  border: `1.5px solid ${palette ? "var(--color-accent)" : "var(--color-line)"}`,
                  background: palette ? "var(--color-accent-subtle)" : "transparent",
                  color: "var(--color-text)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                }}
              >
                <StampPreview kind={stamp} px={26} />
                <span aria-hidden style={{ fontSize: 10, opacity: 0.6 }}>
                  ▾
                </span>
              </button>
            )}
            {tool === "shape" &&
              SHAPE_KINDS.map((k) => (
                <ToolButton
                  key={k}
                  label={`Shape: ${SHAPE_LABELS[k]}`}
                  active={k === shape}
                  onClick={() => updateSettings({ shape: k })}
                >
                  <ShapeKindIcon kind={k} />
                </ToolButton>
              ))}
            {tool === "shape" && <Divider />}
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour: ${c === "ink" ? "black" : c}`}
                aria-pressed={c === color}
                title={c === "ink" ? "Black" : c[0]!.toUpperCase() + c.slice(1)}
                onClick={() => setColor(c)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 10,
                  cursor: "pointer",
                  padding: 0,
                  border: `2px solid ${c === color ? "var(--color-accent)" : "transparent"}`,
                  background: "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 10,
                    background: inkCss(
                      c,
                      isHighlighter ? "highlighter" : "pen",
                      "var(--color-text)"
                    ),
                    opacity: isHighlighter ? 0.75 : 1,
                    border: "1px solid rgba(0,0,0,0.12)",
                  }}
                />
              </button>
            ))}
            <Divider />
            {[0, 1, 2].map((i) => (
              <button
                key={i}
                type="button"
                aria-label={sizeLabels[i]}
                aria-pressed={i === size}
                title={sizeLabels[i]}
                onClick={() => setSize(i)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 10,
                  cursor: "pointer",
                  padding: 0,
                  border: `1px solid ${i === size ? "var(--color-accent)" : "transparent"}`,
                  background: i === size ? "var(--color-accent-subtle)" : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <span
                  style={{
                    width: [4, 7, 11][i],
                    height: [4, 7, 11][i],
                    borderRadius: 10,
                    background: "var(--color-text)",
                  }}
                />
              </button>
            ))}
          </>
        )}

        <Divider />
        <ToolButton
          label="Undo"
          disabled={!canUndo}
          onClick={() => useAppStore.getState().undoInk()}
        >
          <UndoIcon />
        </ToolButton>
        <ToolButton
          label="Redo"
          disabled={!canRedo}
          onClick={() => useAppStore.getState().redoInk()}
        >
          <UndoIcon flip />
        </ToolButton>
        <ConfirmButton
          testId="ink-clear"
          label="Clear"
          confirm="Clear all?"
          title="Remove every annotation on this song (Undo brings them back)"
          disabled={!hasStrokes}
          onConfirm={() => useAppStore.getState().setAnnotations([])}
        />
        <DoneButton
          testId="ink-done"
          title="Stop drawing (Esc)"
          onClick={() => useAppStore.getState().setInkMode(false)}
        />
      </div>
    </>
  );
}

/** A stamp's glyph centred in a small box, for the toolbar and the palette */
function StampPreview({ kind, px }: { kind: InkStampKind; px: number }) {
  const def = STAMPS[kind];
  // Scale wide glyphs (Ped., hairpins) down to fit the box
  const [x0, y0, x1, y1] = def.box;
  const fontPx = Math.min(
    px,
    (px * 1.1) / Math.max(x1 - x0, 0.01),
    (px / Math.max(y1 - y0, 0.01)) * 0.75
  );
  return (
    <svg width={px} height={px} aria-hidden style={{ overflow: "visible" }}>
      <StampGlyph
        x={px / 2}
        y={px / 2}
        stamp={kind}
        color="ink"
        fontPx={fontPx}
        notation="currentColor"
      />
    </svg>
  );
}

/** The symbols to choose from, grouped, above (or below) the toolbar */
function StampPalette({
  anchor,
  opensUp,
  selected,
  onPick,
}: {
  anchor: DOMRect;
  opensUp: boolean;
  selected: InkStampKind;
  onPick: (k: InkStampKind) => void;
}) {
  return (
    <div
      data-sheet-control
      data-testid="stamp-palette"
      role="dialog"
      aria-label="Stamps"
      style={{
        position: "fixed",
        left: anchor.left + anchor.width / 2,
        top: opensUp ? anchor.top - 8 : anchor.bottom + 8,
        transform: opensUp ? "translate(-50%, -100%)" : "translate(-50%, 0)",
        zIndex: 41,
        width: "min(396px, calc(100vw - 16px))",
        padding: 8,
        borderRadius: 14,
        background: "var(--color-surface)",
        border: "1.5px solid var(--color-line)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      {STAMP_GROUPS.map((g) => (
        <div key={g.name}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--color-text-muted)",
              margin: "0 0 3px 2px",
            }}
          >
            {g.name}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
            {g.stamps.map((k) => (
              <button
                key={k}
                type="button"
                aria-label={`Stamp: ${STAMPS[k].label}`}
                aria-pressed={k === selected}
                title={STAMPS[k].label}
                onClick={() => onPick(k)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  padding: 0,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: `1px solid ${k === selected ? "var(--color-accent)" : "transparent"}`,
                  background: k === selected ? "var(--color-accent-subtle)" : "transparent",
                  color: "var(--color-text)",
                }}
              >
                <StampPreview kind={k} px={26} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
