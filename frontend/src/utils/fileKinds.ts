/**
 * Which loader opens a file, by its name, and what the file pickers offer.
 *
 * Images (PNG, JPG, TIFF, and the iPhone / iPad HEIC photo format) go to sheet
 * music recognition, like a PDF. Listing image types in `accept` is also what
 * makes the iPad picker offer the photo library and the camera.
 */
export type FileKind = "midi" | "musicxml" | "abc" | "scan" | "audio";

const KINDS: [FileKind, RegExp][] = [
  ["midi", /\.midi?$/i],
  ["musicxml", /\.(xml|musicxml|mxl)$/i],
  ["abc", /\.abc$/i],
  ["scan", /\.(pdf|png|jpe?g|tiff?|heic|heif)$/i],
  ["audio", /\.(mp3|wav|m4a|ogg|flac|aac)$/i],
];

export const FILE_ACCEPT =
  ".mid,.midi,.xml,.musicxml,.mxl,.abc,.pdf,.png,.jpg,.jpeg,.tif,.tiff,.heic,.heif," +
  ".mp3,.wav,.m4a,.ogg,.flac,.aac";

export function fileKind(name: string, mimeType = ""): FileKind | null {
  // Preserve filename-based routing, including files with an empty MIME type.
  return KINDS.find(([, re]) => re.test(name))?.[0] ?? (HEIC_TYPE.test(mimeType) ? "scan" : null);
}

export function unsupportedFileMessage(name: string): string {
  return `Can't open "${name}". Use a MIDI, MusicXML, ABC, PDF, image (PNG, JPG, HEIC) or audio file.`;
}

const HEIC = /\.(heic|heif)$/i;
const HEIC_TYPE = /^image\/hei[cf](?:-sequence)?$/i;

export function isHeic(file: File): boolean {
  return HEIC.test(file.name) || HEIC_TYPE.test(file.type);
}

/**
 * A HEIC photo turned into a JPEG the server can read. Safari (and the iPad
 * browsers built on it) decode HEIC themselves; other browsers can't, and get
 * a message saying how to export the photo instead.
 */
export async function heicToJpeg(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(
      "This browser can't open HEIC photos. Open it on the iPad, or export the photo as JPG first."
    );
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't convert the photo.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92)
  );
  if (!blob) throw new Error("Couldn't convert the photo.");
  return new File([blob], `${file.name.replace(HEIC, "")}.jpg`, { type: "image/jpeg" });
}
