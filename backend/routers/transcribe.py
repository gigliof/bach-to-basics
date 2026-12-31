"""
/transcribe/midi2musicxml  - MIDI to MusicXML via music21
/transcribe/musicxml2midi  - MusicXML to MIDI via music21
"""
import logging
import os
import re
import tempfile
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from services.uploads import check_ext, read_with_limit

logger = logging.getLogger(__name__)
router = APIRouter()

# H4 - extension allowlists
_MIDI_EXTS  = {".mid", ".midi"}
_XML_EXTS   = {".xml", ".musicxml", ".mxl"}

# M5 - MIDI magic bytes: "MThd"
_MIDI_MAGIC = b"MThd"


def _check_midi_magic(data: bytes) -> None:
    if not data.startswith(_MIDI_MAGIC):
        raise HTTPException(status_code=422, detail="Not a valid MIDI file")


def _safe_title(raw: str) -> str:
    """M2 - strip control chars and cap length.
    HTML-escaping for XML embedding is done by music21_svc, not here,
    to avoid double-escaping (&amp;amp; etc.)."""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", raw)
    return cleaned[:200]


def _rm(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/midi2musicxml")
async def midi_to_musicxml(file: UploadFile, title: str = Query(default="")):
    """Convert a MIDI file to MusicXML for sheet music rendering."""
    try:
        check_ext(file.filename or "track.mid", _MIDI_EXTS)
        data = await read_with_limit(file)
        _check_midi_magic(data)

        from services.music21_svc import midi_bytes_to_musicxml
        safe_title = _safe_title(title)
        musicxml = await midi_bytes_to_musicxml(data, title=safe_title)

        # L2 - prevent caching of user data
        return JSONResponse({"musicxml": musicxml}, headers={"Cache-Control": "no-store"})
    except HTTPException:
        raise
    except Exception:
        logger.exception("midi_to_musicxml failed")
        raise HTTPException(status_code=500, detail="Conversion failed. Please try again.")


@router.post("/musicxml2midi")
async def musicxml_to_midi(file: UploadFile, background_tasks: BackgroundTasks):
    """Convert a MusicXML (.xml, .musicxml or .mxl) file to MIDI for playback."""
    try:
        filename = file.filename or "score.xml"
        check_ext(filename, _XML_EXTS)
        data = await read_with_limit(file)

        from services.music21_svc import musicxml_bytes_to_midi
        midi_bytes = await musicxml_bytes_to_midi(data, filename)

        tmp = tempfile.NamedTemporaryFile(suffix=".mid", delete=False)
        tmp.write(midi_bytes)
        tmp.close()
        background_tasks.add_task(_rm, tmp.name)   # H5

        return FileResponse(
            tmp.name,
            media_type="audio/midi",
            filename="score.mid",
            headers={
                "Cache-Control": "no-store",
                "Content-Disposition": 'attachment; filename="score.mid"',
            },
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("musicxml_to_midi failed")
        raise HTTPException(status_code=500, detail="Conversion failed. Please try again.")
