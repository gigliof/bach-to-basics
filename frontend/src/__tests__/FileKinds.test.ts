import { describe, it, expect } from "vitest";
import { FILE_ACCEPT, fileKind, isHeic, unsupportedFileMessage } from "../utils/fileKinds";

describe("opening files", () => {
  it("sends each file to its loader by name", () => {
    expect(fileKind("song.MID")).toBe("midi");
    expect(fileKind("score.mxl")).toBe("musicxml");
    expect(fileKind("page.pdf")).toBe("scan");
    expect(fileKind("Screenshot 2026-12-01.png")).toBe("scan");
    expect(fileKind("IMG_0042.HEIC")).toBe("scan");
    expect(fileKind("take.m4a")).toBe("audio");
  });

  it("names a file it can't open instead of ignoring it", () => {
    expect(fileKind("notes.docx")).toBeNull();
    expect(unsupportedFileMessage("notes.docx")).toContain('"notes.docx"');
  });

  it("the pickers offer every kind it can open, photos included", () => {
    for (const ext of FILE_ACCEPT.split(",")) expect(fileKind(`x${ext}`)).not.toBeNull();
    expect(FILE_ACCEPT).toContain(".heic");
  });

  it("knows an iPad photo by its name or its type", () => {
    expect(isHeic(new File([], "IMG_1.heic"))).toBe(true);
    expect(isHeic(new File([], "photo", { type: "image/heic" }))).toBe(true);
    expect(isHeic(new File([], "IMG_1.jpg", { type: "image/jpeg" }))).toBe(false);
  });
});
