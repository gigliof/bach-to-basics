/** The settings themselves. The ones on the first page are in their group too (groupList.ts) */
import type { ReactNode } from "react";
import { useAppStore, type InstrumentId } from "../../store/useAppStore";
import {
  COLOR_PRESET_VALUES,
  type AppSettings,
  type ColorTheme,
  type ImpactStyle,
  type NoteFilter,
  type NoteLabelMode,
  type NoteStyle,
} from "../../store/settings";
import { countFingerEdits } from "../../utils/fingerEdits";
import { pitchColor, type PitchColorMode } from "../../utils/pitchColors";
import type { SheetTurn } from "../../utils/sheetPages";
import { ChoiceMenu } from "../Exercises/ChoiceMenu";
import { KEY_LOOKS, type PianoTheme } from "../PianoKeyboard/keyLooks";
import {
  Choice,
  ConfirmButton,
  Row,
  SliderRow,
  SmallButton,
  SubHead,
  SwitchRow,
  Toggle,
  type Option,
} from "./controls";

const useSetting = <K extends keyof AppSettings>(key: K) => useAppStore((s) => s.settings[key]);
const update = (patch: Partial<AppSettings>) => useAppStore.getState().updateSettings(patch);

const NOTE_NAMES: Option<NoteLabelMode>[] = [
  { value: "none", label: "None", title: "No note names" },
  { value: "c_only", label: "C only", title: "Name the Cs, with their octave (C4, C5)" },
  { value: "white", label: "Natural", title: "Name the natural (white) keys" },
  { value: "black", label: "Sharps", title: "Name the sharp and flat (black) keys" },
  { value: "all", label: "All", title: "Name every key" },
];

const percent = (n: number) => `${n}%`;

// ── On the first page too ─────────────────────────────────────────────────────

const INSTRUMENTS: { value: InstrumentId; label: string }[] = [
  { value: "grand", label: "Grand piano" },
  { value: "bright", label: "Bright piano" },
  { value: "electric", label: "Electric piano" },
  { value: "harpsichord", label: "Harpsichord" },
  { value: "honkytonk", label: "Honky-tonk piano" },
];

export function Instrument() {
  return (
    <Row label="Instrument" title="The sound of the notes the app plays">
      <ChoiceMenu
        label="Instrument"
        align="right"
        options={INSTRUMENTS}
        value={useSetting("instrument")}
        onChange={(instrument) => update({ instrument })}
      />
    </Row>
  );
}

export function Transpose() {
  return (
    <SliderRow
      label="Transpose"
      title="Move every note up or down by semitones, in what you hear and what you see"
      min={-6}
      max={6}
      value={useSetting("transposeSemitones")}
      format={(n) => (n === 0 ? "original" : n > 0 ? `+${n}♯` : `${n}♭`)}
      onChange={(transposeSemitones) => update({ transposeSemitones })}
    />
  );
}

export function CountIn() {
  return (
    <Row
      label="Count-in"
      hint="bars before the music starts"
      title="Bars the metronome counts before the music starts, to get your hands ready"
    >
      <Choice
        label="Count-in"
        options={[
          { value: 0, label: "Off", title: "Start at once" },
          { value: 1, label: "1", title: "One bar" },
          { value: 2, label: "2", title: "Two bars" },
        ]}
        value={useSetting("countInBars")}
        onChange={(n) => update({ countInBars: n })}
      />
    </Row>
  );
}

export function SecondsOnScreen() {
  return (
    <SliderRow
      label="Seconds on screen"
      hint="fewer makes notes bigger"
      title="How many seconds of music the falling notes show at once. Fewer makes them bigger, and they fall faster."
      min={2}
      max={10}
      step={0.5}
      value={useSetting("viewportSeconds")}
      format={(n) => `${n} s`}
      onChange={(viewportSeconds) => update({ viewportSeconds })}
    />
  );
}

export function Hands() {
  return (
    <SwitchRow
      setting="showHands"
      label="Hands on the keyboard"
      title="Two drawn hands on the piano keyboard, in 3D, each finger pressing its key as the music plays"
    />
  );
}

export function FingerNumbers() {
  const doc = useAppStore((s) => s.document);
  const busy = useAppStore((s) => s.isGeneratingFingering);
  const generate = useAppStore((s) => s.generateFingering);
  const show = useSetting("showFingering");
  const again = !!doc && doc.fingeringVersion !== "none";
  return (
    <Row
      label="Finger numbers"
      hint="1 to 5, on the keys"
      title="Which finger plays each key, on the piano keyboard"
    >
      <SmallButton
        busy={busy}
        disabled={!doc?.notes.length}
        onClick={() => void generate()}
        title={
          !doc?.notes.length
            ? "Open a song to have its fingers worked out"
            : countFingerEdits(doc) > 0
              ? "Work out the fingers again. This replaces your own edits."
              : again
                ? "Work out the fingers again. Those printed in the score are kept, and the gaps between them filled in."
                : "Work out a finger for every note"
        }
      >
        {busy ? "Generating" : again ? "Regenerate" : "Generate"}
      </SmallButton>
      <Toggle
        label="Finger numbers"
        active={show}
        onClick={() => update({ showFingering: !show })}
      />
    </Row>
  );
}

export function SheetNoteNames({ label }: { label: string }) {
  return (
    <Row
      wide
      label={label}
      title="Each note's name on its notehead, in Sheet and Both. Half and whole notes keep an open ring, so the rhythm can still be read."
    >
      <Choice
        wide
        label="Note names on the sheet"
        options={NOTE_NAMES}
        value={useSetting("sheetNoteLabelMode")}
        onChange={(sheetNoteLabelMode) => update({ sheetNoteLabelMode })}
      />
    </Row>
  );
}

// ── Colours ───────────────────────────────────────────────────────────────────

const HAND_COLOURS: { value: ColorTheme; label: string }[] = [
  { value: "violet", label: "Violet" },
  { value: "classic", label: "Classic" },
  { value: "ocean", label: "Ocean" },
  { value: "forest", label: "Forest" },
  { value: "cascade", label: "Cascade" },
  { value: "custom", label: "Custom" },
];

const KEY_COLOURS: { value: PianoTheme; label: string; title: string }[] = [
  { value: "white", label: "White", title: "Bright white piano keys" },
  { value: "ivory", label: "Ivory", title: "Warm cream-toned piano keys" },
  { value: "soft", label: "Soft", title: "Dimmer grey keys, easier on the eyes in the dark" },
  {
    value: "harpsichord",
    label: "Harpsichord",
    title: "Dark naturals and light sharps, as on many harpsichords of Bach's time",
  },
];

const PITCH_COLOURS: Option<PitchColorMode>[] = [
  { value: "off", label: "Off", title: "Black notes; falling notes keep the hand colours" },
  { value: "sheet", label: "Sheet", title: "Colour the noteheads on the sheet music" },
  {
    value: "all",
    label: "Everywhere",
    title: "Colour the sheet, the falling notes and the pressed keys by pitch",
  },
];
const PITCHES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Choices with a picture each */
function Cards<T extends string>({
  label,
  options,
  value,
  onChange,
  columns,
  picture,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  columns: number;
  picture: (v: T) => ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 6 }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            title={o.title}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 5,
              minWidth: 0,
              padding: "8px 2px 7px",
              borderRadius: 10,
              border: `2px solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
              background: active ? "var(--color-accent-subtle)" : "var(--color-surface-2)",
              color: active ? "var(--color-accent-text)" : "var(--color-text-muted)",
              fontSize: 11,
              fontWeight: active ? 700 : 400,
              fontFamily: "inherit",
              lineHeight: 1,
              cursor: "pointer",
              transition: "border-color 0.15s, background 0.15s",
            }}
          >
            {picture(o.value)}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const Dots = ({ colours }: { colours: string[] }) => (
  <span style={{ display: "flex", gap: 5 }}>
    {colours.map((c, i) => (
      <span key={i} style={{ width: 12, height: 12, borderRadius: "50%", background: c }} />
    ))}
  </span>
);

/** A corner of the keyboard */
function Keys({ look }: { look: PianoTheme }) {
  const { natural, sharp } = KEY_LOOKS[look];
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      {[0.5, 17].map((x) => (
        <path
          key={x}
          d={`M${x} 0.5h16.5v30q0 3 -3 3h-10.5q-3 0 -3 -3z`}
          fill={natural[1]}
          stroke="rgba(0,0,0,0.35)"
        />
      ))}
      <path d="M12 0.5h10v18q0 2 -2 2h-6q-2 0 -2 -2z" fill={sharp[1]} />
    </svg>
  );
}

export function Colours() {
  const theme = useSetting("colorTheme");
  const custom = useSetting("customColors");
  const dark = useSetting("theme") === "dark";
  const pitch = useSetting("pitchColors");
  const coloursOf = (t: ColorTheme) => (t === "custom" ? custom : COLOR_PRESET_VALUES[t]);
  return (
    <>
      <Row wide label="Hand colours" title="The left hand's colour, then the right hand's">
        <Cards
          label="Hand colours"
          columns={3}
          options={HAND_COLOURS}
          value={theme}
          // Your own colours start from the ones showing
          onChange={(t) =>
            update({
              colorTheme: t,
              ...(t === "custom" && theme !== "custom" && { customColors: coloursOf(theme) }),
            })
          }
          picture={(t) => <Dots colours={[coloursOf(t).leftHand, coloursOf(t).rightHand]} />}
        />
      </Row>
      <Row
        label="Your own colours"
        hint={theme === "custom" ? "left, right, other" : "choose Custom first"}
        title="The colours of Custom: left hand, right hand, and notes whose hand isn't known"
        dim={theme !== "custom"}
      >
        {(
          [
            ["leftHand", "Left hand"],
            ["rightHand", "Right hand"],
            ["unknown", "Other notes"],
          ] as const
        ).map(([key, label]) => (
          <input
            key={key}
            type="color"
            aria-label={label}
            title={label}
            disabled={theme !== "custom"}
            value={custom[key]}
            onChange={(e) => update({ customColors: { ...custom, [key]: e.target.value } })}
            style={{
              width: 34,
              height: 26,
              padding: 2,
              border: "1.5px solid var(--color-line)",
              borderRadius: 6,
              background: "none",
              cursor: theme === "custom" ? "pointer" : "not-allowed",
              opacity: theme === "custom" ? 1 : 0.45,
            }}
          />
        ))}
      </Row>
      <SwitchRow
        setting="showHandColors"
        label="A colour for each hand"
        hint="for songs whose hands are known"
        title="Off, every note has the same colour"
      />
      <Row wide label="Key colour" title="The colours of the piano keyboard">
        <Cards
          label="Key colour"
          columns={4}
          options={KEY_COLOURS}
          value={useSetting("pianoTheme")}
          onChange={(pianoTheme) => update({ pianoTheme })}
          picture={(look) => <Keys look={look} />}
        />
      </Row>
      <Row
        wide
        label="Colour by pitch"
        hint="each note name its own colour"
        title="Sheet colours the noteheads. Everywhere also colours the falling notes and the pressed keys, in place of the hand colours."
      >
        <Choice
          wide
          label="Colour by pitch"
          options={PITCH_COLOURS}
          value={pitch}
          onChange={(pitchColors) => update({ pitchColors })}
        />
        <div aria-hidden style={{ display: "flex", gap: 3, opacity: pitch === "off" ? 0.45 : 1 }}>
          {PITCHES.map((name, pc) => (
            <span
              key={name}
              title={name}
              style={{
                flex: 1,
                height: 14,
                borderRadius: 4,
                background: pitchColor(60 + pc, dark),
                fontSize: 10,
                lineHeight: "14px",
                textAlign: "center",
                color: dark ? "#141428" : "#fff",
              }}
            >
              {name.length === 1 ? name : ""}
            </span>
          ))}
        </div>
      </Row>
    </>
  );
}

// ── Keyboard ──────────────────────────────────────────────────────────────────

export function Keyboard() {
  const hands = useSetting("showHands");
  const style = useSetting("keyboardStyle");
  const threeD = hands || style === "3d";
  return (
    <>
      <Row
        label="Style"
        hint={hands ? "3D while the hands are on" : undefined}
        title="A flat piano keyboard, or one in 3D with keys that go down. The hands need the 3D one."
      >
        <Choice
          label="Keyboard style"
          options={[
            {
              value: "2d",
              label: "2D",
              title: hands ? "Turn off Hands on the keyboard to use the flat one" : "Flat keyboard",
              disabled: hands,
            },
            { value: "3d", label: "3D", title: "Keyboard in 3D" },
          ]}
          value={threeD ? "3d" : "2d"}
          onChange={(v) => {
            if (!hands) update({ keyboardStyle: v });
          }}
        />
      </Row>
      <Row wide label="Key names" title="Which piano keys show their note's name">
        <Choice
          wide
          label="Key names"
          options={NOTE_NAMES}
          value={useSetting("noteLabelMode")}
          onChange={(noteLabelMode) => update({ noteLabelMode })}
        />
      </Row>
      <SwitchRow
        setting="useFlats"
        label="Use flats ♭"
        hint="when the key doesn't decide"
        title="Names follow the piece's key (B♭ in F major). In C major, or without a key, show flats (D♭) instead of sharps (C♯)."
      />
      <SwitchRow
        setting="keySplash"
        label="Splash on the keys"
        hint={threeD ? "a burst of light when a key is struck" : "needs the 3D keyboard"}
        title="A burst of light around each key when it's struck, on the 3D keyboard"
        disabled={!threeD}
      />
    </>
  );
}

// ── Hands and fingers ─────────────────────────────────────────────────────────

export function HandsAndFingers() {
  const doc = useAppStore((s) => s.document);
  const revert = useAppStore((s) => s.revertFingerEdits);
  const edits = countFingerEdits(doc);
  return (
    <>
      <Hands />
      <SwitchRow
        setting="showHandFingerNumbers"
        label="Numbers above the fingertips"
        title="Each finger's number above its tip, on the drawn hands"
        disabled={!useSetting("showHands")}
      />
      <FingerNumbers />
      <SwitchRow
        setting="showFingeringOnNotes"
        label="Finger numbers on falling notes"
        title="The finger beside the name on each falling note"
        disabled={!useSetting("showFingering")}
      />
      <Row
        label="Your finger edits"
        hint={
          edits > 0
            ? `${edits} ${edits === 1 ? "note" : "notes"} changed by hand`
            : doc
              ? "no notes changed by hand"
              : "open a song to edit its fingers"
        }
        title="Finger numbers you set or cleared on the sheet"
      >
        <ConfirmButton
          testId="revert-finger-edits"
          confirm="Confirm revert"
          disabled={edits === 0}
          title={
            edits === 0
              ? "Nothing to revert: no finger has been changed by hand"
              : "Put every finger back as it was before your edits"
          }
          onConfirm={revert}
        >
          Revert all
        </ConfirmButton>
      </Row>
    </>
  );
}

// ── Falling notes ─────────────────────────────────────────────────────────────

const NOTES_SHOWN: Option<NoteFilter>[] = [
  { value: "all", label: "All", title: "Show every note" },
  { value: "white", label: "Natural", title: "Show only the notes on natural (white) keys" },
  { value: "black", label: "Sharps", title: "Show only the notes on sharp and flat (black) keys" },
  { value: "c_only", label: "C only", title: "Show only the Cs" },
];

const EFFECTS: Option<ImpactStyle>[] = [
  { value: "off", label: "Off", title: "No effect" },
  { value: "trail", label: "Puff", title: "A small puff of smoke when a note lands" },
  {
    value: "glow",
    label: "Glow",
    title: "A soft, low light on the key while the note sounds",
  },
  {
    value: "ripple",
    label: "Ripple",
    title: "One thin line that opens around the key when a note lands",
  },
  { value: "side", label: "Splash", title: "Drops thrown left and right when a note lands" },
  {
    value: "bloom",
    label: "Bloom",
    title: "A soft light and short strokes around the key while the note sounds",
  },
];

export function FallingNotes() {
  const style = useSetting("noteStyle");
  return (
    <>
      <SecondsOnScreen />
      <Row wide label="Note names" title="Which falling notes show their name">
        <Choice
          wide
          label="Note names on the falling notes"
          options={NOTE_NAMES}
          value={useSetting("fallingNotesLabelMode")}
          onChange={(fallingNotesLabelMode) => update({ fallingNotesLabelMode })}
        />
      </Row>
      <Row wide label="Notes shown" title="Show only some of the notes">
        <Choice
          wide
          label="Notes shown"
          options={NOTES_SHOWN}
          value={useSetting("noteFilter")}
          onChange={(noteFilter) => update({ noteFilter })}
        />
      </Row>
      <Row wide label="Impact effect" hint="when a note reaches the keys">
        <Choice
          wide
          label="Impact effect"
          options={EFFECTS}
          value={useSetting("impactStyle")}
          onChange={(impactStyle) => update({ impactStyle })}
        />
      </Row>
      <SwitchRow
        setting="scrollToSeek"
        label="Mouse wheel moves the song"
        title="Turning the mouse wheel over the falling notes goes back or forward in the song"
      />

      <SubHead>Lines and pedal</SubHead>
      <SwitchRow
        setting="showMeasureNums"
        label="Bar numbers"
        title="The number of each bar, along the left edge"
      />
      <SwitchRow
        setting="showBeatLines"
        label="Beat lines"
        title="Faint lines across at each beat and bar"
      />
      <SwitchRow
        setting="showGrid"
        label="Octave lines"
        title="Faint lines down between the octaves"
      />
      <SwitchRow
        setting="showSustainPedal"
        label="Pedal bands"
        hint="shaded while the pedal is down"
        title="Shade the music where the file has the sustain pedal down"
      />
      <SwitchRow
        setting="showSustainedNotes"
        label="Notes held by the pedal"
        hint="stay faintly on the keys"
        title="Keep a faint mark for notes that have ended while the sustain pedal still holds them"
      />

      <SubHead>Shape of the notes</SubHead>
      <Row label="Drawn as">
        <Choice<NoteStyle>
          label="Falling notes drawn as"
          options={[
            { value: "pen", label: "Pen", title: "A hand-drawn line around each note" },
            { value: "clean", label: "Clean", title: "Plain bars" },
          ]}
          value={style}
          onChange={(noteStyle) => update({ noteStyle })}
        />
      </Row>
      <SwitchRow
        setting="showNoteOutline"
        label="Coloured outline"
        hint="for Clean notes"
        title="A border around each note, in its hand's colour"
        disabled={style !== "clean"}
      />
      <SliderRow
        label="Shortest note"
        hint="so staccato stays visible"
        title="No note is drawn shorter than this, whatever its length"
        min={4}
        max={24}
        value={useSetting("minNoteHeight")}
        format={(n) => `${n} px`}
        onChange={(minNoteHeight) => update({ minNoteHeight })}
      />
      <SliderRow
        label="Round corners"
        title="From sharp corners (0) to fully round ones (12)"
        min={0}
        max={12}
        value={useSetting("noteCornerRadius")}
        format={(n) => `${n} px`}
        onChange={(noteCornerRadius) => update({ noteCornerRadius })}
      />
    </>
  );
}

// ── Sheet music ───────────────────────────────────────────────────────────────

const SHEET_TURNS: Option<SheetTurn>[] = [
  { value: "scroll", label: "Scroll", title: "The sheet moves up at every line" },
  { value: "page", label: "Turn page", title: "The whole page turns at the end of its last bar" },
  {
    value: "next",
    label: "Next line on top",
    title: "The next page's first line waits above the last one, then the page turns",
  },
];

function SheetTurning() {
  const turn = useSetting("sheetTurn");
  return (
    <>
      <Row wide label="While the music plays" title="How the Sheet view follows the music">
        <Choice
          wide
          label="While the music plays"
          options={SHEET_TURNS}
          value={turn}
          onChange={(sheetTurn) => update({ sheetTurn })}
        />
      </Row>
      <SwitchRow
        setting="pedalTurnsPage"
        label="Left pedal turns the page"
        hint="with a MIDI piano, while the app isn't playing"
        title="Press the piano's left pedal for the next page"
        disabled={turn === "scroll"}
      />
    </>
  );
}

export const SheetMusic = () => (
  <>
    <SheetNoteNames label="Note names" />
    <SheetTurning />
    <SwitchRow
      setting="sheetChordNames"
      label="Chord names"
      hint="above the staff, for 3 notes or more"
      title="Name the chord where three or more notes are struck together, if they make a known one and it changes. Files with their own chord names show those instead."
    />
    <SwitchRow
      setting="showAnnotations"
      label="Your drawings"
      hint="hidden, they stay saved"
      title="What you drew on the score with the Pencil or the mouse"
    />
    <SwitchRow
      setting="sheetMusicWhiteBackground"
      label="White page in dark mode"
      title="Keep the sheet music on white when the app is dark"
    />
  </>
);

// ── Sound ─────────────────────────────────────────────────────────────────────

function SoundOnPiano() {
  const canPlay = useAppStore((s) => s.midiCanPlay);
  return (
    <SwitchRow
      setting="soundOnPiano"
      label="Play on your piano"
      hint={canPlay ? "with its sound, over MIDI" : "needs a MIDI piano connected"}
      title="Your MIDI piano plays the app's notes with its own sound, in place of the instrument above. The metronome still comes from this device."
      disabled={!canPlay}
    />
  );
}

export function Sound() {
  const volume = useSetting("handVolume");
  return (
    <>
      <Instrument />
      <SoundOnPiano />
      <Transpose />
      {(["left", "right"] as const).map((hand) => (
        <SliderRow
          key={hand}
          label={hand === "left" ? "Left hand volume" : "Right hand volume"}
          title="Turn one hand down without muting it, to practise the other"
          min={0}
          max={100}
          step={5}
          value={Math.round(volume[hand] * 100)}
          format={percent}
          onChange={(n) => update({ handVolume: { ...volume, [hand]: n / 100 } })}
        />
      ))}
      <SwitchRow
        setting="playFilePedal"
        label="Pedal from the file"
        hint="notes ring on while it's down"
        title="When the file has the sustain pedal, notes let go while it's down ring until it comes up. The keys and falling notes still show when each note ends."
      />
      <SwitchRow
        setting="trillFromAbove"
        label="Trills from above"
        hint="start on the upper note, as in Bach"
        title="Trills in the score start on the note above and end on the written one, the usual way in Baroque music. Off, they start on the written note."
      />
      <SliderRow
        wide
        label="Sound delay"
        hint="raise it if the sound comes late, as with Bluetooth"
        title="Plays the sound earlier (or later, below zero) than what you see, to make up for a slow audio device"
        min={-200}
        max={200}
        step={5}
        value={useSetting("renderOffset")}
        format={(n) => `${n > 0 ? "+" : ""}${n} ms`}
        onChange={(renderOffset) => update({ renderOffset })}
      />
    </>
  );
}

// ── Practice ──────────────────────────────────────────────────────────────────

export function Practice() {
  const trainer = useSetting("speedTrainer");
  const train = (patch: Partial<typeof trainer>) =>
    update({ speedTrainer: { ...trainer, ...patch } });
  return (
    <>
      <CountIn />
      <SwitchRow
        setting="showLiveAccuracy"
        label="Live accuracy"
        hint="your score while you play along"
        title="A score in the header while you play along on a MIDI keyboard. A test always shows its score."
      />

      <SubHead>Wait mode</SubHead>
      <Row label="Wait for" title="Whose notes the music waits for">
        <Choice
          label="Wait for"
          options={[
            { value: "left", label: "Left", title: "The left hand; the right plays by itself" },
            { value: "both", label: "Both", title: "Both hands" },
            { value: "right", label: "Right", title: "The right hand; the left plays by itself" },
          ]}
          value={useSetting("waitForHand")}
          onChange={(v) => update({ waitForHand: v })}
        />
      </Row>
      <SwitchRow
        setting="waitRequireHeld"
        label="Hold the notes too"
        hint="waits if you let go early"
        title="Notes that should still sound must stay held, or kept by the pedal. Let one go early and the music waits at the next note until you press it again."
      />

      <SubHead>Speed trainer</SubHead>
      <Row
        label="Faster on each loop"
        title="Goes up a step in speed each time round the loop, until the last speed"
      >
        <Toggle
          label="Faster on each loop"
          active={trainer.enabled}
          onClick={() => train({ enabled: !trainer.enabled })}
        />
      </Row>
      <SliderRow
        label="From"
        title="The speed of the first time round"
        min={25}
        max={100}
        step={5}
        value={trainer.startPct}
        format={percent}
        onChange={(startPct) => train({ startPct })}
        disabled={!trainer.enabled}
      />
      <SliderRow
        label="Up to"
        title="The last speed: 100% is the music's own"
        min={50}
        max={200}
        step={5}
        value={trainer.endPct}
        format={percent}
        onChange={(endPct) => train({ endPct })}
        disabled={!trainer.enabled}
      />
      <SliderRow
        label="Step"
        title="How much faster each time round"
        min={1}
        max={20}
        value={trainer.stepPct}
        format={(n) => `+${n}%`}
        onChange={(stepPct) => train({ stepPct })}
        disabled={!trainer.enabled}
      />
    </>
  );
}
