import { beforeEach, describe, expect, it } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { useAppStore } from "../store/useAppStore";

const open = (id: string) =>
  useAppStore.setState({ document: { id, notes: [] } as unknown as MusicDocument });
const view = () => useAppStore.getState().settings.layoutMode;
const choose = (layoutMode: "falling" | "sheet" | "piano" | "all") =>
  useAppStore.getState().updateSettings({ layoutMode });

describe("the view a piece opens in", () => {
  beforeEach(() => {
    useAppStore.setState({ document: null });
    useAppStore.getState().resetSettings();
  });

  it("is the sheet for exercises, and your own again for songs", () => {
    choose("all");
    open("song-1");
    expect(view()).toBe("all");
    for (const id of ["exercise:sight:2:1:both", "exercise:study:bach-invention-01"]) {
      open(id);
      expect(view()).toBe("sheet");
    }
    open("song-2");
    expect(view()).toBe("all");
  });

  it("is kept apart for each once you choose another", () => {
    open("exercise:sight:2:1:both");
    choose("falling");
    open("song-1");
    choose("piano");
    open("exercise:sight:2:2:both");
    expect(view()).toBe("falling");
    open("song-1");
    expect(view()).toBe("piano");
  });

  it("goes back to the sheet on an exercise when the settings are reset", () => {
    open("exercise:sight:2:1:both");
    choose("piano");
    useAppStore.getState().resetSettings();
    expect(view()).toBe("sheet");
    open("song-1");
    expect(view()).toBe("falling");
  });

  it("stays as it is while the same piece is updated", () => {
    open("song-1");
    choose("all");
    open("song-1");
    expect(view()).toBe("all");
  });
});
