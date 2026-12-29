import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GROUPS_SOURCE from "../components/Settings/groups.tsx?raw";
import { GROUPS } from "../components/Settings/groupList";
import { SettingsPanel } from "../components/Settings/SettingsPanel";
import { DEFAULT_SETTINGS } from "../store/useAppStore";

/** Chosen elsewhere: in the header, the bar at the bottom or the pencil's tools */
const ELSEWHERE = [
  "activeHands",
  "volume",
  "layoutMode",
  "songLayoutMode",
  "exerciseLayoutMode",
  "metronomeEnabled",
  ...["inkTool", "penColor", "highlighterColor", "penSize", "highlighterSize"],
  ...["stamp", "stampColor", "stampSize", "textColor", "textSize"],
  ...["shape", "shapeColor", "shapeSize"],
];

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);
/** What its switches, sliders and choices are called */
const controls = (markup: string) => [
  ...new Set(
    [...markup.matchAll(/<(?:button role="switch"|div role="radiogroup"|input)[^>]*>/g)].flatMap(
      (m) => /aria-label="([^"]+)"/.exec(m[0])?.[1] ?? []
    )
  ),
];

describe("Settings", () => {
  const groups = GROUPS.map((g) => ({ name: g.name, markup: html(createElement(g.Body)) }));
  const first = html(createElement(SettingsPanel, { open: true, onClose: () => {} }));

  it("has a place for every setting", () => {
    const missing = Object.keys(DEFAULT_SETTINGS).filter(
      (key) => !ELSEWHERE.includes(key) && !GROUPS_SOURCE.includes(`"${key}"`)
    );
    expect(missing).toEqual([]);
  });

  it("starts with a few, each of them in its group too, and a button for each group", () => {
    const all = groups.flatMap((g) => controls(g.markup));
    expect(controls(first).length).toBeGreaterThan(4);
    expect(controls(first).filter((c) => !all.includes(c))).toEqual([]);
    for (const { name } of groups) expect(first).toContain(`data-group="${name}"`);
  });

  it("has each setting in one group only", () => {
    const all = groups.flatMap((g) => controls(g.markup));
    expect(all.filter((c, i) => all.indexOf(c) !== i)).toEqual([]);
  });

  it("shows what depends on another setting, but it can't be changed", () => {
    const { markup } = groups.find((g) => g.name === "Practice")!;
    expect(markup).toMatch(/<input[^>]*disabled=""[^>]*aria-label="Up to"/);
  });

  it("keeps to the app's way of writing", () => {
    for (const { markup } of [...groups, { markup: first }])
      expect(markup).not.toMatch(/[–—…]|\.\.\./);
  });
});
