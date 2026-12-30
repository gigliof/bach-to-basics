"""
/export/pdf  - MusicXML to PDF via music21 + LilyPond (or Audiveris)
"""
import logging
import os

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_MUSICXML_BYTES = 10 * 1024 * 1024   # 10 MB


class ExportPdfRequest(BaseModel):
    musicxml: str
    # The app's Transpose setting: the PDF is drawn in the key it's played in
    transpose_semitones: int = Field(0, ge=-12, le=12)
    use_flats: bool = False


def _rm(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


@router.post("/pdf")
async def export_pdf(req: ExportPdfRequest, background_tasks: BackgroundTasks):
    """Convert MusicXML to PDF sheet music."""
    if len(req.musicxml.encode()) > MAX_MUSICXML_BYTES:
        raise HTTPException(status_code=413, detail="MusicXML payload too large (max 10 MB)")
    try:
        from services.music21_svc import musicxml_to_pdf
        pdf_path = await musicxml_to_pdf(req.musicxml, req.transpose_semitones, req.use_flats)
        background_tasks.add_task(_rm, pdf_path)   # H5

        return FileResponse(
            pdf_path,
            media_type="application/pdf",
            filename="sheet.pdf",
            headers={
                "Cache-Control": "no-store",
                "Content-Disposition": 'attachment; filename="sheet.pdf"',
            },
        )
    except HTTPException:
        raise
    except Exception as e:
        # Surface actionable runtime errors (e.g. missing LilyPond) to the client
        # so the user knows what to install instead of seeing a generic message.
        # NOTE: musicxml_to_pdf runs in a ProcessPoolExecutor; exceptions get
        # round-tripped through pickle, so we match by message substring rather
        # than exception type (which can be wrapped / mutated on the way back).
        logger.exception("export_pdf failed")
        msg = str(e)
        if "lilypond" in msg.lower():
            raise HTTPException(
                status_code=503,
                detail=(
                    "PDF export needs LilyPond on the backend (not bundled by default).\n\n"
                    "Quick install: brew install lilypond (macOS) or apt install lilypond "
                    "(Linux). For Docker, see the README section 'Optional: PDF export via "
                    "LilyPond'. MIDI and MusicXML export work without it."
                ),
            )
        raise HTTPException(status_code=500, detail=f"PDF export failed: {msg or 'Unknown error'}")
