import type { OriginalSource } from "@bach-to-basics/shared";

export const PDF = "application/pdf";
const PHOTOS = ["image/jpeg", "image/png", "image/tiff"];

/**
 * What to open an original as: a PDF or a photo, and never what the file says
 * it is. It may come from someone else's backup, and a web page opened from
 * there would run as part of the app.
 */
export function safeType({ type, name }: Pick<OriginalSource, "type" | "name">): string {
  if (type === PDF || /\.pdf$/i.test(name)) return PDF;
  return PHOTOS.includes(type) ? type : "image/png";
}
