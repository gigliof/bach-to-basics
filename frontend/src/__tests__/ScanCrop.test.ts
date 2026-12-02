import { describe, it, expect } from "vitest";
import {
  cropFromDrag,
  cropPixels,
  isWholeImage,
  MIN_CROP,
  moveCrop,
  resizeCrop,
  WHOLE_IMAGE,
} from "../utils/scanCrop";

const close = (a: object, b: Record<string, number>) =>
  Object.entries(b).forEach(([k, v]) => expect((a as Record<string, number>)[k]).toBeCloseTo(v));

describe("cropping a photo before it is read", () => {
  it("draws a selection in any direction, and ignores a tap", () => {
    close(cropFromDrag(0.8, 0.6, 0.2, 0.1)!, { x: 0.2, y: 0.1, w: 0.6, h: 0.5 });
    expect(cropFromDrag(0.5, 0.5, 0.51, 0.52)).toBeNull();
    close(cropFromDrag(-0.2, 0.1, 1.4, 0.9)!, { x: 0, w: 1 });
  });

  it("moves a selection without leaving the image", () => {
    const r = { x: 0.1, y: 0.1, w: 0.5, h: 0.4 };
    close(moveCrop(r, 0.2, 0.1), { x: 0.3, y: 0.2 });
    close(moveCrop(r, 0.9, -0.9), { x: 0.5, y: 0 });
  });

  it("resizes from a corner or an edge, keeping the other side and a minimum size", () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    close(resizeCrop(r, "se", 0.1, 0.2), { x: 0.2, y: 0.2, w: 0.5, h: 0.6 });
    close(resizeCrop(r, "w", -0.1, 0.5), { x: 0.1, y: 0.2, w: 0.5, h: 0.4 });
    close(resizeCrop(r, "n", 0, 0.9), { h: MIN_CROP });
    close(resizeCrop(r, "e", 2, 0), { w: 0.8 });
  });

  it("turns the selection into whole pixels inside the image", () => {
    expect(cropPixels({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, 1000, 800)).toEqual({
      sx: 250,
      sy: 400,
      sw: 500,
      sh: 400,
    });
    expect(isWholeImage(WHOLE_IMAGE)).toBe(true);
    expect(isWholeImage({ x: 0, y: 0, w: 1, h: 0.9 })).toBe(false);
  });
});
