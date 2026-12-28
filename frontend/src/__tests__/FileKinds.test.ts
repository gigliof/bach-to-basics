import { describe, it, expect, vi } from "vitest";
import {
  FILE_ACCEPT,
  fileKind,
  heicToJpeg,
  isHeic,
  unsupportedFileMessage,
} from "../utils/fileKinds";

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

  it("routes extensionless HEIC and HEIF photos to the scan loader by MIME type", () => {
    expect(fileKind("photo", "image/heic")).toBe("scan");
    expect(fileKind("photo", "image/heif")).toBe("scan");
    expect(fileKind("notes.docx", "application/octet-stream")).toBeNull();
    expect(fileKind("score.midi", "application/octet-stream")).toBe("midi");
  });

  it("gives converted HEIC files a JPEG filename even when the original has no extension", async () => {
    const bitmap = { width: 8, height: 8, close: vi.fn() };
    const canvas = {
      getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn() }),
      toBlob: (resolve: (blob: Blob) => void) =>
        resolve(new Blob(["fixture"], { type: "image/jpeg" })),
    };
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    vi.stubGlobal("document", { createElement: () => canvas });
    try {
      const photo = await heicToJpeg(new File([], "photo", { type: "image/heic" }));
      expect(photo.name).toBe("photo.jpg");
      expect(photo.type).toBe("image/jpeg");
      const named = await heicToJpeg(new File([], "IMG_1.HEIC", { type: "image/heic" }));
      expect(named.name).toBe("IMG_1.jpg");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("knows an iPad photo by its name or its type", () => {
    expect(isHeic(new File([], "IMG_1.heic"))).toBe(true);
    expect(isHeic(new File([], "photo", { type: "image/heic" }))).toBe(true);
    expect(isHeic(new File([], "IMG_1.jpg", { type: "image/jpeg" }))).toBe(false);
  });
});
