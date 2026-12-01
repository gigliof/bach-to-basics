"""
Audiveris service: PDF/image to MusicXML via Audiveris.

Audiveris is detected automatically in three locations (in order):
  1. backend/bin/audiveris.jar  - legacy standalone JAR (any platform)
  2. /Applications/Audiveris.app - macOS DMG install
  3. `audiveris` in PATH        - Linux .deb / Windows .msi install

Get Audiveris at: https://github.com/Audiveris/audiveris/releases
Requires Java 17+ (already present on this machine).
"""
import asyncio
import os
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from fractions import Fraction
from pathlib import Path

# ── Audiveris binary detection ────────────────────────────────────────────────

_LEGACY_JAR = Path(__file__).parent.parent / "bin" / "audiveris.jar"

_MACOS_APP_BIN = Path("/Applications/Audiveris.app/Contents/MacOS/Audiveris")


def _find_audiveris() -> list[str] | None:
    """Return the command prefix to invoke Audiveris, or None if not found.

    Checked in order:
      1. backend/bin/audiveris.jar  (legacy standalone JAR)
      2. /Applications/Audiveris.app  (macOS DMG install)
      3. `audiveris` in PATH  (Linux deb / Windows msi)
    """
    if _LEGACY_JAR.exists():
        return ["java", "-jar", str(_LEGACY_JAR)]
    if _MACOS_APP_BIN.exists():
        return [str(_MACOS_APP_BIN)]
    if shutil.which("audiveris"):
        return ["audiveris"]
    return None


# ── Timeouts (configurable via env vars) ──────────────────────────────────────

# Audiveris: typically 30-120 s per page; set higher for very large scores.
AUDIVERIS_TIMEOUT = int(os.environ.get("AUDIVERIS_TIMEOUT_S", "120"))

# H4 - extension allowlist (defence-in-depth; routers also enforce this)
_ALLOWED_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg", ".tiff", ".tif"}

# What the user sees when Audiveris finds no music it can use
_UNREADABLE = (
    "No sheet music could be read from this file. Use a sharp, well-lit, "
    "straight image of whole staves (a PDF or a scan works best)."
)


# ── Public async entry points ─────────────────────────────────────────────────

async def pdf_to_musicxml(file_bytes: bytes, suffix: str = ".pdf") -> str:
    """Run Audiveris OMR on a PDF or image, returns MusicXML string."""
    return await asyncio.get_running_loop().run_in_executor(
        None, _run_audiveris, file_bytes, suffix
    )


async def pdf_to_musicxml_and_midi(
    file_bytes: bytes, suffix: str = ".pdf"
) -> tuple[str, bytes]:
    """OMR to MusicXML, then to MIDI.

    Runs both steps in a single thread-pool task (both are blocking) to
    avoid two executor round-trips and to keep the intermediate MusicXML
    in memory rather than writing it back over the wire.

    Returns:
        (musicxml_str, midi_bytes)
    """
    return await asyncio.get_running_loop().run_in_executor(
        None, _run_omr_and_convert, file_bytes, suffix
    )


# ── Combined OMR + MIDI conversion (blocking, runs in thread pool) ───────────

def _run_omr_and_convert(file_bytes: bytes, suffix: str) -> tuple[str, bytes]:
    musicxml = _run_audiveris(file_bytes, suffix)
    # Import the private sync helper directly to avoid a second executor call.
    from services.music21_svc import _xml_to_midi  # noqa: PLC0415
    try:
        midi_bytes = _xml_to_midi(musicxml.encode("utf-8"), "score.xml")
    except Exception as exc:
        # Audiveris read something, but too broken to play back
        import logging as _log
        _log.getLogger(__name__).warning("OMR output could not become MIDI: %r", exc)
        raise RuntimeError(_UNREADABLE) from exc
    return musicxml, midi_bytes


# ── Audiveris (primary engine) ────────────────────────────────────────────────

def _run_audiveris(file_bytes: bytes, suffix: str) -> str:
    # H4 - validate suffix even if caller skips router-level check
    if suffix.lower() not in _ALLOWED_SUFFIXES:
        raise ValueError(f"Unsupported file type: {suffix!r}")

    if suffix.lower() != ".pdf":
        # Photos and screenshots: upright, opaque, large enough to read
        from services.image_prep import prepare_scan_image  # noqa: PLC0415

        try:
            file_bytes = prepare_scan_image(file_bytes)
        except ValueError as exc:
            raise RuntimeError(
                "This image couldn't be opened. Use a PNG or JPG photo or "
                "screenshot of the page."
            ) from exc
        suffix = ".png"

    return repair_divisions(_audiveris_musicxml(file_bytes, suffix))


def _audiveris_musicxml(file_bytes: bytes, suffix: str) -> str:
    cmd_prefix = _find_audiveris()
    if cmd_prefix is None:
        # T3-2: generic message for the API consumer; full setup details are
        # logged server-side only to avoid leaking OS/path information.
        import logging as _log
        _log.getLogger(__name__).error(
            "Audiveris not found. Checked: %s, %s, PATH",
            _LEGACY_JAR, _MACOS_APP_BIN,
        )
        raise RuntimeError("OMR engine is not available on this server")

    with tempfile.TemporaryDirectory() as tmpdir:
        input_path = Path(tmpdir) / f"input{suffix}"
        input_path.write_bytes(file_bytes)
        output_dir = Path(tmpdir) / "output"
        output_dir.mkdir()

        try:
            result = subprocess.run(
                cmd_prefix + [
                    "-batch",
                    "-export",
                    "-output", str(output_dir),
                    "--", str(input_path),
                ],
                capture_output=True,
                timeout=AUDIVERIS_TIMEOUT,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(
                "Reading the sheet music took too long. Try fewer pages at a time."
            ) from exc

        if result.returncode != 0:
            # H3 - don't leak internal tool output in API response
            raise RuntimeError(_UNREADABLE)

        xml_files = list(output_dir.rglob("*.mxl")) + list(output_dir.rglob("*.xml"))
        if not xml_files:
            raise RuntimeError(_UNREADABLE)

        result_path = xml_files[0]
        if result_path.suffix.lower() == ".mxl":
            # .mxl is a ZIP-compressed MusicXML - extract the main XML entry
            import posixpath
            import zipfile

            def _safe_member(name: str) -> bool:
                """Reject ZIP entry names with path traversal sequences."""
                return not posixpath.normpath(name).startswith("..")

            # T1-2: decompressed-size cap to defend against ZIP bombs.
            # Don't trust ZipInfo.file_size (headers can lie); enforce
            # the limit during actual streaming decompression.
            MAX_DECOMPRESSED = 50 * 1024 * 1024  # 50 MB

            with zipfile.ZipFile(result_path) as zf:
                # META-INF/container.xml lists the root file; fall back to first .xml
                names = zf.namelist()
                root_file = next(
                    (
                        n for n in names
                        if n.endswith(".xml")
                        and not n.startswith("META-INF")
                        and _safe_member(n)
                    ),
                    next(
                        (n for n in names if n.endswith(".xml") and _safe_member(n)),
                        None,
                    ),
                )
                if root_file is None:
                    raise RuntimeError("Audiveris .mxl archive contains no XML entry")

                # Stream-read with size enforcement (T1-2)
                with zf.open(root_file) as entry:
                    chunks: list[bytes] = []
                    total = 0
                    while True:
                        chunk = entry.read(65_536)
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > MAX_DECOMPRESSED:
                            raise ValueError(
                                "Decompressed MusicXML exceeds 50 MB, possible ZIP bomb"
                            )
                        chunks.append(chunk)
                    return b"".join(chunks).decode("utf-8")
        else:
            return result_path.read_text(encoding="utf-8")


# ── Repairing Audiveris output ───────────────────────────────────────────────

# Length of each note type, in quarter notes
_TYPE_QUARTERS = {
    "maxima": Fraction(32), "long": Fraction(16), "breve": Fraction(8),
    "whole": Fraction(4), "half": Fraction(2), "quarter": Fraction(1),
    "eighth": Fraction(1, 2), "16th": Fraction(1, 4), "32nd": Fraction(1, 8),
    "64th": Fraction(1, 16), "128th": Fraction(1, 32), "256th": Fraction(1, 64),
}

_ZERO_DIVISIONS = re.compile(r"<divisions>\s*0+(?:\.0*)?\s*</divisions>")


def _fraction(text: str | None) -> Fraction | None:
    try:
        return Fraction(text.strip()) if text else None
    except (ValueError, ZeroDivisionError):
        return None


def repair_divisions(musicxml: str) -> str:
    """Fix parts where Audiveris wrote ``<divisions>0</divisions>``.

    On small or unclear images Audiveris sometimes leaves the divisions (the
    duration units per quarter note) at zero, which no reader can parse. The
    real value is recovered from the notes themselves: each note's written
    type (half, quarter, ...) against its ``<duration>``. Durations are scaled
    when needed so every value stays a whole number.
    """
    if not _ZERO_DIVISIONS.search(musicxml):
        return musicxml

    from defusedxml.ElementTree import fromstring  # noqa: PLC0415
    import xml.etree.ElementTree as ET  # noqa: PLC0415

    root = fromstring(musicxml.encode("utf-8"))
    for part in root.iter("part"):
        divisions = part.findall(".//attributes/divisions")
        if not any((_fraction(d.text) or 0) <= 0 for d in divisions):
            continue
        votes: Counter[Fraction] = Counter()
        for note in part.iter("note"):
            if note.find("grace") is not None or note.find("chord") is not None:
                continue
            quarters = _TYPE_QUARTERS.get((note.findtext("type") or "").strip())
            duration = _fraction(note.findtext("duration"))
            if quarters is None or not duration or duration <= 0:
                continue
            dots = len(note.findall("dot"))
            quarters *= 2 - Fraction(1, 2**dots)
            mod = note.find("time-modification")
            if mod is not None:
                actual = _fraction(mod.findtext("actual-notes"))
                normal = _fraction(mod.findtext("normal-notes"))
                if actual and normal:
                    quarters *= normal / actual
            votes[duration / quarters] += 1
        if not votes:
            continue
        per_quarter = votes.most_common(1)[0][0]
        scale = per_quarter.denominator
        if scale != 1:
            for el in part.iter("duration"):
                value = _fraction(el.text)
                if value is not None:
                    el.text = str(max(1, round(value * scale)))
        for d in divisions:
            d.text = str(per_quarter.numerator)

    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")
