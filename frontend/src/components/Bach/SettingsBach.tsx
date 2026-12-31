import { useEffect, useRef, useState, type RefObject } from "react";
import { useAppStore } from "../../store/useAppStore";
import { LittleBach } from "./LittleBach";
import { tempoAt, type Pose } from "./poses";

const WIDTH = 96;
/** At least this far under the button above him */
const ROOM_ABOVE = 50;
/** The panel takes this long to slide away (ms) */
const CLOSING = 250;
/** The music stops for the player's note: only after this long does he wait too (ms) */
const PATIENCE = 500;

/** `value`, but it turns `to` only after it has been so for `ms`. Starts out false */
function useLate(value: boolean, to: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), value === to ? ms : 0);
    return () => clearTimeout(timer);
  }, [value, to, ms]);
  return late;
}

/**
 * Bach at the foot of Settings: a surprise while it's quiet, and conducting while
 * music plays. He stands on the panel's bottom edge; in a low window the panel
 * scrolls to him.
 */
export function SettingsBach({ open, surprise }: { open: boolean; surprise: Pose }) {
  const area = useRef<HTMLDivElement>(null);
  // He leaves with the panel, not before it
  const here = useLate(open, false, CLOSING);
  return (
    <div ref={area} style={{ position: "relative", marginTop: "auto", paddingTop: ROOM_ABOVE }}>
      <div style={{ display: "flex", justifyContent: "center", height: WIDTH * 1.42 }}>
        {here && <Busy area={area} surprise={surprise} />}
      </div>
    </div>
  );
}

function Busy({ area, surprise }: { area: RefObject<HTMLDivElement | null>; surprise: Pose }) {
  const music = useAppStore((s) => s.status === "playing" || s.status === "waiting");
  const waiting = useLate(
    useAppStore((s) => s.status === "waiting"),
    true,
    PATIENCE
  );
  const tempo = useAppStore((s) =>
    s.document
      ? tempoAt(s.currentSeconds, s.document.tempoMap, s.document.ppq) * s.tempoMultiplier
      : 120
  );
  if (music)
    return <LittleBach pose={waiting ? "ready" : "conduct"} width={WIDTH} beat={60 / tempo} />;
  if (surprise === "walk") return <Stroller area={area} />;
  return <LittleBach pose={surprise} width={WIDTH} />;
}

const STROLLS = 6;
/** Pixels a second */
const PACE = 48;

/** He walks up and down `area`, stops and waves, and after a while stays put. A press sends him off again */
function Stroller({ area }: { area: RefObject<HTMLDivElement | null> }) {
  const [pose, setPose] = useState<Pose>("stand");
  // Where he is or is walking to, from 0 (left) to 1, and how long that takes
  const [to, setTo] = useState({ x: 0.5, seconds: 0 });
  const [round, setRound] = useState(0);
  const x = useRef(0.5);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    let gone = false;
    const wait = (ms: number) => new Promise((done) => (timer = window.setTimeout(done, ms)));
    void (async () => {
      await wait(600);
      for (let i = 0; i < STROLLS && !gone; i++) {
        const next = x.current < 0.5 ? 0.65 + Math.random() * 0.35 : Math.random() * 0.35;
        const far = Math.abs(next - x.current) * ((area.current?.clientWidth ?? 320) - WIDTH);
        x.current = next;
        setPose("walk");
        setTo({ x: next, seconds: far / PACE });
        await wait((far / PACE) * 1000);
        setPose("stand");
        await wait(1200);
        setPose("wave");
        await wait(1900);
        setPose("stand");
        await wait(2500);
      }
    })();
    // The wait never ends then, and with it the stroll
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [area, round]);

  return (
    <div
      onClick={() => pose === "stand" && setRound((r) => r + 1)}
      style={{
        position: "absolute",
        bottom: 0,
        left: `calc((100% - ${WIDTH}px) * ${to.x})`,
        transition: `left ${to.seconds}s linear`,
      }}
    >
      <LittleBach pose={pose} width={WIDTH} />
    </div>
  );
}
