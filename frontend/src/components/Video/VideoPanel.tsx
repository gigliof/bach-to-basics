/**
 * A YouTube video of the piece next to the sheet music, which follows it
 * (engine/SyncEngine.ts). First a link, then its bars are matched to the sheet
 * by listening to it (AutoMatch.tsx) or by tapping along; the song remembers
 * both (utils/videoSync.ts).
 *
 * YouTube asks for its player to be in view, so playback follows the video only
 * while this panel is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { syncEngine } from "../../engine/SyncEngine";
import { canListen, type Listening } from "../../engine/VideoSound";
import { embedUrl, YouTubePlayer } from "../../engine/YouTubePlayer";
import { useAppStore } from "../../store/useAppStore";
import {
  addTap,
  newVideo,
  playedBars,
  videoIdFrom,
  videoMap,
  type PlayedBar,
  type SongVideo,
} from "../../utils/videoSync";
import { DialogButton, Switch } from "../Dialog/Dialog";
import { BarButton } from "../Original/BarButton";
import { AutoMatch } from "./AutoMatch";
import { Heading, Problem, QuietLink, Row, TapButton } from "./parts";
import { actions, column, corner, useSpaceToTap } from "./shared";

/** How else its bars could be found, on this device */
const HINTS: Record<Listening, string | undefined> = {
  tab: undefined,
  microphone: undefined,
  device: "On a computer, the app can do it for you.",
  address: "At an https:// address, this browser can do it for you.",
};
const OFFSET_STEP = 0.1;
const OFFSET_MAX = 5;
/** Without a word from the player for this long, YouTube is out of reach */
const REACH_MS = 10_000;
/** iPads start a video only from a tap on it */
const START_MS = 2_500;

function problemWith(code: number): string {
  if (code === 101 || code === 150)
    return "Its owner doesn't let this video play outside YouTube. Try another one.";
  if (code === 2 || code === 100) return "This video isn't on YouTube any more. Try another one.";
  return "YouTube couldn't play this video here. Try another one.";
}

/** Opened from Tools; closed there, by its own button, or by going to another view */
export function VideoPanel({ onClose }: { onClose: () => void }) {
  const video = useAppStore((s) => s.video);
  const setVideo = useAppStore((s) => s.setVideo);
  const [changing, setChanging] = useState(false);

  if (video && !changing)
    return (
      <FollowedVideo
        key={video.id}
        video={video}
        onChange={() => setChanging(true)}
        onClose={onClose}
      />
    );
  return (
    <Panel>
      <VideoLink
        onAdd={(id) => {
          // The same video again keeps its bars
          if (id !== video?.id) setVideo(newVideo(id));
          setChanging(false);
        }}
        onClose={onClose}
        onCancel={video ? () => setChanging(false) : undefined}
        onRemove={
          video
            ? () => {
                setVideo(null);
                setChanging(false);
              }
            : undefined
        }
      />
    </Panel>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-label="Video"
      data-testid="video-panel"
      className="original-panel"
      style={{
        minWidth: 0,
        minHeight: 0,
        overflow: "auto",
        padding: 12,
        display: "flex",
        flexWrap: "wrap",
        alignContent: "flex-start",
        gap: 12,
        background: "var(--color-surface)",
      }}
    >
      {children}
    </section>
  );
}

function VideoLink({
  onAdd,
  onClose,
  onCancel,
  onRemove,
}: {
  onAdd: (id: string) => void;
  onClose: () => void;
  onCancel?: () => void;
  onRemove?: () => void;
}) {
  const [link, setLink] = useState("");
  const [wrong, setWrong] = useState(false);
  const add = () => {
    const id = videoIdFrom(link);
    if (id) onAdd(id);
    else setWrong(true);
  };
  return (
    <div className="video-steps" style={column}>
      <Heading title="Play along with a video">
        Paste the YouTube link of someone playing this piece.
      </Heading>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        style={{ display: "flex", gap: 8 }}
      >
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setWrong(false);
          }}
          placeholder="YouTube link"
          aria-label="YouTube link"
          aria-invalid={wrong}
          aria-describedby="video-link-problem"
          style={{
            flex: 1,
            minWidth: 0,
            height: 32,
            padding: "0 12px",
            fontSize: 13,
            fontFamily: "inherit",
            color: "var(--color-text)",
            background: "var(--color-surface)",
            border: "1.5px solid var(--color-line)",
            borderRadius: 10,
          }}
        />
        <DialogButton primary onClick={add}>
          Add
        </DialogButton>
      </form>
      <Problem id="video-link-problem">
        {wrong && "That isn't a link to a YouTube video. Copy it from the video's Share button."}
      </Problem>
      <div style={corner}>
        {onRemove && <QuietLink onClick={onRemove}>Remove video</QuietLink>}
        {onCancel ? (
          <QuietLink onClick={onCancel}>Cancel</QuietLink>
        ) : (
          <QuietLink label="Close video" onClick={onClose}>
            Close
          </QuietLink>
        )}
      </div>
    </div>
  );
}

function FollowedVideo({
  video,
  onChange,
  onClose,
}: {
  video: SongVideo;
  onChange: () => void;
  onClose: () => void;
}) {
  const doc = useAppStore((s) => s.document);
  const setVideo = useAppStore((s) => s.setVideo);
  const playing = useAppStore((s) => s.status === "playing");
  const transposed = useAppStore((s) => s.settings.transposeSemitones !== 0);
  const listening = canListen();
  const source = listening === "tab" || listening === "microphone" ? listening : null;
  const first = source ? "auto" : "tap";
  // Matching its bars, by listening or by tapping, or following it
  const [stage, setStage] = useState<"auto" | "tap" | "follow">(
    video.taps.length ? "follow" : first
  );
  /** Its bars are being found: the sheet doesn't follow it yet */
  const [finding, setFinding] = useState(false);
  /** Once it's followed, its settings are out of the way until asked for */
  const [adjusting, setAdjusting] = useState(false);
  const alone = stage === "tap" || (stage === "auto" && finding);
  const steady = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bars = useMemo(() => (doc ? playedBars(doc) : []), [doc]);
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<YouTubePlayer | null>(null);

  useEffect(() => {
    if (!frame.current) return;
    const lost = setTimeout(
      () => setProblem("Couldn't reach YouTube. Check your connection."),
      REACH_MS
    );
    const p = new YouTubePlayer(frame.current, {
      onReady: () => {
        clearTimeout(lost);
        setProblem(null);
        p.setRate(syncEngine.state.tempoMultiplier);
      },
      onPlaying: () => {
        setProblem(null);
        syncEngine.onVideoPlaying();
      },
      onPaused: () => syncEngine.onVideoPaused(),
      onError: (code) => {
        clearTimeout(lost);
        setProblem(problemWith(code));
      },
    });
    player.current = p;
    let asked: ReturnType<typeof setTimeout> | undefined;
    syncEngine.followVideo({
      get time() {
        return p.time;
      },
      play: () => {
        p.play();
        clearTimeout(asked);
        asked = setTimeout(() => {
          if (syncEngine.state.status !== "playing")
            setProblem((was) => was ?? "Tap the video once to start it.");
        }, START_MS);
      },
      pause: () => {
        clearTimeout(asked);
        p.pause();
      },
      seek: (seconds) => p.seek(seconds),
      // (it's listened to at its own speed)
      setRate: (rate) => p.setRate(steady.current ? 1 : rate),
    });
    useAppStore.setState({ videoOn: true });
    return () => {
      clearTimeout(lost);
      syncEngine.followVideo(null);
      clearTimeout(asked);
      p.destroy();
      player.current = null;
      useAppStore.setState({ videoOn: false });
    };
  }, []);

  useEffect(() => {
    syncEngine.setVideoMap(alone ? null : videoMap(bars, video));
  }, [bars, video, alone]);
  // Behind the Library, Exercises or Stats it's out of sight: it waits there
  const inView = useAppStore((s) => s.appMode === "practice");
  useEffect(() => {
    if (!inView && !finding) syncEngine.pause();
  }, [inView, finding]);
  useEffect(() => {
    steady.current = finding;
    player.current?.setRate(finding ? 1 : syncEngine.state.tempoMultiplier);
  }, [finding]);
  useEffect(() => syncEngine.setVideoPiano(video.piano), [video.piano]);

  const toStart = useCallback(() => {
    syncEngine.pause();
    player.current?.seek(0);
    syncEngine.setVideoMap(null);
    syncEngine.seek(0);
  }, []);
  const tapBars = () => {
    setFinding(false);
    setStage("tap");
    toStart();
  };

  return (
    <Panel>
      <div className="video-frame" style={{ minWidth: 0 }}>
        <iframe
          ref={frame}
          title="YouTube video"
          src={embedUrl(video.id)}
          allow="autoplay; encrypted-media; picture-in-picture"
          // The page sends no referrer, and YouTube refuses to play without one
          referrerPolicy="strict-origin-when-cross-origin"
          style={{
            display: "block",
            width: "100%",
            aspectRatio: "16 / 9",
            minHeight: 200, // YouTube's own minimum
            border: "none",
            borderRadius: 10,
            background: "var(--color-notes-bg)",
          }}
        />
      </div>
      <div className="video-steps" style={column}>
        {/* About the video itself: in the same place at every step */}
        <div style={corner}>
          {stage === "follow" ? (
            <QuietLink on={adjusting} onClick={() => setAdjusting(!adjusting)}>
              Adjust
            </QuietLink>
          ) : (
            !finding && (
              <QuietLink label="Change video" onClick={onChange}>
                Change
              </QuietLink>
            )
          )}
          <QuietLink label="Close video" onClick={onClose}>
            Close
          </QuietLink>
        </div>
        <Problem>{problem}</Problem>
        {stage === "auto" && source && doc ? (
          <AutoMatch
            source={source}
            doc={doc}
            bars={bars}
            video={video}
            playing={playing}
            player={player}
            toStart={toStart}
            onFinding={setFinding}
            onTap={tapBars}
            onDone={() => setStage("follow")}
          />
        ) : stage === "tap" ? (
          <MatchBars
            hint={HINTS[listening]}
            bars={bars}
            video={video}
            playing={playing}
            time={() => player.current?.time ?? 0}
            goTo={(seconds) => player.current?.seek(seconds)}
            onDone={() => setStage("follow")}
          />
        ) : adjusting ? (
          <>
            {transposed && (
              <p style={{ fontSize: 11, lineHeight: 1.5, color: "var(--color-text-muted)" }}>
                The sheet is transposed; the video is in its own key.
              </p>
            )}
            <Row label="Sheet ahead or behind">
              <BarButton
                label="Sheet later"
                disabled={video.offset <= -OFFSET_MAX}
                onClick={() => setVideo({ ...video, offset: step(video.offset, -1) })}
              >
                −
              </BarButton>
              <span
                aria-live="polite"
                style={{
                  width: 44,
                  textAlign: "center",
                  fontSize: 12,
                  color: "var(--color-text-muted)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {video.offset > 0 ? "+" : video.offset < 0 ? "−" : ""}
                {Math.abs(video.offset).toFixed(1)} s
              </span>
              <BarButton
                label="Sheet earlier"
                disabled={video.offset >= OFFSET_MAX}
                onClick={() => setVideo({ ...video, offset: step(video.offset, 1) })}
              >
                +
              </BarButton>
            </Row>
            <Row label="Play the app's piano too">
              <Switch
                label="Play the app's piano too"
                checked={video.piano}
                onChange={(piano) => setVideo({ ...video, piano })}
              />
            </Row>
            <div style={actions}>
              <QuietLink onClick={onChange}>Change video</QuietLink>
              <QuietLink
                onClick={() => {
                  setAdjusting(false);
                  if (first === "auto") setStage("auto");
                  else tapBars();
                }}
              >
                Match again
              </QuietLink>
            </div>
          </>
        ) : null}
      </div>
    </Panel>
  );
}

const step = (offset: number, by: 1 | -1) => Math.round((offset + by * OFFSET_STEP) * 10) / 10;

/** Tap at each bar while the video plays; the sheet shows the bar to tap next */
function MatchBars({
  bars,
  video,
  playing,
  hint,
  time,
  goTo,
  onDone,
}: {
  bars: PlayedBar[];
  video: SongVideo;
  playing: boolean;
  /** Where it can be done automatically */
  hint?: string;
  time: () => number;
  goTo: (seconds: number) => void;
  onDone: () => void;
}) {
  const setVideo = useAppStore((s) => s.setVideo);
  // The bars matched before stay until the first new tap
  const [taps, setTaps] = useState<number[]>([]);
  const next = bars[taps.length];

  const show = useCallback(
    (now: number[]) => {
      setTaps(now);
      if (now.length) setVideo({ ...video, taps: now, offset: 0 });
      const bar = bars[Math.min(now.length, bars.length - 1)];
      if (bar) syncEngine.seek(bar.start);
    },
    [bars, setVideo, video]
  );
  const tap = useCallback(() => {
    if (!playing || !next) return;
    const now = addTap(taps, time());
    show(now);
    if (now.length === bars.length) onDone();
  }, [playing, next, taps, time, show, bars.length, onDone]);

  useSpaceToTap(playing, tap);

  const undo = () => {
    const now = taps.slice(0, -1);
    show(now);
    goTo(now[now.length - 1] ?? 0);
  };

  return (
    <>
      <Heading title="Match it to the sheet">
        Play the video and tap at each bar, or press Space. Stop when you like.
        {hint && ` ${hint}`}
      </Heading>
      <TapButton
        label={next?.label ?? "Done"}
        disabled={!playing || !next}
        dim={!playing}
        onTap={tap}
      />
      <div style={actions}>
        <DialogButton disabled={taps.length === 0 && video.taps.length === 0} onClick={onDone}>
          Done
        </DialogButton>
        <QuietLink disabled={taps.length === 0} onClick={undo}>
          Undo
        </QuietLink>
      </div>
    </>
  );
}
