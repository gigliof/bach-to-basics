/**
 * One colour per pitch, in the order of the Boomwhackers rainbow that
 * MuseScore's colour-notes plugin and many beginner books use: C red, D
 * orange, E yellow, F lime, G teal, A indigo, B pink, with the sharps / flats
 * in between.
 *
 * There are two sets of the same hues. The light set is darkened so thin
 * noteheads stay readable on white paper (yellow and lime would vanish); the
 * dark set is brightened for the dark theme. Every colour keeps at least 3:1
 * contrast with its background, the WCAG minimum for graphics.
 */

/** Pitch colours for light backgrounds, C to B */
export const PITCH_COLORS_LIGHT = [
  "#D41A42", // C
  "#D9480F", // C#
  "#C76400", // D
  "#A86F00", // D#
  "#8C7A00", // E
  "#5E8C12", // F
  "#1E8A3C", // F#
  "#0B8278", // G
  "#1D5FD6", // G#
  "#4B3FCF", // A
  "#8A2FCF", // A#
  "#C42775", // B
] as const;

/** Pitch colours for dark backgrounds, C to B */
export const PITCH_COLORS_DARK = [
  "#FF5C70", // C
  "#FF8549", // C#
  "#FFA53D", // D
  "#FFC53D", // D#
  "#FDE047", // E
  "#BEF264", // F
  "#6EE787", // F#
  "#2DD4BF", // G
  "#60A5FA", // G#
  "#9FA8FF", // A
  "#C98BFF", // A#
  "#FF6FB5", // B
] as const;

/** Where pitch colours are shown */
export type PitchColorMode = "off" | "sheet" | "all";

export function pitchColorsOnSheet(mode: PitchColorMode | string | undefined): boolean {
  return mode === "sheet" || mode === "all";
}

export function pitchColorsEverywhere(mode: PitchColorMode | string | undefined): boolean {
  return mode === "all";
}

/** Which set of pitch colours a canvas uses (by the app theme) */
export type PitchPalette = "light" | "dark";

/** The palette for falling notes and keys, or null when they keep hand colours */
export function pitchPaletteFor(settings: {
  pitchColors?: string;
  theme?: string;
}): PitchPalette | null {
  if (!pitchColorsEverywhere(settings.pitchColors)) return null;
  return settings.theme === "dark" ? "dark" : "light";
}

export function pitchColor(midi: number, dark: boolean): string {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return (dark ? PITCH_COLORS_DARK : PITCH_COLORS_LIGHT)[pc];
}

export function pitchColorNum(midi: number, dark: boolean): number {
  return parseInt(pitchColor(midi, dark).slice(1), 16);
}

/** The colour with each channel flipped (what CSS invert(1) turns it back from) */
export function invertHex(hex: string): string {
  const n = parseInt(hex.slice(1), 16) ^ 0xffffff;
  return `#${n.toString(16).padStart(6, "0").toUpperCase()}`;
}

/**
 * How the sheet is drawn: on light paper, or dark. In the dark theme the
 * score is drawn black-on-white and turned dark with CSS invert(1), so its
 * colours must be given pre-inverted to come out right.
 */
export type SheetSurface = "light" | "dark-inverted";

/** The colour to give alphaTab for a note, so it shows as the right colour */
export function sheetNoteColor(midi: number, surface: SheetSurface): string {
  return surface === "light" ? pitchColor(midi, false) : invertHex(pitchColor(midi, true));
}
