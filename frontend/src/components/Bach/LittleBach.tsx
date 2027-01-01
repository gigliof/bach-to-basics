import { memo, useState, type ReactNode } from "react";
import { Pen } from "./Pen";
import { stray } from "./penLine";
import type { Pose } from "./poses";
import { circle, COAT, CURLS, INK, MOUTH, SKIN, spiral, star, WIG } from "./shapes";

type Face = "awake" | "happy" | "asleep" | "up" | "down";

const BREECHES = "#8f80cc";
const SHOE = "#4a4560";
const GOLD = "#f3d98f";
const PAPER = "#fffdf6";
const WOOD = "#a97b52";
const CUP = "#9fd0dc";
const BLUSH = "#f0a79c";
/** The pen's width, in the drawing's units */
const W = 2.4;
/** His head is the one of the large drawing, made smaller */
const HEAD = 0.6;
const ON_HIS_SHOULDERS = `translate(20 0) scale(${HEAD})`;

const Head = memo(function Head({ face }: { face: Face }) {
  const happy = face === "happy";
  const [dx, dy] = face === "up" ? [2.6, -3] : face === "down" ? [0, 3.4] : [0, 0];
  const w = W / HEAD;
  return (
    <g transform={ON_HIS_SHOULDERS}>
      {CURLS.map(([x, y, r]) => (
        <g key={`${x}-${y}`}>
          <Pen d={circle(x, y, r)} width={w} fill={WIG} />
          <Pen d={spiral(x, y, r)} width={w * 0.62} />
        </g>
      ))}
      <Pen d="M27 30V48c0 28 7 40 23 40s23-12 23-40V30z" width={w} fill={SKIN} />
      {happy && (
        <g fill={BLUSH} opacity=".7">
          <circle cx="33" cy="67" r="4" />
          <circle cx="67" cy="67" r="4" />
        </g>
      )}
      <Pen
        d="M19 40C18 16 33 8 50 8s32 8 31 32c-7 4-11 0-14-6-9 6-25 6-34 0-3 6-7 10-14 6z"
        width={w}
        fill={WIG}
      />
      <Pen d="M50 10v18M37 13c-4 5-6 10-6 16M63 13c4 5 6 10 6 16" width={w * 0.8} />
      <Pen
        d={
          happy || face === "asleep"
            ? "M33 47q5-4 11-1M67 47q-5-4-11-1"
            : face === "up"
              ? "M33 48q5-3 11 0M67 44q-5-4-11-1"
              : "M33 47l11 2M67 47l-11 2"
        }
        width={w * 1.1}
      />
      {happy ? (
        <Pen d="M35 58q5-7 10 0M55 58q5-7 10 0" width={w} />
      ) : face === "asleep" || face === "down" ? (
        <Pen d="M35 57q5 5 10 0M55 57q5 5 10 0" width={w} />
      ) : (
        <g fill={INK}>
          {[40, 60].map((x) => {
            const [cx, cy] = stray([x + dx, 57 + dy]);
            return <circle key={x} cx={cx} cy={cy} r="3.4" />;
          })}
        </g>
      )}
      <Pen d="M50 57c-1 5-5 8-3 10 2 1 4 1 5 0" width={w * 0.8} />
      {happy ? (
        <Pen d="M40 71q10 3 20 0q-2 11-10 11t-10-11z" width={w * 0.8} fill={MOUTH} />
      ) : (
        <Pen
          d={
            face === "asleep"
              ? "M46 75q4 3 8 0"
              : face === "up"
                ? "M45 75q5 1 9-1"
                : "M42 75c5 4 12 3 17-2"
          }
          width={w}
        />
      )}
    </g>
  );
});

const Leg = () => (
  <>
    <Pen width={W} d="M40.5 100v13h8.5v-13z" fill={BREECHES} />
    <Pen width={W} d="M41.5 113c-.6 7 .4 12 .8 19h5.4c.4-7 .9-12 .6-19z" fill="#fff" />
    <Pen
      width={W}
      d="M48.2 131c1 3 1 6 .6 8.4H34.5c-3.2-.4-2.2-4.6 1-5.4 2.6-.6 4.7-1.6 6.3-3z"
      fill={SHOE}
    />
    <rect x="41.3" y="132.6" width="5" height="3.6" rx=".8" fill={GOLD} />
  </>
);

const ArmDown = () => (
  <>
    <Pen width={W} d="M34 55c-8 3-12 14-13.5 27l8.5 1.2c1-8 3.5-14 7.5-18z" fill={COAT} />
    <Pen width={W} d={circle(24, 89.5, 4.2)} fill={SKIN} />
    <Pen width={W} d="M19 81.5l10.5 1.5-.8 5-10.5-1.5z" fill="#fff" />
  </>
);

const ArmUp = ({ baton = false }) => (
  <>
    {baton && <Pen d="M9 45L3 17" width={W * 1.15} ink={WOOD} />}
    <Pen width={W} d="M35 55c-6 3-11 3-16-5l-7.5 4.5c5 11 13 15 23 13.5z" fill={COAT} />
    <Pen width={W} d={circle(9.5, 44.5, 4.4)} fill={SKIN} />
    <Pen width={W} d="M9.5 54.5l9-5.5-2.7-4.2-9 5.5z" fill="#fff" />
  </>
);

const Body = () => (
  <>
    <Pen
      width={W}
      d="M40 52c-7 1-11 4-11.5 10 0 7 1.5 12 1.5 18-1 9-5 16-7.5 24 9 5 46 5 55 0-2.5-8-6.5-15-7.5-24 0-6 1.5-11 1.5-18-.5-6-4.5-9-11.5-10z"
      fill={COAT}
    />
    <Pen width={W} d="M45 55l-3 51.5h16l-3-51.5z" fill={WIG} />
    <Pen width={W} d="M42.5 53h15l-2.5 7c3 3 2.5 7-5 12-7.5-5-8-9-5-12z" fill="#fff" />
    <Pen d="M50 61v8" width={W * 0.7} />
    <g fill={GOLD} stroke={INK} strokeWidth=".7">
      {[80, 88, 96].map((y) => (
        <circle key={y} cx="50" cy={y} r="1.5" />
      ))}
    </g>
  </>
);

const MIRROR = "translate(100 0) scale(-1 1)";

/** An arm bent at the elbow, its forearm turning around it, with what the hand holds */
const BentArm = ({ children }: { children?: ReactNode }) => (
  <>
    <Pen width={W} d="M35 55.5c-8 3-13 9-15.5 16.5 0 5 6 7.5 10.5 5l7-11z" fill={COAT} />
    <g className="lb-forearm">
      {children}
      <Pen width={W} d="M20.5 69.5L35.5 52.5l7.5 6.5L29.5 76c-5 3-11-1.5-9-6.5z" fill={COAT} />
      <Pen width={W} d={circle(43, 53, 4.4)} fill={SKIN} />
      <Pen width={W} d="M33.5 53.5l3-3.5 8 7-3 3.5z" fill="#fff" />
    </g>
  </>
);

const Score = () => (
  <>
    <Pen width={W} d="M29 63.5l21 3 21-3v23l-21 3-21-3z" fill={PAPER} />
    <Pen d="M50 67v22" width={W * 0.8} />
    <Pen
      d="M34 71l11 1.5M34 77l11 1.5M34 83l11 1.5M66 71l-11 1.5M66 77l-11 1.5M66 83l-11 1.5"
      width={1}
    />
  </>
);

/** An arm to the front: the sleeve stays, the hand can move */
const HoldingHand = () => (
  <>
    <Pen width={W} d="M34 55.5c-8 3-12.5 11-13.5 19 2 4 6 4.5 9 3l2-8.5c0-4 2-6 5-8z" fill={COAT} />
    <g className="lb-hand">
      <Pen width={W} d={circle(27.5, 82, 4.2)} fill={SKIN} />
      <Pen width={W} d="M20.5 74l10.5 1.5-.8 4.5-10.5-1.5z" fill="#fff" />
    </g>
  </>
);

const KEYS = Array.from({ length: 10 }, (_, i) => 19.5 + i * 6.8);
const Harpsichord = () => (
  <>
    <Pen width={W} d="M17 102l2 37h4.5l2-37zM74.5 102l2 37h4.5l2-37z" fill={WOOD} />
    <Pen width={W} d="M10 90h80v13h-80z" fill="#c79a6b" />
    <Pen width={W} d="M14 81h72l4 9.5h-80z" fill={PAPER} />
    <Pen
      d={KEYS.slice(1)
        .map((x) => `M${x} 81.5L${50 + (x - 50) * 1.1} 90`)
        .join("")}
      width={0.9}
    />
    <Pen d="M16 96.5h68" width={1} />
  </>
);

const Coffee = () => (
  <>
    <Pen d="M56 53.5c5-1.5 5 6 0 5" width={W * 0.8} />
    <Pen width={W} d="M42 50.5h14.5c0 7-2 10.5-7.2 10.5s-7.3-3.5-7.3-10.5z" fill={CUP} />
  </>
);

const THOUGHTS = [
  [86, 21, 3],
  [94, 10, 4.6],
  [106, -5, 7],
];
const STARS = [
  [2, 22, 10],
  [98, 14, 12],
  [106, 44, 8],
];

/** What hangs in the air by his head: z's, notes, a thought, stars. In the head's own units */
function Around({ pose }: { pose: Pose }) {
  return (
    <g
      transform={ON_HIS_SHOULDERS}
      fontFamily="var(--font-title)"
      fill="var(--color-text)"
      stroke="var(--color-surface)"
      strokeWidth="4"
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      {pose === "asleep" && (
        <g className="bach-asleep">
          <g transform="translate(66 72)" textAnchor="middle">
            <text className="bach-z" y="4" fontSize="26">
              z
            </text>
            <text className="bach-z" y="3" fontSize="22">
              z
            </text>
            <text className="bach-z" y="3" fontSize="18">
              z
            </text>
          </g>
        </g>
      )}
      {(pose === "listen" || pose === "play") && (
        <g className="bach-listening" textAnchor="middle">
          <g transform="translate(102 14)">
            <text className="bach-note" y="7" fontSize="32">
              ♪
            </text>
          </g>
          <g transform="translate(125 -6)">
            <text className="bach-note" y="6" fontSize="26">
              ♪
            </text>
          </g>
        </g>
      )}
      {pose === "think" && (
        <g className="bach-thinking">
          {THOUGHTS.map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <g className="bach-thought" style={{ animationDelay: `${i * 300}ms` }}>
                <circle
                  r={r}
                  fill="var(--color-surface)"
                  stroke="var(--color-text)"
                  strokeWidth="2.6"
                />
              </g>
            </g>
          ))}
        </g>
      )}
      {pose === "cheer" && (
        <g className="bach-happy">
          {STARS.map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <g className="bach-star" style={{ animationDelay: `${i * 80}ms` }}>
                <path
                  d={star(r!)}
                  fill={GOLD}
                  stroke={INK}
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
              </g>
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

const FACES: Record<Pose, Face> = {
  conduct: "happy",
  cheer: "happy",
  asleep: "asleep",
  think: "up",
  listen: "up",
  read: "down",
  play: "down",
  coffee: "awake",
  ready: "awake",
  walk: "awake",
  stand: "awake",
  wave: "awake",
};

/** Bach from head to toe, `width` pixels wide and 1.42 times as tall */
export function LittleBach({ pose, width, beat }: { pose: Pose; width: number; beat?: number }) {
  /** A press makes him hop, once */
  const [hop, setHop] = useState({ count: 0, pose });
  const hopping = hop.count > 0 && hop.pose === pose;
  const bothUp = pose === "conduct" || pose === "cheer" || pose === "ready";
  const rightUp = bothUp || pose === "wave";
  const bothFree = !bothUp && pose !== "read" && pose !== "play";
  return (
    <svg
      key={`${pose}${hop.count}`}
      className={`lb lb-${pose} ${hopping ? "lb-hop" : ""}`}
      viewBox="0 0 100 142"
      width={width}
      height={width * 1.42}
      aria-hidden="true"
      onClick={() => setHop({ count: hop.count + 1, pose })}
      style={{
        display: "block",
        overflow: "visible",
        cursor: "pointer",
        ["--beat" as string]: beat ? `${beat}s` : undefined,
      }}
    >
      <g className="lb-all">
        <g className="lb-leg-a">
          <Leg />
        </g>
        <g transform={MIRROR}>
          <g className="lb-leg-b">
            <Leg />
          </g>
        </g>
        {bothFree && (
          <g className="lb-arm-down">
            <ArmDown />
          </g>
        )}
        {bothFree && !rightUp && pose !== "think" && pose !== "coffee" && (
          <g transform={MIRROR}>
            <g className="lb-arm-down lb-other">
              <ArmDown />
            </g>
          </g>
        )}
        {bothUp && (
          <g className="lb-arm-left">
            <ArmUp />
          </g>
        )}
        {rightUp && (
          <g transform={MIRROR}>
            <g className="lb-arm-right">
              <ArmUp baton={pose === "conduct" || pose === "ready"} />
            </g>
          </g>
        )}
        <Body />
        <g className="lb-head">
          <Head face={FACES[pose]} />
        </g>
        {pose === "think" && (
          <g transform={MIRROR}>
            <BentArm />
          </g>
        )}
        {pose === "coffee" && (
          <g transform={MIRROR}>
            <BentArm>
              <g className="lb-cup">
                <g transform={MIRROR}>
                  <Coffee />
                </g>
              </g>
            </BentArm>
          </g>
        )}
        {pose === "play" && (
          <>
            <Harpsichord />
            <g className="lb-hand-a">
              <HoldingHand />
            </g>
            <g transform={MIRROR}>
              <g className="lb-hand-b">
                <HoldingHand />
              </g>
            </g>
          </>
        )}
        {pose === "read" && (
          <g>
            <Score />
            <HoldingHand />
            <g transform={MIRROR}>
              <HoldingHand />
            </g>
          </g>
        )}
      </g>
      <Around pose={pose} />
    </svg>
  );
}
