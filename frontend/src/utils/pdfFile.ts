/** Writes a PDF of pages made of pictures in shades of grey, on A4 */

/** A4, in PDF points (1/72 inch) */
export const PAGE = { width: 595.28, height: 841.89 };

export interface Picture {
  /** In pixels */
  width: number;
  height: number;
  /** From `packGrey` */
  data: Uint8Array;
}
/** A picture's place on its page, in points from the top left */
export interface Placed {
  picture: Picture;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One byte a pixel, squeezed: each row is kept as what changed from the one above */
export async function packGrey(
  grey: Uint8Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  const rows = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (width + 1);
    rows[to] = 2; // "up", as in a PNG
    const from = y * width;
    for (let x = 0; x < width; x++)
      rows[to + 1 + x] = grey[from + x]! - (y ? grey[from + x - width]! : 0);
  }
  const stream = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Text as a PDF string in UTF-16, which holds any title */
function pdfText(text: string): string {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++)
    hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  return `<${hex}>`;
}

/** The file: a page for each list of pictures, numbered at the bottom when there are several */
export function writePdf(pages: Placed[][], title: string): Blob {
  const ascii = new TextEncoder();
  const parts: Uint8Array[] = [];
  const starts: number[] = [];
  let size = 0;
  const put = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? ascii.encode(part) : part;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (id: number, head: string, stream?: Uint8Array) => {
    starts[id] = size;
    put(`${id} 0 obj\n`);
    if (stream) {
      put(`<<${head}/Length ${stream.length}>>\nstream\n`);
      put(stream);
      put("\nendstream");
    } else put(`<<${head}>>`);
    put("\nendobj\n");
  };

  // Bytes above 127 on the second line mark the file as binary
  put("%PDF-1.4\n");
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  // 1 catalog, 2 pages, 3 font, 4 title, then for each page: itself, its contents, its pictures
  let next = 5;
  const kids: number[] = [];
  pages.forEach((placed, n) => {
    const page = next++;
    const contents = next++;
    const pictures = placed.map(() => next++);
    kids.push(page);
    object(
      page,
      `/Type/Page/Parent 2 0 R/Contents ${contents} 0 R/Resources<</Font<</F 3 0 R>>/XObject<<` +
        `${pictures.map((id, i) => `/P${i} ${id} 0 R`).join("")}>>>>`
    );
    const draw = placed.map((p, i) => {
      const at = [p.width, 0, 0, p.height, p.x, PAGE.height - p.y - p.height];
      return `q ${at.map((v) => v.toFixed(2)).join(" ")} cm /P${i} Do Q`;
    });
    if (pages.length > 1) {
      const text = String(n + 1);
      // A digit of Helvetica is 0.556 of its size wide
      const x = (PAGE.width - text.length * 9 * 0.556) / 2;
      draw.push(`BT /F 9 Tf 0.4 g ${x.toFixed(2)} 22 Td (${text}) Tj ET`);
    }
    object(contents, "", ascii.encode(draw.join("\n")));
    placed.forEach(({ picture }, i) =>
      object(
        pictures[i]!,
        `/Type/XObject/Subtype/Image/Width ${picture.width}/Height ${picture.height}` +
          "/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode" +
          `/DecodeParms<</Predictor 15/Colors 1/BitsPerComponent 8/Columns ${picture.width}>>`,
        picture.data
      )
    );
  });
  object(1, "/Type/Catalog/Pages 2 0 R");
  object(
    2,
    `/Type/Pages/Count ${kids.length}/MediaBox[0 0 ${PAGE.width} ${PAGE.height}]/Kids[${kids.map((id) => `${id} 0 R`).join(" ")}]`
  );
  object(3, "/Type/Font/Subtype/Type1/BaseFont/Helvetica");
  object(4, `/Title ${pdfText(title)}`);

  const table = size;
  put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let id = 1; id < next; id++) put(`${String(starts[id]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<</Size ${next}/Root 1 0 R/Info 4 0 R>>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}
