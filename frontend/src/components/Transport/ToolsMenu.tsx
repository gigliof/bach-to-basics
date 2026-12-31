import { usePopover } from "../../hooks/usePopover";
import { usePractiseBars } from "../../store/practiseBars";
import { useScoreFix } from "../../store/scoreFix";
import { useAppState } from "../../store/useAppStore";
import { isExerciseId } from "../../utils/exerciseId";
import { ChipBtn } from "./ChipBtn";
import { Menu, MenuItem, MenuLine } from "./Menu";

/** What can sit next to the sheet music */
export type Beside = "video" | "original" | null;

export interface ToolsMenuProps {
  beside: Beside;
  onBeside: (next: Beside) => void;
  onFocus: () => void;
}

/** What's used now and then; the button shows what is on */
export function ToolsMenu({ beside, onBeside, onFocus }: ToolsMenuProps) {
  const {
    document: doc,
    settings,
    updateSettings,
    videoOn,
    testState,
    openTestSetup,
    cancelTest,
    inkMode,
    setInkMode,
    fromMemory,
  } = useAppState(
    "document",
    "settings",
    "updateSettings",
    "videoOn",
    "testState",
    "openTestSetup",
    "cancelTest",
    "inkMode",
    "setInkMode",
    "fromMemory"
  );
  const { fixing, setFixing } = useScoreFix();
  const {
    ref: menuRef,
    open: menuOpen,
    place: menuPlace,
    toggle: toggleMenu,
    close: closeMenu,
  } = usePopover("right");

  const hasSheet = !!(doc?.musicXml || doc?.mxlBuffer);
  const sheetShown = hasSheet && settings.layoutMode !== "falling";
  const testing = testState?.phase === "running";
  const drawing = inkMode && sheetShown;
  const exercise = !!doc && isExerciseId(doc.id);
  // (Not before its notes are in: they'd come without what was fixed)
  const canFix = !!doc?.musicXml && doc.notes.length > 0 && !exercise && !doc.version && !testing;
  const canTest = !!doc?.notes.length && !videoOn;

  /** Close the menu and do it; what works on the sheet brings the sheet up */
  const choose =
    (action: () => void, onSheet = false) =>
    () => {
      closeMenu();
      if (onSheet && !sheetShown) updateSettings({ layoutMode: "sheet" });
      action();
    };

  const on = testing
    ? { icon: <TestIcon />, label: "Testing" }
    : drawing
      ? { icon: <PenIcon />, label: "Draw" }
      : fixing
        ? { icon: <FixIcon />, label: "Fix" }
        : beside === "video"
          ? { icon: null, label: "Video" }
          : beside === "original"
            ? { icon: null, label: "Original" }
            : null;

  return (
    <div ref={menuRef} className="shrink-0">
      <ChipBtn
        testId="tools-menu"
        active={!!on || menuOpen}
        onClick={toggleMenu}
        title="Draw, fix notes, take a test, play with a video, full screen"
        aria-label={on ? `Tools: ${on.label}` : "Tools"}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        {on?.icon}
        {on?.label ?? "Tools"}
      </ChipBtn>
      {menuPlace && (
        <Menu place={menuPlace}>
          <MenuItem
            label="Draw on the score"
            sublabel={drawing ? "on" : hasSheet ? "" : "needs sheet music"}
            on={drawing}
            enabled={hasSheet}
            title="Draw on the score with the Pencil or the mouse"
            disabledReason="There's no sheet music to draw on"
            onClick={choose(() => setInkMode(!drawing), true)}
          />
          <MenuItem
            label="Fix notes"
            sublabel={
              fixing
                ? "on"
                : canFix
                  ? ""
                  : testing
                    ? "not during a test"
                    : exercise
                      ? "not in exercises"
                      : doc?.version
                        ? "in Original only"
                        : "needs sheet music"
            }
            on={fixing}
            enabled={canFix}
            title={
              sheetShown
                ? "Fix notes on the score that were read or written wrong"
                : "Change which hand plays a note. Sheet and Both can fix the rest of it"
            }
            disabledReason={
              exercise
                ? "Notes can be fixed in your own songs, not in the app's exercises"
                : doc?.version
                  ? "Fix the original: the easier versions follow. Or save this one as a new song"
                  : "Notes can't be fixed yet: the score isn't ready to play, or a test is running"
            }
            onClick={choose(() => setFixing(!fixing))}
          />
          {/* A test is played straight through: Wait is switched off for the run
              and restored afterwards */}
          <MenuItem
            label={testing ? "Cancel the test" : "Take a test"}
            sublabel={videoOn ? "hide the video first" : ""}
            enabled={testing || canTest}
            title={testing ? "Stop the test" : "Play the piece once and get a score"}
            disabledReason={
              videoOn ? "Hide the video to take a test" : "There are no notes to play"
            }
            onClick={choose(testing ? cancelTest : openTestSetup)}
          />
          <MenuItem
            label="Play from memory"
            sublabel={
              fromMemory
                ? "on"
                : !hasSheet
                  ? "needs sheet music"
                  : videoOn
                    ? "hide the video first"
                    : testing
                      ? "not during a test"
                      : ""
            }
            on={fromMemory}
            enabled={fromMemory || (hasSheet && canTest && !testing)}
            title={
              fromMemory
                ? "Stop playing from memory"
                : "Learn the piece by heart: its bars are covered as you go"
            }
            disabledReason={
              !hasSheet
                ? "There's no sheet music to learn"
                : videoOn
                  ? "Hide the video to play from memory"
                  : "Not now: a test is running, or there are no notes to play"
            }
            onClick={choose(() => {
              const { end, setChoosing } = usePractiseBars.getState();
              if (fromMemory) end();
              else setChoosing(true);
            })}
          />
          <MenuLine />
          <MenuItem
            label="Play with a video"
            sublabel={beside === "video" ? "on" : testing ? "not during a test" : "YouTube"}
            on={beside === "video"}
            enabled={hasSheet && !testing}
            title="Play along with a YouTube video, next to the sheet music"
            disabledReason={testing ? "Not during a test" : "A video needs sheet music to go with"}
            onClick={choose(() => onBeside(beside === "video" ? null : "video"))}
          />
          {doc?.original && (
            <MenuItem
              label="Show the original"
              sublabel={beside === "original" ? "on" : "photo or PDF"}
              on={beside === "original"}
              enabled={!fromMemory}
              disabledReason="Not while playing from memory"
              title="The photo or PDF this was read from, next to the sheet music"
              onClick={choose(() => onBeside(beside === "original" ? null : "original"))}
            />
          )}
          <MenuItem
            label="Focus: only the music"
            sublabel="F"
            enabled={!!doc}
            title="Only the music, full screen (F)"
            disabledReason="Open a song first"
            onClick={choose(onFocus)}
          />
        </Menu>
      )}
    </div>
  );
}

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
