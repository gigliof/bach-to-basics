/** What fixing the score shows on the sheet and on the falling notes alike */
import type { PickBox } from "../../hooks/usePickNotes";
import { useScoreFix } from "../../store/scoreFix";
import { ToolButton } from "./SheetToolbar";
import { iconProps } from "./sheetToolbarStyle";

export function SeveralButton() {
  const several = useScoreFix((s) => s.several);
  return (
    <ToolButton
      label="Choose several notes: tap them or drag around them (or Shift+click)"
      active={several}
      onClick={() => useScoreFix.getState().setSeveral(!several)}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
        <rect x="4" y="4" width="16" height="16" rx="3" strokeDasharray="4 3.2" />
      </svg>
    </ToolButton>
  );
}

/** The box dragged around several notes */
export const DraggedBox = ({ box, x, y }: { box: PickBox; x: number; y: number }) => (
  <div
    data-testid="fix-box"
    style={{
      position: "absolute",
      left: x + box.x,
      top: y + box.y,
      width: box.w,
      height: box.h,
      boxSizing: "border-box",
      borderRadius: 6,
      border: "1.5px dashed var(--color-accent)",
      background: "color-mix(in srgb, var(--color-accent) 10%, transparent)",
      pointerEvents: "none",
      zIndex: 6,
    }}
  />
);
