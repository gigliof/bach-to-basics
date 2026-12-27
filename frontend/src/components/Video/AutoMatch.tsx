/**
 * Finds the bars of the piece in the video: it plays once while the app listens
 * to it (engine/VideoSound.ts) and then compares what it heard with the
 * score (utils/audioMatch.ts). What was hard to hear can be tapped after.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MusicDocument } from "@bach-to-basics/shared";
import { syncEngine } from "../../engine/SyncEngine";
import { CantHear, SOUND_RATE, VideoSound, type Source } from "../../engine/VideoSound";
import type { YouTubePlayer } from "../../engine/YouTubePlayer";
import { useAppStore } from "../../store/useAppStore";
import type { BarMatch } from "../../utils/audioMatch";
import type { PlayedBar, SongVideo } from "../../utils/videoSync";
import type { MatchRequest } from "../../workers/audioMatch.worker";
import { DialogButton } from "../Dialog/Dialog";
import { Heading, Problem, Row, TapButton } from "./parts";
import { buttons, useSpaceToTap } from "./shared";

/** Less than this is no piece */
const MIN_HEARD_SECONDS = 5;
/** Longer would fill the memory: what was heard by then is compared */
const MAX_HEARD_SECONDS = 20 * 60;
/** So few bars missing at the end is only its last notes fading */
const FADING_BARS = 3;
/** How often the time is shown, and how long the video may stand still */
const LOOK_MS = 250;
const STILL_MS = 4000;
/** A bar is checked from this long before it */
const LEAD_SECONDS = 3;

function compare(sound: VideoSound, doc: MusicDocument, bars: PlayedBar[]) {
  const worker = new Worker(new URL("../../workers/audioMatch.worker.ts", import.meta.url), {
    type: "module",
  });
  const found = new Promise<BarMatch>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<BarMatch>) => resolve(e.data);
    worker.onerror = reject;
  }).finally(() => worker.terminate());
  const samples = sound.samples;
  const request: MatchRequest = {
    samples,
    rate: SOUND_RATE,
    notes: doc.notes.map((n) => ({ midi: n.midi, start: n.startSeconds, end: n.endSeconds })),
    bars,
    seconds: doc.totalDuration,
  };
  worker.postMessage(request, [samples.buffer]);
  return { found, cancel: () => worker.terminate() };
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What differs between hearing the tab and hearing the room */
const WORDS = {
  tab: {
    choose:
      "The app plays the video once, listens to it and finds each bar. Your browser asks to share this tab first: that's how the app hears it. Or tap the bars yourself.",
    listen: "Let it play to the end, or finish when the piece is over.",
    stopped: "The tab isn't shared any more, so the app can't hear the video.",
    silent: "The video made no sound. Check that it isn't muted.",
    other: "The video doesn't sound like this sheet. Use another one, or tap the bars yourself.",
  },
  microphone: {
    choose:
      "The app plays the video once, listens to it through the microphone and finds each bar. Turn the speakers up, without headphones, and keep the room quiet. Or tap the bars yourself.",
    listen: "Keep the room quiet until the end, or finish when the piece is over.",
    stopped: "The microphone was turned off, so the app can't hear the video.",
    silent: "The microphone heard nothing. Check that it's on and that the video isn't muted.",
    other:
      "What the microphone heard doesn't sound like this sheet. Turn the speakers up and try again, or use another video.",
  },
} satisfies Record<Source, Record<string, string>>;

type Step = "choose" | "listen" | "compare" | "result";

export function AutoMatch({
  source,
  doc,
  bars,
  video,
  playing,
  player,
  toStart,
  onFinding,
  onTap,
  onDone,
  onChange,
}: {
  source: Source;
  doc: MusicDocument;
  bars: PlayedBar[];
  video: SongVideo;
  playing: boolean;
  player: React.RefObject<YouTubePlayer | null>;
  /** The video and the sheet, both back at the start */
  toStart: () => void;
  onFinding: (on: boolean) => void;
  onTap: () => void;
  onDone: () => void;
  onChange: () => void;
}) {
  const words = WORDS[source];
  const setVideo = useAppStore((s) => s.setVideo);
  const [step, setStep] = useState<Step>("choose");
  const [problem, setProblem] = useState<string | null>(null);
  const [match, setMatch] = useState<BarMatch | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const sound = useRef<VideoSound | null>(null);
  const cancelCompare = useRef<(() => void) | null>(null);

  const quiet = useCallback(() => {
    sound.current?.stop();
    sound.current = null;
    cancelCompare.current?.();
    cancelCompare.current = null;
  }, []);
  // Hiding the panel or opening another song ends it, too
  useEffect(() => quiet, [quiet]);

  const giveUp = useCallback(
    (why: string | null) => {
      quiet();
      onFinding(false);
      setStep("choose");
      setProblem(why);
      syncEngine.pause();
    },
    [quiet, onFinding]
  );

  const keep = useCallback(
    ({ times }: BarMatch) => setVideo({ ...video, taps: times, offset: 0 }),
    [setVideo, video]
  );

  const finish = useCallback(async () => {
    const heard = sound.current;
    if (!heard) return;
    heard.stop();
    sound.current = null;
    syncEngine.pause();
    if (heard.seconds < MIN_HEARD_SECONDS) {
      giveUp("There wasn't enough to hear. Let the video play to the end.");
      return;
    }
    if (heard.silent) {
      giveUp(words.silent);
      return;
    }
    setStep("compare");
    const { found, cancel } = compare(heard, doc, bars);
    cancelCompare.current = cancel;
    try {
      const inSound = await found;
      cancelCompare.current = null;
      const result = { ...inSound, times: inSound.times.map(heard.toVideo) };
      if (result.fits) keep(result);
      setMatch(result);
      setStep("result");
      onFinding(false);
    } catch {
      giveUp("Couldn't compare it with the sheet. Tap the bars instead.");
    }
  }, [doc, bars, keep, onFinding, giveUp, words]);

  const listen = async () => {
    setProblem(null);
    const p = player.current;
    if (!p) return;
    try {
      const heard = await VideoSound.start(source, p, () => giveUp(words.stopped));
      if (player.current !== p) {
        heard.stop();
        return;
      }
      sound.current = heard;
    } catch (e) {
      giveUp(
        e instanceof CantHear
          ? e.message
          : "The app couldn't listen to the video. Tap the bars instead."
      );
      return;
    }
    onFinding(true);
    setStep("listen");
    toStart();
    void syncEngine.play();
  };

  // Over: what was heard is compared
  useEffect(() => {
    if (step === "listen" && !playing && player.current?.ended) void finish();
  }, [step, playing, player, finish]);

  if (step === "choose")
    return (
      <>
        <Problem>{problem}</Problem>
        <Heading title="Match it to the sheet">{words.choose}</Heading>
        <div style={buttons}>
          {video.taps.length ? (
            <DialogButton onClick={onDone}>Cancel</DialogButton>
          ) : (
            <DialogButton onClick={onChange}>Change video</DialogButton>
          )}
          <DialogButton onClick={onTap}>Tap the bars</DialogButton>
          <DialogButton primary onClick={() => void listen()}>
            Match automatically
          </DialogButton>
        </div>
      </>
    );

  if (step === "listen")
    return (
      <Listen
        text={words.listen}
        player={player}
        onCancel={() => giveUp(null)}
        onFinish={() => void finish()}
      />
    );

  if (step === "compare" || !match)
    return (
      <>
        <Heading title="Comparing it with the sheet">
          This takes a few seconds, or longer for a long video.
        </Heading>
        <div style={buttons}>
          <DialogButton onClick={() => giveUp(null)}>Cancel</DialogButton>
        </div>
      </>
    );

  if (checking !== null)
    return (
      <CheckBar
        bar={bars[checking]}
        problem={problem}
        playing={playing}
        onTap={() => {
          const time = player.current?.time ?? 0;
          const { taps } = video;
          // Between its neighbours, or it was tapped for another bar
          if (time <= (taps[checking - 1] ?? -1) || time >= (taps[checking + 1] ?? Infinity)) {
            check(checking);
            setProblem("That's too far from this bar. Listen to it again.");
            return;
          }
          setVideo({ ...video, taps: taps.map((t, i) => (i === checking ? time : t)) });
          checked();
        }}
        onRight={() => checked()}
      />
    );

  function check(i: number) {
    const from = video.taps.filter((t) => t <= video.taps[i] - LEAD_SECONDS).length - 1;
    syncEngine.seek(bars[Math.max(0, from)].start);
    setProblem(null);
    setChecking(i);
    void syncEngine.play();
  }

  function checked() {
    syncEngine.pause();
    setMatch((m) => m && { ...m, unsure: m.unsure.filter((i) => i !== checking) });
    setChecking(null);
  }

  const { title, text } = summary(match, bars, words.other);
  return (
    <>
      <Heading title={title}>{text}</Heading>
      {match.fits && match.unsure.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {match.unsure.map((i) => (
            <Row key={i} label={bars[i].label}>
              <DialogButton label={`Check ${bars[i].label}`} onClick={() => check(i)}>
                Check
              </DialogButton>
            </Row>
          ))}
        </div>
      )}
      <div style={buttons}>
        <DialogButton onClick={onTap}>Tap the bars</DialogButton>
        {!match.fits && (
          <DialogButton
            onClick={() => {
              keep(match);
              onDone();
            }}
          >
            Use it anyway
          </DialogButton>
        )}
        <DialogButton primary onClick={match.fits ? onDone : onChange}>
          {match.fits ? "Done" : "Change video"}
        </DialogButton>
      </div>
    </>
  );
}

function summary({ times, skipped, unsure, fits }: BarMatch, bars: PlayedBar[], other: string) {
  if (!fits)
    return {
      title: "This may be another piece",
      text: other,
    };
  const missing = bars.length - times.length > FADING_BARS;
  const found = times.length - skipped;
  const parts = [
    missing &&
      `The video seems to end at ${bars[times.length - 1].label.toLowerCase()}. After that, the sheet goes on at the same pace.`,
    skipped > 0 && "It leaves out a repeat, and so will the sheet.",
    unsure.length > 0 && "These bars were hard to hear. Check them, or go on.",
  ].filter(Boolean);
  return {
    title: missing || skipped ? `${found} of ${bars.length} bars matched` : "All bars matched",
    text: parts.length ? parts.join(" ") : "Play it and watch the sheet follow.",
  };
}

function Listen({
  text,
  player,
  onCancel,
  onFinish,
}: {
  text: string;
  player: React.RefObject<YouTubePlayer | null>;
  onCancel: () => void;
  onFinish: () => void;
}) {
  const [time, setTime] = useState(0);
  // Loading for a moment is nothing to tell
  const [still, setStill] = useState(0);
  const duration = player.current?.duration ?? 0;
  useEffect(() => {
    const timer = setInterval(() => {
      const now = player.current?.time ?? 0;
      setTime(now);
      setStill((n) => (player.current?.playing ? 0 : n + 1));
      if (now > MAX_HEARD_SECONDS) onFinish();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [player, onFinish]);
  const part = duration ? Math.min(1, time / duration) : 0;
  return (
    <>
      <Heading title="Listening to the video">
        {still * LOOK_MS < STILL_MS
          ? `${text} The sound stays on this computer and isn't kept.`
          : "The video isn't playing. Play it to go on."}
      </Heading>
      <div
        role="progressbar"
        aria-label="Listened to"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(part * 100)}
        style={{
          height: 6,
          borderRadius: 3,
          overflow: "hidden",
          background: "var(--color-surface-2)",
        }}
      >
        <div
          style={{ width: `${part * 100}%`, height: "100%", background: "var(--color-accent)" }}
        />
      </div>
      <div style={{ ...buttons, alignItems: "center" }}>
        <span
          style={{
            marginRight: "auto",
            fontSize: 12,
            color: "var(--color-text-muted)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {clock(time)} / {clock(duration)}
        </span>
        <DialogButton onClick={onCancel}>Cancel</DialogButton>
        <DialogButton onClick={onFinish}>Finish now</DialogButton>
      </div>
    </>
  );
}

/** One bar again: tapped when it starts, or found to be right */
function CheckBar({
  bar,
  problem,
  playing,
  onTap,
  onRight,
}: {
  bar: PlayedBar;
  problem: string | null;
  playing: boolean;
  onTap: () => void;
  onRight: () => void;
}) {
  useSpaceToTap(playing, onTap);
  return (
    <>
      <Problem>{problem}</Problem>
      <Heading title={`Check ${bar.label.toLowerCase()}`}>
        Watch the sheet. If it gets to this bar too early or late, tap when the bar really starts,
        or press Space.
      </Heading>
      <TapButton label={bar.label} disabled={!playing} dim={!playing} onTap={onTap} />
      <div style={buttons}>
        <DialogButton onClick={onRight}>It's right</DialogButton>
      </div>
    </>
  );
}
