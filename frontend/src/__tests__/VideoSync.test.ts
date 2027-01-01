import { describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { VideoTime } from "../engine/YouTubePlayer";
import { scoreDocument } from "../utils/scoreDocument";
import { addTap, newVideo, playedBars, videoIdFrom, videoMap } from "../utils/videoSync";
import DEMO from "../../public/demo.musicxml?raw";

const ID = "M7lc1UVf-VE";

describe("a YouTube link", () => {
  it("is read in every form it's copied in", () => {
    for (const link of [
      ID,
      `https://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/watch?list=PL1&v=${ID}&t=42s`,
      `https://youtu.be/${ID}?si=abc`,
      `youtu.be/${ID}`,
      `  https://m.youtube.com/watch?v=${ID} `,
      `https://music.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}?feature=share`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
    ])
      expect(videoIdFrom(link), link).toBe(ID);
  });

  it("is refused when it isn't one", () => {
    for (const link of [
      "",
      "gymnopedie",
      "https://vimeo.com/12345678901",
      `https://youtube.com.example.org/watch?v=${ID}`,
      `https://example.org/?v=${ID}`,
      "https://www.youtube.com/@someone",
      'https://youtu.be/"onload=alert',
    ])
      expect(videoIdFrom(link), link).toBeNull();
  });
});

describe("the bars to tap", () => {
  const demo = scoreDocument({ id: "d", title: "Minuet", keySignature: null, xml: DEMO });

  it("come in the order they're played, repeats marked", () => {
    const bars = playedBars(demo);
    expect(bars).toHaveLength(64);
    expect(bars[0]).toEqual({ start: 0, label: "Bar 1", bar: 0 });
    expect(bars[16]!.label).toBe("Bar 1 again");
    expect(bars[32]!.label).toBe("Bar 17");
    expect(bars[1]!.start).toBeCloseTo(1.5);
  });

  it("are only counted without a score", () => {
    const midi = { ...demo, musicXml: null } as MusicDocument;
    expect(playedBars(midi)[16]!.label).toBe("Bar 17");
  });
});

describe("tapping along", () => {
  it("adds a bar at a time, and not twice at once", () => {
    expect(addTap([], 3)).toEqual([3]);
    expect(addTap([3], 5)).toEqual([3, 5]);
    expect(addTap([3, 5], 5.1)).toEqual([3, 5]);
  });

  it("replaces the bars from where the video went back to", () => {
    expect(addTap([3, 5, 7, 9], 6)).toEqual([3, 5, 6]);
  });
});

describe("the video in the piece", () => {
  const bars = [0, 2, 4, 6, 8].map((start, i) => ({ start, label: `Bar ${i + 1}`, bar: i }));
  const video = { ...newVideo(ID), taps: [10, 13, 15] };

  it("isn't known before the first tap", () => {
    expect(videoMap(bars, newVideo(ID))).toBeNull();
    expect(videoMap([], video)).toBeNull();
  });

  it("goes evenly from bar to bar, and on at the same pace", () => {
    const { toPiece } = videoMap(bars, video)!;
    expect(toPiece(10)).toBe(0);
    expect(toPiece(11.5)).toBeCloseTo(1);
    expect(toPiece(13)).toBe(2);
    expect(toPiece(14)).toBeCloseTo(3);
    // 4 seconds of the piece took 5
    expect(toPiece(20)).toBeCloseTo(8);
    expect(toPiece(5)).toBeCloseTo(-4);
  });

  it("goes both ways, with the sheet ahead or behind", () => {
    for (const offset of [0, 0.4, -0.7]) {
      const { toPiece, toVideo } = videoMap(bars, { ...video, offset })!;
      for (const s of [0, 0.5, 2, 3.3, 4, 7]) expect(toPiece(toVideo(s))).toBeCloseTo(s);
    }
    expect(videoMap(bars, { ...video, offset: 1.5 })!.toPiece(10)).toBeCloseTo(1);
  });

  it("goes at the piece's own pace after one tap", () => {
    expect(videoMap(bars, { ...video, taps: [4] })!.toPiece(7)).toBeCloseTo(3);
  });

  it("copes with a score that has fewer bars than were tapped", () => {
    expect(videoMap(bars.slice(0, 2), video)!.toPiece(16)).toBeCloseTo(4);
  });
});

describe("the video's time between its reports", () => {
  it("runs at the video's speed, and only while it plays", () => {
    const t = new VideoTime();
    t.report(10, 0);
    expect(t.read(5000)).toBe(10);
    t.run(true, 5000);
    expect(t.read(6000)).toBeCloseTo(11);
    t.setRate(0.5, 6000);
    expect(t.read(8000)).toBeCloseTo(12);
    t.run(false, 8000);
    expect(t.read(9000)).toBeCloseTo(12);
  });

  it("eases small errors out, and follows large ones", () => {
    const t = new VideoTime();
    t.run(true, 0);
    t.report(1.1, 1000);
    expect(t.read(1000)).toBeCloseTo(1.03);
    t.report(30, 1000);
    expect(t.read(1000)).toBe(30);
  });

  it("isn't pulled back by a report from before a jump", () => {
    const t = new VideoTime();
    t.run(true, 0);
    t.jump(60, 1000);
    t.report(1.1, 1100);
    expect(t.read(1100)).toBeCloseTo(60.1);
    // It never got there: the player is right
    t.report(3, 3000);
    expect(t.read(3000)).toBe(3);
  });
});
