/** The colours of the keys at rest, by look (Settings: Key colour) */
export type PianoTheme = "white" | "ivory" | "soft" | "harpsichord";

interface KeyLook {
  /** Naturals, from the back edge to the front */
  natural: [string, string, string];
  /** Sharps, from the back edge to the front */
  sharp: [string, string, string, string];
  sharpSide: string;
  border: string;
  label: string;
  sharpLabel: string;
}

const EBONY: Pick<KeyLook, "sharp" | "sharpSide" | "sharpLabel"> = {
  sharp: ["#34343f", "#1c1c24", "#141419", "#3a3a46"],
  sharpSide: "#26262f",
  sharpLabel: "#aaaaaa",
};

export const KEY_LOOKS: Record<PianoTheme, KeyLook> = {
  white: {
    ...EBONY,
    natural: ["#c4c4bc", "#f5f5f0", "#e4e4dc"],
    border: "#9a9a90",
    label: "#6b7280",
  },
  ivory: {
    ...EBONY,
    natural: ["#cdc8a8", "#fff8e7", "#e8e0c8"],
    border: "#9a9a90",
    label: "#6b7280",
  },
  // Dimmer, for a dark room
  soft: {
    natural: ["#a3a3ae", "#cfcfd8", "#babac5"],
    sharp: ["#55555f", "#3c3c45", "#33333b", "#5f5f6a"],
    sharpSide: "#46464f",
    border: "#84848f",
    label: "#4d4d59",
    sharpLabel: "#c4c4cd",
  },
  // As on many harpsichords of Bach's time: dark naturals, light sharps
  harpsichord: {
    natural: ["#1a1512", "#3b322c", "#2c2520"],
    sharp: ["#d8cfb6", "#f3ead2", "#ece2c8", "#fff8e7"],
    sharpSide: "#c6b993",
    border: "#75675b",
    label: "#d9cdbb",
    sharpLabel: "#6b5f4a",
  },
};
