"""Photo / scan import: /omr/image2midi checks the file, then runs OMR + MIDI."""
import base64

import pytest

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32


@pytest.fixture
def fake_omr(monkeypatch):
    """Replace Audiveris + music21 with a stub that records what it was given."""
    seen = {}

    async def fake(data: bytes, suffix: str = ".pdf"):
        seen["data"] = data
        seen["suffix"] = suffix
        return "<score-partwise/>", b"MThd-fake"

    import services.audiveris as audiveris

    monkeypatch.setattr(audiveris, "pdf_to_musicxml_and_midi", fake)
    return seen


@pytest.mark.parametrize(
    "name,data,suffix",
    [("photo.jpg", JPEG, ".jpg"), ("Scan.JPEG", JPEG, ".jpeg"), ("page.png", PNG, ".png")],
)
def test_image_returns_musicxml_and_midi(client, fake_omr, name, data, suffix):
    res = client.post("/omr/image2midi", files={"file": (name, data)})
    assert res.status_code == 200
    body = res.json()
    assert body["musicxml"] == "<score-partwise/>"
    assert base64.b64decode(body["midi_b64"]) == b"MThd-fake"
    assert fake_omr == {"data": data, "suffix": suffix}


def test_image_rejects_other_file_types(client, fake_omr):
    res = client.post("/omr/image2midi", files={"file": ("score.pdf", b"%PDF-1.7")})
    assert res.status_code == 422
    assert fake_omr == {}


def test_image_rejects_a_file_that_is_not_what_its_name_says(client, fake_omr):
    res = client.post("/omr/image2midi", files={"file": ("photo.jpg", PNG)})
    assert res.status_code == 422
    assert "JPEG" in res.json()["detail"]
    assert fake_omr == {}


def test_image_passes_on_audiveris_messages(client, monkeypatch):
    async def failing(data: bytes, suffix: str = ".pdf"):
        raise RuntimeError("Audiveris is not installed")

    import services.audiveris as audiveris

    monkeypatch.setattr(audiveris, "pdf_to_musicxml_and_midi", failing)
    res = client.post("/omr/image2midi", files={"file": ("photo.png", PNG)})
    assert res.status_code == 422
    assert res.json()["detail"] == "Audiveris is not installed"


# ── Preparing images and repairing Audiveris output ──────────────────────────

import io

from PIL import Image

from services.audiveris import repair_divisions
from services.image_prep import prepare_scan_image


def _png(img: Image.Image) -> bytes:
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def test_a_small_transparent_screenshot_becomes_a_large_white_greyscale_page():
    shot = Image.new("RGBA", (500, 200), (0, 0, 0, 0))
    shot.putpixel((10, 10), (0, 0, 0, 255))
    out = Image.open(io.BytesIO(prepare_scan_image(_png(shot))))
    assert out.mode == "L"
    assert out.size == (1500, 600)  # enlarged, but never more than 3x
    assert out.getpixel((1000, 500)) == 255  # transparency is white paper


def test_a_large_image_keeps_its_size():
    page = Image.new("RGB", (2400, 3200), "white")
    assert Image.open(io.BytesIO(prepare_scan_image(_png(page)))).size == (2400, 3200)


def test_a_sideways_photo_is_turned_upright():
    photo = Image.new("RGB", (3000, 2000), "white")
    exif = photo.getexif()
    exif[0x0112] = 6  # stored sideways: rotate 90 degrees clockwise to view
    buf = io.BytesIO()
    photo.save(buf, format="JPEG", exif=exif)
    assert Image.open(io.BytesIO(prepare_scan_image(buf.getvalue()))).size == (2000, 3000)


def test_bytes_that_are_not_an_image_are_refused():
    with pytest.raises(ValueError):
        prepare_scan_image(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)


_ZERO = """<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">
<attributes><divisions>0</divisions></attributes>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>half</type></note>
<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>half</type></note>
<backup><duration>1</duration></backup>
<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><type>half</type><dot/></note>
<note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><type>half</type></note>
</measure></part></score-partwise>"""


def test_zero_divisions_are_recovered_from_the_notes():
    fixed = repair_divisions(_ZERO)
    assert "<divisions>1</divisions>" in fixed
    # half notes were "1" in units of half a quarter: now 2 quarters each
    assert fixed.count("<duration>2</duration>") >= 3

    import music21

    score = music21.converter.parseData(fixed, format="musicxml")
    lengths = [n.quarterLength for n in score.recurse().notes]
    assert lengths[0] == 2


def test_good_musicxml_is_left_alone():
    good = _ZERO.replace("<divisions>0</divisions>", "<divisions>480</divisions>")
    assert repair_divisions(good) is good


def test_music_too_broken_to_play_gives_a_clear_message(client, monkeypatch):
    import services.audiveris as audiveris
    import services.music21_svc as m21

    monkeypatch.setattr(audiveris, "_run_audiveris", lambda data, suffix: "<broken/>")

    async def boom(*_args):
        raise RuntimeError("ZeroDivisionError: float division by zero")

    monkeypatch.setattr(m21, "musicxml_bytes_to_midi", boom)
    res = client.post("/omr/image2midi", files={"file": ("shot.png", PNG)})
    assert res.status_code == 422
    assert "No sheet music could be read" in res.json()["detail"]


def test_an_excerpt_cut_inside_a_repeat_still_plays():
    from services.music21_svc import _xml_to_midi

    head = _ZERO.split('<part id="P1">')[0]
    excerpt = head + """<part id="P1">
<measure number="1"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>A</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
</measure>
<measure number="2">
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
</measure></part></score-partwise>"""
    midi = _xml_to_midi(excerpt.encode(), "score.xml")

    import music21

    played = [n.pitch.midi for n in music21.converter.parseData(midi, format="midi").recurse().notes]
    assert played == [81, 74, 67]  # once through, no repeat


# ── Keeping Audiveris in bounds ──────────────────────────────────────────────

def test_too_many_readings_at_once_are_turned_away(client, monkeypatch):
    import services.audiveris as audiveris

    monkeypatch.setattr(audiveris, "_readings", audiveris._MAX_READINGS)
    res = client.post("/omr/image2midi", files={"file": ("photo.png", PNG)})
    assert res.status_code == 422
    assert "busy" in res.json()["detail"]


def test_a_finished_reading_makes_room_for_the_next(client, monkeypatch):
    import services.audiveris as audiveris

    monkeypatch.setattr(audiveris, "_run_audiveris", lambda data, suffix: "<x/>")
    for _ in range(audiveris._MAX_READINGS + 2):
        assert client.post("/omr/image", files={"file": ("photo.png", PNG)}).status_code == 200
    assert audiveris._readings == 0


def test_a_reading_that_takes_too_long_is_killed_with_what_it_started(tmp_path):
    import os
    import subprocess
    import time

    from services.audiveris import _run_with_timeout

    child = tmp_path / "child"
    with pytest.raises(subprocess.TimeoutExpired):
        _run_with_timeout(["sh", "-c", f"sleep 60 & echo $! > {child}; wait"], 0.5)
    time.sleep(0.3)
    with pytest.raises(ProcessLookupError):
        os.kill(int(child.read_text()), 0)
