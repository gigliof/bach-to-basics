import type { MusicDocument } from "@bach-to-basics/shared";
import { usePopover } from "../../hooks/usePopover";
import { usePractiseBars } from "../../store/practiseBars";
import { useScoreFix } from "../../store/scoreFix";
import { useTakes } from "../../store/takes";
import { useAppState } from "../../store/useAppStore";
import { isExerciseId } from "../../utils/exerciseId";
import { ChipBtn } from "./ChipBtn";
import { Menu, MenuItem, MenuLine } from "./Menu";
import {
  drawLine,
  fixLine,
  focusLine,
  memoryLine,
  originalLine,
  takesLine,
  testLine,
  toolInUse,
  videoLine,
  type Beside,
  type ToolFacts,
} from "./toolItems";

export interface ToolsMenuProps {
  beside: Beside;
  onBeside: (next: Beside) => void;
  onFocus: () => void;
}

/** What's used now and then; the button shows what is on */
export function ToolsMenu({ beside, onBeside, onFocus }: ToolsMenuProps) {
  const {
    document: doc,
    openTestSetup,
    cancelTest,
    setInkMode,
    updateSettings,
  } = useAppState("document", "openTestSetup", "cancelTest", "setInkMode", "updateSettings");
  const setFixing = useScoreFix((s) => s.setFixing);
  const setListOpen = useTakes((s) => s.setListOpen);
  const { ref, open, place, toggle, close } = usePopover("right");
  const facts = useToolFacts(beside);
  const inUse = toolInUse(facts);
  const { sheetShown, testing, drawing, fixing, fromMemory } = facts;

  /** Close the menu and do it */
  const choose = (action: () => void) => () => {
    close();
    action();
  };
  const draw = () => {
    if (!sheetShown) updateSettings({ layoutMode: "sheet" });
    setInkMode(!drawing);
  };
  const playFromMemory = () => {
    const { end, setChoosing } = usePractiseBars.getState();
    if (fromMemory) end();
    else setChoosing(true);
  };
  const show = (what: Beside) => () => onBeside(beside === what ? null : what);

  return (
    <div ref={ref} className="shrink-0">
      <ChipBtn
        testId="tools-menu"
        active={!!inUse || open}
        onClick={toggle}
        title="Draw, fix notes, take a test, your takes, play with a video, full screen"
        aria-label={inUse ? `Tools: ${inUse}` : "Tools"}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {inUse === "Testing" && <TestIcon />}
        {inUse === "Draw" && <PenIcon />}
        {inUse === "Fix" && <FixIcon />}
        {inUse ?? "Tools"}
      </ChipBtn>
      {place && (
        <Menu place={place}>
          <MenuItem {...drawLine(facts)} onClick={choose(draw)} />
          <MenuItem {...fixLine(facts)} onClick={choose(() => setFixing(!fixing))} />
          {/* A test is played straight through: Wait is switched off for the run
              and restored afterwards */}
          <MenuItem {...testLine(facts)} onClick={choose(testing ? cancelTest : openTestSetup)} />
          <MenuItem {...takesLine(facts)} onClick={choose(() => setListOpen(true))} />
          <MenuItem {...memoryLine(facts)} onClick={choose(playFromMemory)} />
          <MenuLine />
          <MenuItem {...videoLine(facts)} onClick={choose(show("video"))} />
          {doc?.original && (
            <MenuItem {...originalLine(facts)} onClick={choose(show("original"))} />
          )}
          <MenuItem {...focusLine(facts)} onClick={choose(onFocus)} />
        </Menu>
      )}
    </div>
  );
}

function useToolFacts(beside: Beside): ToolFacts {
  const { document, settings, videoOn, testState, inkMode, fromMemory } = useAppState(
    "document",
    "settings",
    "videoOn",
    "testState",
    "inkMode",
    "fromMemory"
  );
  const fixing = useScoreFix((s) => s.fixing);
  const listening = useTakes((s) => !!s.listening);
  const takes = useTakes((s) => s.kept.length + (s.last ? 1 : 0));
  const song = document && songFacts(document);
  const sheetShown = !!song?.hasSheet && settings.layoutMode !== "falling";
  return {
    song,
    sheetShown,
    beside,
    videoOn,
    testing: testState?.phase === "running",
    drawing: inkMode && sheetShown,
    fixing,
    fromMemory,
    listening,
    takes,
  };
}

const songFacts = (doc: MusicDocument): ToolFacts["song"] => ({
  hasSheet: !!(doc.musicXml || doc.mxlBuffer),
  // (Not before its notes are in: they'd come without what was fixed)
  fixable: !!doc.musicXml && doc.notes.length > 0,
  hasNotes: doc.notes.length > 0,
  exercise: isExerciseId(doc.id),
  easier: !!doc.version,
});

/** A note with an arrow up and one down */
const FixIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <ellipse cx="6.5" cy="18" rx="4" ry="3" fill="currentColor" />
    <path d="M10.5 18V4" />
    <path d="M19 5v14M16 8l3-3 3 3M16 16l3 3 3-3" />
  </svg>
);

const PenIcon = () => (
  <svg
    width="11"
    height="11"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M17 3l4 4L8 20l-5 1 1-5L17 3z" />
  </svg>
);

const TestIcon = () => (
  <svg width="11" height="11" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M7 2a1 1 0 0 0-1 1H4.5A1.5 1.5 0 0 0 3 4.5v13A1.5 1.5 0 0 0 4.5 19h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 15.5 3H14a1 1 0 0 0-1-1H7zm0 1.5h6V5H7V3.5zm6.03 5.47a.75.75 0 0 1 0 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-1.5-1.5a.75.75 0 1 1 1.06-1.06l.97.97 2.97-2.97a.75.75 0 0 1 1.06 0z" />
  </svg>
);
