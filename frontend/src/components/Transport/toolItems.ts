/** What each line of the Tools menu says, and whether it can be chosen now. */
import type { MenuItemProps } from "./Menu";

/** What can sit next to the sheet music */
export type Beside = "video" | "original" | null;

/** What the tools depend on */
export interface ToolFacts {
  /** The open song, or null */
  song: {
    hasSheet: boolean;
    /** The score can be changed, and its notes are in */
    fixable: boolean;
    hasNotes: boolean;
    exercise: boolean;
    /** An easier version, not the original */
    easier: boolean;
  } | null;
  sheetShown: boolean;
  beside: Beside;
  videoOn: boolean;
  testing: boolean;
  drawing: boolean;
  fixing: boolean;
  fromMemory: boolean;
  /** A take is being listened to */
  listening: boolean;
  /** How many takes there are of the song */
  takes: number;
}

type Line = Omit<MenuItemProps, "onClick">;

/** The tool in use, for the menu's button */
export function toolInUse(
  f: ToolFacts
): "Testing" | "Take" | "Draw" | "Fix" | "Video" | "Original" | null {
  if (f.testing) return "Testing";
  if (f.listening) return "Take";
  if (f.drawing) return "Draw";
  if (f.fixing) return "Fix";
  if (f.beside === "video") return "Video";
  return f.beside === "original" ? "Original" : null;
}

/** Said of what can't be done with a take open */
const TAKE_OPEN = {
  short: "close the take first",
  full: "Close the take you're listening to first",
};

export function drawLine({ song, drawing, listening }: ToolFacts): Line {
  const hasSheet = !!song?.hasSheet;
  return {
    label: "Draw on the score",
    sublabel: drawing ? "on" : !hasSheet ? "needs sheet music" : listening ? TAKE_OPEN.short : "",
    on: drawing,
    enabled: hasSheet && !listening,
    title: "Draw on the score with the Pencil or the mouse",
    disabledReason: hasSheet ? TAKE_OPEN.full : "There's no sheet music to draw on",
  };
}

/** Why the notes can't be fixed now, in short and in full; null if they can */
function whyNotFix({
  song,
  testing,
  listening,
}: ToolFacts): { short: string; full: string } | null {
  const notYet = "Notes can't be fixed yet: the score isn't ready to play, or a test is running";
  const full = song?.exercise
    ? "Notes can be fixed in your own songs, not in the app's exercises"
    : song?.easier
      ? "Fix the original: the easier versions follow. Or save this one as a new song"
      : notYet;
  if (testing) return { short: "not during a test", full };
  if (song?.exercise) return { short: "not in exercises", full };
  if (song?.easier) return { short: "in Original only", full };
  if (!song?.fixable) return { short: "needs sheet music", full };
  return listening ? TAKE_OPEN : null;
}

export function fixLine(f: ToolFacts): Line {
  const no = whyNotFix(f);
  return {
    label: "Fix notes",
    sublabel: f.fixing ? "on" : (no?.short ?? ""),
    on: f.fixing,
    enabled: !no,
    title: f.sheetShown
      ? "Fix notes on the score that were read or written wrong"
      : "Change which hand plays a note. Sheet and Both can fix the rest of it",
    disabledReason: no?.full,
  };
}

const canTest = ({ song, videoOn, listening }: ToolFacts) =>
  !!song?.hasNotes && !videoOn && !listening;

export function testLine(f: ToolFacts): Line {
  const { testing, videoOn, listening } = f;
  return {
    label: testing ? "Cancel the test" : "Take a test",
    sublabel: videoOn ? "hide the video first" : listening ? TAKE_OPEN.short : "",
    enabled: testing || canTest(f),
    title: testing ? "Stop the test" : "Play the piece once and get a score",
    disabledReason: videoOn
      ? "Hide the video to take a test"
      : listening
        ? TAKE_OPEN.full
        : "There are no notes to play",
  };
}

export function takesLine({ song, videoOn, testing, takes }: ToolFacts): Line {
  return {
    label: "Your takes",
    sublabel: videoOn
      ? "hide the video first"
      : testing
        ? "not during a test"
        : takes
          ? String(takes)
          : "none yet",
    enabled: !!song?.hasNotes && !videoOn && !testing,
    title: "Listen to what you played, keep it and compare it",
    disabledReason: videoOn
      ? "Hide the video to listen to your takes"
      : testing
        ? "Not during a test"
        : "There are no notes to play",
  };
}

export function memoryLine(f: ToolFacts): Line {
  const no = !f.song?.hasSheet
    ? { short: "needs sheet music", full: "There's no sheet music to learn" }
    : f.videoOn
      ? { short: "hide the video first", full: "Hide the video to play from memory" }
      : f.listening
        ? TAKE_OPEN
        : {
            short: f.testing ? "not during a test" : "",
            full: "Not now: a test is running, or there are no notes to play",
          };
  return {
    label: "Play from memory",
    sublabel: f.fromMemory ? "on" : no.short,
    on: f.fromMemory,
    enabled: f.fromMemory || (!!f.song?.hasSheet && canTest(f) && !f.testing),
    title: f.fromMemory
      ? "Stop playing from memory"
      : "Learn the piece by heart: its bars are covered as you go",
    disabledReason: no.full,
  };
}

export function videoLine({ song, beside, testing, listening }: ToolFacts): Line {
  const on = beside === "video";
  return {
    label: "Play with a video",
    sublabel: on ? "on" : testing ? "not during a test" : listening ? TAKE_OPEN.short : "YouTube",
    on,
    enabled: !!song?.hasSheet && !testing && !listening,
    title: "Play along with a YouTube video, next to the sheet music",
    disabledReason: testing
      ? "Not during a test"
      : listening
        ? TAKE_OPEN.full
        : "A video needs sheet music to go with",
  };
}

export function originalLine({ beside, fromMemory }: ToolFacts): Line {
  const on = beside === "original";
  return {
    label: "Show the original",
    sublabel: on ? "on" : "photo or PDF",
    on,
    enabled: !fromMemory,
    title: "The photo or PDF this was read from, next to the sheet music",
    disabledReason: "Not while playing from memory",
  };
}

export function focusLine({ song }: ToolFacts): Line {
  return {
    label: "Focus: only the music",
    sublabel: "F",
    enabled: !!song,
    title: "Only the music, full screen (F)",
    disabledReason: "Open a song first",
  };
}
