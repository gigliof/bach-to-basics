import { useMicrophone } from "../../store/microphone";
import { LevelBars, MicrophoneItem } from "./MicrophoneItem";
import { DialogButton } from "../Dialog/Dialog";
import { useEffect, useRef, useState } from "react";
import { WebMidi } from "webmidi";
import { channelFor, MidiOut, outputFor } from "../../engine/MidiOut";
import { syncEngine } from "../../engine/SyncEngine";
import { useAppState, useAppStore } from "../../store/useAppStore";
import bus from "../../engine/EventBus";
import { shortDeviceName } from "../../utils/deviceName";
import { noWebMidiHelp } from "../../utils/midiHelp";

/** Remembered so the app reconnects by itself (e.g. after a Bluetooth drop). */
const LAST_DEVICE_KEY = "b2b-midi-device";
const rememberDevice = (name: string | null) => {
  try {
    if (name) window.localStorage.setItem(LAST_DEVICE_KEY, name);
    else window.localStorage.removeItem(LAST_DEVICE_KEY);
  } catch {
    /* storage unavailable */
  }
};
const lastDevice = (): string | null => {
  try {
    return window.localStorage.getItem(LAST_DEVICE_KEY);
  } catch {
    return null;
  }
};

export function DevicePanel() {
  const [inputs, setInputs] = useState<string[]>([]);
  const [midiStatus, setMidiStatus] = useState<"idle" | "enabled" | "error">("idle");
  const [retrying, setRetrying] = useState(false);
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listening = useMicrophone((s) => s.status === "on");
  const { midiDeviceName, setMidiDevice, midiProblem, setMidiProblem } = useAppState(
    "midiDeviceName",
    "setMidiDevice",
    "midiProblem",
    "setMidiProblem"
  );
  // Latest connectDevice, for the WebMidi listeners registered once on mount
  const connectRef = useRef<(name: string) => void>(() => {});

  // Ask the browser for MIDI: on start-up, and again from "Try again"
  const enableMidi = () =>
    WebMidi.enable({ sysex: false })
      .then(() => {
        setMidiProblem(null);
        setMidiStatus("enabled");
        setInputs(WebMidi.inputs.map((i) => i.name));
        tryAutoConnect();
        // Once only, also after a retry
        WebMidi.removeListener("connected");
        WebMidi.removeListener("disconnected");
        WebMidi.addListener("connected", () => {
          setInputs(WebMidi.inputs.map((i) => i.name));
          tryAutoConnect();
        });
        WebMidi.addListener("disconnected", (e) => {
          setInputs(WebMidi.inputs.map((i) => i.name));
          // Read the CURRENT device from the store: this listener lives on,
          // so a `midiDeviceName` captured here would go stale.
          if (e.port.name === useAppStore.getState().midiDeviceName) {
            syncEngine.resetLiveInput();
            syncEngine.audio.setMidiOut(null);
            setMidiDevice(null);
          }
        });
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setMidiProblem(
          !navigator.requestMIDIAccess
            ? { kind: "unsupported", message: noWebMidiHelp() }
            : {
                kind: "blocked",
                message: `The browser blocked MIDI access. Allow MIDI for this site in the browser's site settings, then try again. (${msg})`,
              }
        );
        setMidiStatus("error");
      });

  // Reconnect the last used device when it's available and nothing is connected
  // (on start-up, and when it comes back after a Bluetooth drop or unplug).
  const tryAutoConnect = () => {
    const last = lastDevice();
    if (!last || useAppStore.getState().midiDeviceName) return;
    if (WebMidi.inputs.some((i) => i.name === last)) connectRef.current(last);
  };

  useEffect(() => {
    void enableMidi();
    return () => {
      try {
        WebMidi.removeListener("connected");
      } catch {}
      try {
        WebMidi.removeListener("disconnected");
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retry = () => {
    setRetrying(true);
    void enableMidi().finally(() => setRetrying(false));
  };

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        !chipRef.current?.contains(e.target as Node) &&
        !popoverRef.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    // Escape closes it and puts focus back on the chip
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      chipRef.current?.focus();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const connectDevice = (name: string) => {
    if (midiDeviceName) {
      try {
        WebMidi.getInputByName(midiDeviceName)?.removeListener();
      } catch {}
    }
    syncEngine.resetLiveInput();
    const input = WebMidi.getInputByName(name);
    if (!input) return;
    // A device that comes back is often the same Input object, still holding
    // the listeners from before: clear them, or every note would arrive twice.
    input.removeListener();
    input.addListener("noteon", (e) => syncEngine.onMidiInput(e.note.number, e.rawValue ?? 64));
    input.addListener("noteoff", (e) => syncEngine.onMidiInputOff(e.note.number));
    // Pedals arrive as control changes. Listen to the generic event: WebMidi.js
    // only forwards a fixed list of channel events from an Input, and the
    // per-controller ones (e.g. "controlchange-controller64") aren't on it, so a
    // listener for those is attached to the Input and never fires.
    input.addListener("controlchange", (e) =>
      syncEngine.onControlChange(e.controller.number, e.rawValue ?? 0)
    );
    const output = outputFor(name, WebMidi.outputs);
    syncEngine.audio.setMidiOut(output && new MidiOut(output, channelFor(output)));
    setMidiDevice(name, !!output);
    rememberDevice(name);
    useMicrophone.getState().stop(); // one or the other
    setOpen(false);
  };
  useEffect(() => {
    connectRef.current = connectDevice;
  });

  const disconnect = () => {
    if (midiDeviceName) {
      try {
        WebMidi.getInputByName(midiDeviceName)?.removeListener();
      } catch {}
    }
    syncEngine.resetLiveInput();
    syncEngine.audio.setMidiOut(null);
    setMidiDevice(null);
    rememberDevice(null); // chosen by the user: don't reconnect by itself
  };

  // No MIDI at all: a chip that opens the reason, and "Try again" when the
  // browser blocked it (one without Web MIDI won't change its mind)
  if (midiStatus === "error" && !listening) {
    return (
      <div className="relative shrink-0">
        <MidiChip
          ref={chipRef}
          open={open}
          onClick={() => setOpen((v) => !v)}
          listening={false}
          title="MIDI unavailable: show why"
        />
        {open && (
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="MIDI unavailable"
            style={{ ...popoverStyle, width: 280, overflow: "hidden" }}
          >
            <div style={{ padding: 12 }}>
              <div className="title-hand" style={{ fontSize: 22, marginBottom: 6 }}>
                {midiProblem?.kind === "unsupported"
                  ? "No MIDI in this browser"
                  : "MIDI is blocked"}
              </div>
              <div
                data-testid="midi-problem"
                style={{
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: "var(--color-text-muted)",
                  overflowWrap: "anywhere",
                }}
              >
                {midiProblem?.message ?? "MIDI isn't available."}
              </div>
              <div style={{ fontSize: 12, color: "var(--color-text-muted)", marginTop: 6 }}>
                You can still play along on the on-screen keys.
              </div>
              {midiProblem?.kind === "blocked" && (
                <div style={{ marginTop: 10 }}>
                  <DialogButton onClick={() => void retry()} disabled={retrying}>
                    {retrying ? "Trying" : "Try again"}
                  </DialogButton>
                </div>
              )}
            </div>
            <MicrophoneItem onStart={() => {}} />
          </div>
        )}
      </div>
    );
  }

  // Not yet initialized
  if (midiStatus === "idle") return null;

  const connected = !!midiDeviceName;

  return (
    <div className="relative shrink-0 flex items-center gap-2">
      {connected && <PedalIndicator />}
      <MidiChip
        ref={chipRef}
        open={open}
        onClick={() => setOpen((v) => !v)}
        device={midiDeviceName}
        listening={listening}
        title={
          connected
            ? `Connected: ${midiDeviceName}`
            : listening
              ? LISTENING
              : "Choose how the app hears your piano"
        }
      />

      {/* Popover */}
      {open && (
        <div ref={popoverRef} style={{ ...popoverStyle, minWidth: 200, overflow: "hidden" }}>
          <div
            className="text-xs font-semibold uppercase tracking-wide"
            style={{
              padding: "8px 12px",
              color: "var(--color-text-muted)",
              borderBottom: "1.5px solid var(--color-line)",
            }}
          >
            Input
          </div>

          {inputs.length === 0 ? (
            <div
              className="text-xs"
              style={{ padding: "10px 12px", color: "var(--color-text-muted)" }}
              data-testid="midi-no-device"
            >
              No MIDI devices found.
            </div>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: "4px 0" }}>
              {inputs.map((name) => {
                const isActive = name === midiDeviceName;
                return (
                  <li key={name}>
                    <button
                      onClick={() => connectDevice(name)}
                      className="w-full text-left text-xs transition-colors flex items-center gap-2"
                      style={{
                        padding: "8px 12px",
                        background: isActive ? "var(--color-accent-subtle)" : "transparent",
                        color: isActive ? "var(--color-accent)" : "var(--color-text)",
                        border: "none",
                        cursor: "pointer",
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          background: isActive ? "var(--color-success)" : "var(--color-border)",
                        }}
                      />
                      <span className="truncate">{name}</span>
                      {isActive && (
                        <span
                          className="text-xs"
                          style={{ marginLeft: "auto", color: "var(--color-success-text)" }}
                        >
                          ✓
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <MicrophoneItem onStart={disconnect} />

          {connected && (
            <div style={{ borderTop: "1px solid var(--color-border)", padding: "4px 0" }}>
              <button
                onClick={() => {
                  disconnect();
                  setOpen(false);
                }}
                className="w-full text-left text-xs transition-colors"
                style={{
                  padding: "8px 12px",
                  background: "transparent",
                  color: "var(--color-danger-text)",
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Disconnect
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const LISTENING = "Listening with the microphone";

const popoverStyle: React.CSSProperties = {
  position: "absolute",
  top: "calc(100% + 6px)",
  right: 0,
  background: "var(--color-surface)",
  border: "1.5px solid var(--color-line)",
  borderRadius: 10,
  boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
  zIndex: 100,
};

/** The header's MIDI button: the piano's name, or that there's none, whatever the reason */
function MidiChip({
  ref,
  device,
  listening,
  open,
  title,
  onClick,
}: {
  ref: React.Ref<HTMLButtonElement>;
  device?: string | null;
  /** The microphone stands in for it */
  listening: boolean;
  open: boolean;
  title: string;
  onClick: () => void;
}) {
  const on = !!device || listening;
  return (
    <button
      ref={ref}
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={title}
      aria-label={title}
      className="midi-chip flex items-center gap-2 text-xs font-semibold transition-colors shrink-0"
      style={{
        background: on ? "var(--color-success-subtle)" : "var(--color-warning-subtle)",
        border: "1.5px solid var(--color-line)",
        color: on ? "var(--color-success-text)" : "var(--color-warning-text)",
        cursor: "pointer",
        maxWidth: 200,
        borderRadius: 10,
        fontSize: 12,
        height: 30, // as the buttons beside it
        padding: "0 10px",
      }}
    >
      {device ? (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{
            background: "var(--color-success)",
            boxShadow: "0 0 6px var(--color-success)",
          }}
        />
      ) : listening ? (
        <LevelBars />
      ) : (
        <span aria-hidden="true" style={{ fontSize: 11, lineHeight: 1, flexShrink: 0 }}>
          ⚠
        </span>
      )}
      <span className="midi-chip-name truncate" style={{ maxWidth: 130 }}>
        {device ? shortDeviceName(device) : listening ? "Microphone" : "No MIDI device"}
      </span>
      {/* (No room for the arrow below 1180 px, with everything else on) */}
      <svg
        className="hidden min-[1180px]:block"
        width="8"
        height="8"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        style={{ opacity: 0.5, flexShrink: 0 }}
      >
        <path d="M7 10l5 5 5-5z" />
      </svg>
    </button>
  );
}

/** Lights up while the player's sustain pedal is down. */
function PedalIndicator() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    const onSustain = ({ down }: { down: boolean }) => setDown(down);
    bus.on("input:sustain", onSustain);
    return () => bus.off("input:sustain", onSustain);
  }, []);
  return (
    <span
      role="status"
      aria-label={down ? "Sustain pedal down" : "Sustain pedal up"}
      title="Sustain pedal on your MIDI keyboard"
      className="pedal-light text-xs font-semibold shrink-0 transition-colors"
      style={{
        padding: "4px 9px",
        borderRadius: 10,
        fontSize: 11,
        border: down ? "1.5px solid var(--color-line)" : "1px solid var(--color-border)",
        background: down ? "var(--color-accent-subtle)" : "transparent",
        color: down ? "var(--color-accent-text)" : "var(--color-text-muted)",
        opacity: down ? 1 : 0.6,
      }}
    >
      Pedal
    </span>
  );
}
