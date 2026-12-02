/**
 * Cropping a photo or screenshot of sheet music before it is read (OMR).
 *
 * A photo of a book page often holds more than the piece: exercises, a duet
 * part, titles, text. Audiveris reads all of it, and the extra staves and
 * digits make it misread the music, so the user can keep just the piece.
 *
 * Rectangles are in fractions of the image (0..1), so they don't depend on
 * how large the picture is shown on screen.
 */
export type CropRect = { x: number; y: number; w: number; h: number };
export type CropHandle = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

export const WHOLE_IMAGE: CropRect = { x: 0, y: 0, w: 1, h: 1 };

/** Smallest selection, as a fraction of the image side */
export const MIN_CROP = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Move the whole rectangle, keeping it inside the image */
export function moveCrop(r: CropRect, dx: number, dy: number): CropRect {
  return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
}

/** Drag one edge or corner; the opposite side stays put */
export function resizeCrop(
  r: CropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  min = MIN_CROP
): CropRect {
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (handle.includes("w")) left = clamp(left + dx, 0, right - min);
  if (handle.includes("e")) right = clamp(right + dx, left + min, 1);
  if (handle.includes("n")) top = clamp(top + dy, 0, bottom - min);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + min, 1);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** A new selection drawn from one point to another (any direction) */
export function cropFromDrag(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  min = MIN_CROP
): CropRect | null {
  const [x1, x2] = [clamp(Math.min(ax, bx), 0, 1), clamp(Math.max(ax, bx), 0, 1)];
  const [y1, y2] = [clamp(Math.min(ay, by), 0, 1), clamp(Math.max(ay, by), 0, 1)];
  if (x2 - x1 < min || y2 - y1 < min) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function isWholeImage(r: CropRect): boolean {
  return r.x <= 0.001 && r.y <= 0.001 && r.w >= 0.999 && r.h >= 0.999;
}

/** The selection in image pixels, rounded and inside the image */
export function cropPixels(r: CropRect, width: number, height: number) {
  const sx = Math.round(clamp(r.x, 0, 1) * width);
  const sy = Math.round(clamp(r.y, 0, 1) * height);
  return {
    sx,
    sy,
    sw: Math.max(1, Math.min(width - sx, Math.round(r.w * width))),
    sh: Math.max(1, Math.min(height - sy, Math.round(r.h * height))),
  };
}

/**
 * The cropped part of a decoded image as a new file. Screenshots (PNG) stay
 * PNG so thin staff lines keep sharp; photos become a high-quality JPEG.
 */
export async function cropToFile(image: ImageBitmap, r: CropRect, original: File): Promise<File> {
  const { sx, sy, sw, sh } = cropPixels(r, image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't crop the image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  const png = /\.png$/i.test(original.name) || original.type === "image/png";
  const type = png ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  if (!blob) throw new Error("Couldn't crop the image.");
  const base = original.name.replace(/\.[^.]+$/, "");
  return new File([blob], `${base}.${png ? "png" : "jpg"}`, { type });
}
