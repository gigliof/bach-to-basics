/**
 * One colour per pitch, in the rainbow order many beginner books use: C red,
 * D orange, E yellow, F lime, G teal, A indigo, B pink, with the sharps /
 * flats in between.
 *
 * There are three sets of the same hues, softened like the rest of the app. On
 * light paper they are darker, so thin noteheads stay readable (yellow and lime
 * would vanish); the light theme's bars and keys, which are large and carry
 * their name, are lighter; the dark theme has the brightest. Noteheads keep at
 * least 3:1 contrast with the paper, the WCAG minimum for graphics.
 */

/** Pitch colours for noteheads on light paper, C to B */
export const PITCH_COLORS_LIGHT = [
  "#E55966", // C
  "#DA6541", // C#
  "#C5743A", // D
  "#AE7F3C", // D#
  "#96883C", // E
  "#6D943E", // F
  "#4B9859", // F#
  "#48958C", // G
  "#5086E9", // G#
  "#777CF2", // A
  "#AA6AE8", // A#
  "#D95D91", // B
] as const;

/** Pitch colours for the light theme's bars and keys, C to B */
export const PITCH_COLORS_LIGHT_FILL = [
  "#E97D84", // C
  "#E5936E", // C#
  "#E1A569", // D
  "#D6B063", // D#
  "#D8C766", // E
  "#A2C46D", // F
  "#80CA8C", // F#
  "#6BC5B6", // G
  "#7BA9E1", // G#
  "#A1A8E2", // A
  "#BE96E3", // A#
  "#E686B1", // B
] as const;

/** Pitch colours for dark backgrounds, C to B */
export const PITCH_COLORS_DARK = [
  "#F2878E", // C
  "#EE9D78", // C#
  "#EAAF74", // D
  "#E7C276", // D#
  "#E3D17B", // E
  "#BBDD87", // F
  "#8FD89A", // F#
  "#77CEBF", // G
  "#85B2EA", // G#
  "#AAB2EB", // A
  "#C7A0EC", // A#
  "#EF90BA", // B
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

const pitchClass = (midi: number) => ((Math.round(midi) % 12) + 12) % 12;

/** The colour of a bar or a key, by the app theme */
export function pitchColor(midi: number, dark: boolean): string {
  return (dark ? PITCH_COLORS_DARK : PITCH_COLORS_LIGHT_FILL)[pitchClass(midi)]!;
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
  return surface === "light"
    ? PITCH_COLORS_LIGHT[pitchClass(midi)]!
    : invertHex(pitchColor(midi, true));
}
