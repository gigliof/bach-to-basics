"""
Get a photo or screenshot of sheet music ready for Audiveris.

Audiveris reads a page best when it is upright, opaque and large enough for
the staff lines to stand apart. Screenshots are often small and transparent,
and phone photos are often stored sideways with an EXIF rotation, so every
image goes through this first.
"""
import io
import math

from PIL import Image, ImageOps

# Audiveris needs roughly 10+ pixels between staff lines. A screenshot of a
# few bars is often half that; enlarging it brings the lines back apart.
MIN_LONG_SIDE = 2000
MAX_UPSCALE = 3

# Refuse absurd images before decoding them (decompression bombs)
MAX_PIXELS = 60_000_000


def prepare_scan_image(data: bytes) -> bytes:
    """Return the image as an upright, white-backed, greyscale PNG.

    Small images are enlarged (up to 3x) so the long side reaches 2000 px.
    Raises ValueError when the bytes are not a readable image.
    """
    try:
        with Image.open(io.BytesIO(data), formats=("PNG", "JPEG", "TIFF")) as probe:
            if probe.width * probe.height > MAX_PIXELS:
                raise ValueError("Image is too large")
            img = ImageOps.exif_transpose(probe)
            img.load()
    except ValueError:
        raise
    except Exception as exc:  # PIL raises several types for bad files
        raise ValueError("Not a readable image") from exc

    # Transparent pixels (screenshot shadows, cut-outs) become white paper
    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        paper = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        paper.alpha_composite(rgba)
        img = paper
    img = img.convert("L")

    long_side = max(img.size)
    if long_side < MIN_LONG_SIDE:
        factor = min(MAX_UPSCALE, MIN_LONG_SIDE / long_side)
        size = (math.ceil(img.width * factor), math.ceil(img.height * factor))
        img = img.resize(size, Image.Resampling.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()
