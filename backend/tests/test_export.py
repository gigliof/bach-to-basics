"""/export/musicxml and the transposition shared with /export/pdf (music21)."""
import re

import pytest

from services.music21_svc import transposed_key_fifths
from tests.conftest import midi_pitches, note_xml, score_xml

C_SCALE = score_xml(
    "".join(note_xml(s, 4) for s in "CDEF"),
    "".join(note_xml(s, 4) for s in "GAB") + note_xml("C", 5),
)
C_PITCHES = [60, 62, 64, 65, 67, 69, 71, 72]


def in_key(xml: str, fifths: int) -> str:
    return xml.replace("<fifths>0</fifths>", f"<fifths>{fifths}</fifths>")


def transpose(client, xml: str, semitones: int, use_flats: bool = False):
    return client.post(
        "/export/musicxml",
        json={"musicxml": xml, "transpose_semitones": semitones, "use_flats": use_flats},
    )


def pitches_of(client, xml: str) -> list[int]:
    r = client.post("/transcribe/musicxml2midi", files={"file": ("t.musicxml", xml.encode())})
    assert r.status_code == 200, r.text
    return midi_pitches(r.content)


def spelled(xml: str) -> list[str]:
    """Each note as step + alter + octave, e.g. 'F#4', 'Bb3'."""
    out = []
    for m in re.finditer(r"<pitch>(.*?)</pitch>", xml, re.S):
        p = m.group(1)
        step = re.search(r"<step>(\w)</step>", p).group(1)
        alter = re.search(r"<alter>(-?\d+)</alter>", p)
        acc = {"1": "#", "-1": "b", "2": "##", "-2": "bb"}.get(alter.group(1), "") if alter else ""
        out.append(step + acc + re.search(r"<octave>(\d)</octave>", p).group(1))
    return out


@pytest.mark.parametrize(
    "fifths,semitones,use_flats,expected",
    [
        (0, 2, False, 2),  # C -> D
        (1, 2, False, 3),  # G -> A
        (0, -1, False, 5),  # C -> B (5 sharps, not 7 flats)
        (0, 1, False, -5),  # C -> Db (5 flats, not 7 sharps)
        (0, 6, False, 6),  # C -> F#
        (0, 6, True, -6),  # C -> Gb
        (-3, 12, False, -3),  # an octave keeps the key
        (2, 0, False, 2),
    ],
)
def test_transposed_key_fifths(fifths, semitones, use_flats, expected):
    assert transposed_key_fifths(fifths, semitones, use_flats) == expected


def test_musicxml_is_transposed_up(client):
    r = transpose(client, C_SCALE, 2)
    assert r.status_code == 200, r.text
    assert "<fifths>2</fifths>" in r.text
    assert pitches_of(client, r.text) == [p + 2 for p in C_PITCHES]
    assert spelled(r.text)[:4] == ["D4", "E4", "F#4", "G4"]


def test_musicxml_is_transposed_down_with_the_fewest_accidentals(client):
    r = transpose(client, C_SCALE, -1)
    assert r.status_code == 200, r.text
    assert "<fifths>5</fifths>" in r.text  # B major, not C-flat major
    assert pitches_of(client, r.text) == [p - 1 for p in C_PITCHES]
    assert spelled(r.text)[0] == "B3"


def test_notes_are_spelled_for_the_new_key(client):
    # G major with an F#: up a tone it's A major, so the F# becomes G#, not Ab
    xml = in_key(score_xml(note_xml("G", 4) + note_xml("F", 4, 1) + note_xml("G", 4)), 1)
    r = transpose(client, xml, 2)
    assert r.status_code == 200, r.text
    assert "<fifths>3</fifths>" in r.text
    assert spelled(r.text) == ["A4", "G#4", "A4"]


def test_tritone_follows_the_flats_setting(client):
    sharp = transpose(client, C_SCALE, 6, use_flats=False).text
    flat = transpose(client, C_SCALE, 6, use_flats=True).text
    assert "<fifths>6</fifths>" in sharp and spelled(sharp)[0] == "F#4"
    assert "<fifths>-6</fifths>" in flat and spelled(flat)[0] == "Gb4"


@pytest.mark.parametrize("semitones", [13, -13])
def test_transposition_out_of_range_is_rejected(client, semitones):
    assert transpose(client, C_SCALE, semitones).status_code == 422
    r = client.post(
        "/export/pdf", json={"musicxml": C_SCALE, "transpose_semitones": semitones}
    )
    assert r.status_code == 422


def test_musicxml_size_cap(client):
    big = C_SCALE + " " * (10 * 1024 * 1024)
    assert transpose(client, big, 2).status_code == 413


def test_malformed_musicxml_is_a_clean_500(client):
    r = transpose(client, "<score-partwise><oops", 2)
    assert r.status_code == 500
    assert "MusicXML export failed" in r.json()["detail"]
