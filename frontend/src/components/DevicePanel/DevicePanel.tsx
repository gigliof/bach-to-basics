import { useEffect, useRef, useState } from "react";
import { WebMidi } from "webmidi";
import { syncEngine } from "../../engine/SyncEngine";
import { useAppStore } from "../../store/useAppStore";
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const { midiDeviceName, setMidiDevice } = useAppStore();
  // Latest connectDevice, for the WebMidi listeners registered once on mount
  const connectRef = useRef<(name: string) => void>(() => {});

  useEffect(() => {
    // Reconnect the last used device when it's available and nothing is connected
    // (on start-up, and when it comes back after a Bluetooth drop or unplug).
    const tryAutoConnect = () => {
      const last = lastDevice();
      if (!last || useAppStore.getState().midiDeviceName) return;
      if (WebMidi.inputs.some((i) => i.name === last)) connectRef.current(last);
    };
    WebMidi.enable({ sysex: false })
      .then(() => {
        setMidiStatus("enabled");
        setInputs(WebMidi.inputs.map((i) => i.name));
        tryAutoConnect();
        WebMidi.addListener("connected", () => {
          setInputs(WebMidi.inputs.map((i) => i.name));
          tryAutoConnect();
        });
        WebMidi.addListener("disconnected", (e) => {
          setInputs(WebMidi.inputs.map((i) => i.name));
          // Read the CURRENT device from the store: this effect runs once on mount,
          // so the `midiDeviceName` captured here would always be the initial null.
          if (e.port.name === useAppStore.getState().midiDeviceName) {
            syncEngine.resetLiveInput();
            setMidiDevice(null);
          }
        });
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(
          !navigator.requestMIDIAccess
            ? noWebMidiHelp()
            : `MIDI access denied. Check browser permissions. (${msg})`
        );
        setMidiStatus("error");
      });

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
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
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
    setMidiDevice(name);
    rememberDevice(name);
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
    setMidiDevice(null);
    rememberDevice(null); // chosen by the user: don't reconnect by itself
    setOpen(false);
  };

  // Error state
  if (midiStatus === "error") {
    return (
      <div
        className="flex items-center gap-1.5 text-xs font-semibold cursor-help shrink-0"
        title={errorMsg ?? "MIDI error"}
        style={{
          padding: "4px 10px",
          borderRadius: 999,
          fontSize: 12,
          color: "var(--color-warning)",
          background: "var(--color-warning-subtle)",
          border: "1px solid var(--color-warning-border)",
        }}
      >
        ⚠ MIDI
      </div>
    );
  }

  // Not yet initialized
  if (midiStatus === "idle") return null;

  const connected = !!midiDeviceName;

  return (
    <div className="relative shrink-0 flex items-center gap-2">
      {connected && <PedalIndicator />}
      {/* Chip button */}
      <button
        ref={chipRef}
        onClick={() => setOpen((v) => !v)}
        title={connected ? `Connected: ${midiDeviceName}` : "Select MIDI input device"}
        className="flex items-center gap-2 text-xs font-semibold transition-colors shrink-0"
        style={{
          background: connected ? "rgba(34,197,94,0.08)" : "var(--color-warning-subtle)",
          border: connected
            ? "1px solid rgba(34,197,94,0.5)"
            : "1px solid var(--color-warning-border)",
          color: connected ? "#4ade80" : "var(--color-warning)",
          cursor: "pointer",
          maxWidth: 200,
          borderRadius: 999,
          fontSize: 12,
          padding: connected ? "4px 10px" : "5px 12px",
        }}
      >
        {connected ? (
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: "#4ade80", boxShadow: "0 0 6px #4ade80" }}
          />
        ) : (
          <span style={{ fontSize: 11, lineHeight: 1, flexShrink: 0 }}>⚠</span>
        )}
        <span className="truncate" style={{ maxWidth: 130 }}>
          {connected ? shortDeviceName(midiDeviceName) : "No MIDI device"}
        </span>
        <svg
          width="8"
          height="8"
          viewBox="0 0 24 24"
          fill="currentColor"
          style={{ opacity: 0.5, flexShrink: 0 }}
        >
          <path d="M7 10l5 5 5-5z" />
        </svg>
      </button>

      {/* Popover */}
      {open && (
        <div
          ref={popoverRef}
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            minWidth: 200,
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
            zIndex: 100,
            overflow: "hidden",
          }}
        >
          <div
            className="text-xs font-semibold uppercase tracking-wide"
            style={{
              padding: "8px 12px",
              color: "var(--color-text-muted)",
              borderBottom: "1px solid var(--color-border)",
            }}
          >
            MIDI Input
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
                        background: isActive ? "rgba(99,102,241,0.12)" : "transparent",
                        color: isActive ? "var(--color-accent)" : "var(--color-text)",
                        border: "none",
                        cursor: "pointer",
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ background: isActive ? "#4ade80" : "var(--color-border)" }}
                      />
                      <span className="truncate">{name}</span>
                      {isActive && (
                        <span className="ml-auto text-xs" style={{ color: "#4ade80" }}>
                          ✓
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {connected && (
            <div style={{ borderTop: "1px solid var(--color-border)", padding: "4px 0" }}>
              <button
                onClick={disconnect}
                className="w-full text-left text-xs transition-colors"
                style={{
                  padding: "8px 12px",
                  background: "transparent",
                  color: "#f87171",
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
      className="text-xs font-semibold shrink-0 transition-colors"
      style={{
        padding: "4px 9px",
        borderRadius: 999,
        fontSize: 11,
        border: down
          ? "1px solid var(--color-accent-subtle-border)"
          : "1px solid var(--color-border)",
        background: down ? "var(--color-accent-subtle)" : "transparent",
        color: down ? "var(--color-accent-text)" : "var(--color-text-muted)",
        opacity: down ? 1 : 0.6,
      }}
    >
      Pedal
    </span>
  );
}
