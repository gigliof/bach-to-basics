<p align="center">
  <a href="https://github.com/gigliof/bach-to-basics">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark-mode.png">
      <img alt="Bach to Basics" src="docs/logo.png" width="340">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/gigliof/bach-to-basics/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/gigliof/bach-to-basics/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/gigliof/bach-to-basics/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-7c3aed"></a>
  <a href="https://github.com/gigliof/bach-to-basics/issues"><img alt="Issues" src="https://img.shields.io/github/issues/gigliof/bach-to-basics"></a>
  <a href="https://ko-fi.com/gigliof"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/support-ko--fi-FF5E5B?logo=ko-fi&logoColor=white"></a>
</p>

A piano practice app that runs in your browser. Open a **MIDI file**, a **MusicXML score**, a **PDF or photo of sheet music**, or an **audio recording**, and practise it with falling notes, an 88-key piano and the sheet music, all in sync. Connect a MIDI keyboard to play along, and use the practice tools (loops, wait mode, speed trainer, Test Mode) to learn the piece.

[![Bach to Basics demo](docs/demo.gif)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/demo.gif)

| Sheet music, colour by pitch                                                                                                                                           | Both views, dark theme                                                                                                                            | Fingering and live accuracy                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Sheet music, colour by pitch](docs/screenshot-sheet.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-sheet.jpg)                  | [![Both views in the dark theme](docs/screenshot-all.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-all.jpg) | [![Falling notes with fingering and live accuracy](docs/screenshot-notes.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-notes.jpg) |
| **Transposed, with annotations**                                                                                                                                       | **Test Mode**                                                                                                                                     | **Crop a photo before reading it**                                                                                                                                      |
| [![Transposed sheet music with annotations](docs/screenshot-annotate.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-annotate.jpg) | [![Test Mode results](docs/screenshot-test.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-test.jpg)          | [![Cropping a photo of sheet music](docs/screenshot-crop.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-crop.jpg)                  |

## Features

### Open almost anything

- **MIDI** (`.mid`), **MusicXML** (`.musicxml`, `.xml`, `.mxl`) and **ABC** (`.abc`). ABC and MusicXML text can be pasted too: **Paste ABC or MusicXML** in the song's menu, or `Ctrl/Cmd+V` anywhere in the app. A file with several ABC tunes asks which one to open.
- **PDF, photo or screenshot of sheet music** (`.pdf`, `.png`, `.jpg`, `.tiff`, iPhone / iPad `.heic`), read by [Audiveris](https://github.com/Audiveris/audiveris). Before a photo is read you can crop it to just the piece, and on the iPad you can take one with the camera. Afterwards the **original** can be shown next to the sheet music, to spot what the reading got wrong.
- **Audio recordings** (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, `.aac`), turned into notes by [Basic Pitch](https://github.com/spotify/basic-pitch).
- Drag and drop anywhere, or choose the song's name in the bottom bar; or open the demo piece from the start screen.
- **Library**: every piece you import is kept on your device, with its fingering edits, annotations and practice settings (key, tempo, loop). Each card shows the first bars of the sheet music and an estimated level from 1 to 5. Search, sort (by level too), favourites, rename and delete; **Make it easier** turns a song into a simpler copy (the melody in the right hand, a bass note or a simple chord on the beat or the bar in the left, no wide stretches, no ornaments) and shows the level it will have; the start screen offers the songs you practised last, and importing a piece that's already there opens your copy.

> **Conversions aren't perfect.** Reading printed music (OMR), rebuilding notation from MIDI and detecting notes in audio all lose detail. Photos work best flat, sharp, well lit and in black and white; audio works best with solo piano. A **MusicXML** file gives the cleanest sheet music.

### Three views

- **Notes**: falling notes in hand colours, with measure numbers, beat lines, pedal bands and hit effects.
- **Sheet**: sheet music with a cursor that follows playback, optional **note names** on the noteheads and **chord names** above the staff.
- **Both**: the sheet music above the falling notes.

The **88-key piano** below them lights up what's playing and what you play; tap or drag across it to play. In 3D by default, or flat (Settings > Keyboard > Style). **Splash on the keys**, in the same place, adds a burst of light around each key struck (off by default).

**Hands on the keyboard** (on by default, in Settings) shows two animated 3D hands playing the piece, each finger pressing its key, with the finger numbers above them if you like. The whole keyboard stays in view; on a phone it comes closer and follows the hands. They follow the song's fingering when it has one. The movement is worked out by the app, so take it as a guide: the odd fast leap or hand crossing can look unnatural.

[![Two animated hands playing the piece on the piano](docs/screenshot-hands.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-hands.jpg)

Light and dark themes, five colour themes (or your own), and **Colour by pitch** (each note name its own colour) on the sheet, or on the falling notes and keys too. **Focus mode** (F) hides everything but the music, full screen.

### Practice

- **Wait mode**: stops until you play the right notes, for either or both hands; optionally only counts notes you hold.
- **Test Mode**: play the piece (or a loop) once and get a score with correct, missed and wrong notes per hand, and your best score per song. **Show mistakes** marks them on the sheet (missed, wrong, early and late notes) and loops the bars that went worst. **Live accuracy** shows a running score while you play along.
- **A/B loop** and a **speed trainer** that speeds up on each pass.
- **Play along with a YouTube video** of the piece, next to the sheet music: paste its link and the app listens to it once and finds each bar by itself (on a computer, at `localhost` or an `https://` address: Chrome and Edge hear the tab itself, Safari and Firefox hear your speakers through the microphone), or tap at the start of each bar as it plays. From then on the sheet, the loop and the speed control go with the video, however freely it's played. The on-screen keyboard makes room for the sheet while a video is open.
- **Trills, mordents and turns** written in a MusicXML or ABC score are played, and light up their keys. Wait mode and Test Mode ask only for the written note, and don't count the others as wrong. **Settings > Trills from above** starts trills on the upper note, as in Bach.
- **Count-in**, **metronome** (follows the piece's time signatures and tempo changes), **tempo** 25-200%, **transpose** ±6 semitones (the sheet music and every export follow the new key), **volume per hand**.
- **Exercises**, from Pre-Grade to Grade 5. Those that open as a piece work with Wait mode, Test Mode, the speed control and the hands, and their cards show your best score. They open in the Sheet view; pick another and they keep it, apart from your songs:
  - **Today**: a daily session of 10, 20 or 30 minutes, planned from what you've been playing: a warm-up from your grade, a study, a piece to read at sight, some ear training, the song you're working on and, in 30 minutes, one you haven't played for a while (10 minutes are only the warm-up, the reading and your song). A study comes back until you've practised it on five days, then another takes its place. Swap any step, stop halfway and carry on later the same day.
  - **Scales**: major, the three minors, chromatic and arpeggios in every key, with the usual fingering, up to three octaves; right hand, left hand, both, or contrary motion.
  - **Chords**: major and minor chords through their inversions, solid and broken, and dominant sevenths from Grade 3.
  - **Patterns**: twelve finger patterns in the style of Hanon, in every major and minor key, up and down one or two octaves; six stay over five notes, six open the hand to a sixth.
  - **Studies**: 65 by Bach, Beyer, Burgmüller, Czerny, Duvernoy, Gurlitt, Heller and Lemoine, in five levels, from Czerny's first recreations to _The Art of Finger Dexterity_. They come with the app and open without the server.
  - **Sight-reading**: short pieces written for each grade, as many as you like, for one hand or both; no fingering is given. It always offers one you haven't seen, also after a Test, and keeps those you've played below.
  - **Note reading**: a note on the treble or bass staff to find on the piano (or on the screen), in rounds of 20; missed notes come back, and your best round is kept.
  - **Ear**: intervals, chords, melodies and rhythms to play back by ear on the piano (or on the screen), in rounds of 10. Listen as often as you like; a rhythm is written out after your first try, with each of your notes marked in time, early or late.
- **Stats**: days in a row, minutes per day, a practice calendar and your most practised songs. Time counts while a song plays and while you play with it paused, and stays on your device.
- **Fingering**: generated when the score has none, kept when it has, with the gaps filled in. It's worked out in the browser for the whole piece, chords included; a number is in the colour of the hand that plays it, which can be the other one when a chord is too wide. Fingers show on the keys ahead of time and on the falling notes. Change any finger by tapping a note with the Pencil or right-clicking it, and revert your edits.

### Sheet music on the iPad

- **Apple Pencil**: hover a note to see its name and light up its key, tap it to set its finger, tap two bars to loop them.
- **Fix the score** (**Tools > Fix notes**): when a photo or a PDF was misread, tap a note and change its pitch, accidental or length, tie it, make a triplet, give it to the other hand or delete it. Add the ones that are missing: in place of a rest, in a chord or between two notes. Change the time or key signature, of the whole song or from a bar on. The bar always adds up, and the sound, the falling notes and every export follow. Undo and redo, or put the whole score back as it was imported.
- **Annotations** (**Tools > Draw on the score**): pen and highlighter, music stamps (dynamics, hairpins, accents, fermata, pedal, fingers), text, and shapes. They follow their bar in every view and are saved with the song. Works with the mouse too.

### Sound, MIDI and export

- **Five instruments** (grand piano, bright piano, electric piano, harpsichord, honky-tonk), sampled via [smplr](https://github.com/danigb/smplr). The file's **sustain pedal** is played as on a piano.
- **MIDI keyboards** over USB or Bluetooth, with a pedal light and automatic reconnection.
- **Export** to MIDI, MusicXML, PDF (needs LilyPond), MP3 or WAV (played with the instrument you chose, at the same level whatever the instrument). **Print** the sheet music as it is on screen, with your annotations, or save it as a PDF from the print dialog, no LilyPond needed.
- **Installable** as an app (PWA) and usable offline once loaded: MusicXML and ABC open and play without the backend too. **Clear all data** erases everything the app keeps on the device.
- **Private**: your songs, edits and scores stay on your device. Files are only sent to the app's own backend to be converted, and nothing is collected. YouTube is contacted only when you open a video, and what the app hears of it stays in memory until its bars are found.

## Getting started

### Docker (easiest)

```bash
docker compose up
open http://localhost:5173
```

Stop with `Ctrl+C`. To require an API key, copy `.env.example` to `.env` and set `BACKEND_API_KEY`.

### Native (for development)

Needs **Node.js 22+** with **pnpm**, and **Python 3.11 or 3.12**.

```bash
pnpm install
pnpm backend:setup      # creates backend/.venv with the core dependencies
pnpm dev                # frontend on :5173, backend on :8000, with hot reload
```

### iPad or another device on your network

```bash
pnpm preview:lan        # production build, lighter; best for practising
pnpm dev:lan            # the dev server instead, with hot reload
```

Open `http://<your-computer's-IP>:5173` on the other device (on macOS, `ipconfig getifaddr en0` prints the IP). The backend stays private to your computer.

Safari and Chrome on iPad don't support Web MIDI. For a MIDI keyboard on the iPad, open the app in **MIDIWeb Browser** or **Web MIDI Browser** (App Store) and pair the piano from there.

### Optional extras

The app works without these; each one only enables its own feature. Restart the backend after installing.

| Feature              | Needs                                                                       | How                                                                                                                                                                                     |
| -------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF and photo import | [Audiveris](https://github.com/Audiveris/audiveris/releases) + Java 17+     | macOS: install the `.dmg` (found in `/Applications`). Linux: install the `.deb` (`audiveris` on `PATH`). Docker: `WITH_AUDIVERIS=true` in `.env`                                        |
| PDF export           | [LilyPond](https://lilypond.org/)                                           | macOS `brew install lilypond`, Linux `sudo apt install lilypond`, Docker: `WITH_LILYPOND=true` in `.env`                                                                                |
| Audio import         | [Basic Pitch](https://github.com/spotify/basic-pitch) (TensorFlow, ~500 MB) | `pip install -r backend/requirements-transcribe.txt` in the backend venv. On macOS it needs Python **3.11** exactly. Docker: `WITH_TRANSCRIBE=true` and `PYTHON_VERSION=3.11` in `.env` |

## Browser support

Any modern browser runs the app. A **MIDI keyboard** needs Web MIDI: Chrome, Edge, Brave or Arc on a computer, or MIDIWeb / Web MIDI Browser on the iPad. Safari and Firefox don't support it; the on-screen piano still works there.

## Hosting it publicly

Web MIDI needs **HTTPS** outside `localhost`. Before exposing the backend, set:

- **`BACKEND_API_KEY`**: a long random value; requests must send `X-API-Key`.
- **`REQUIRE_AUTH=1`**: refuse to start without that key.
- **`ALLOWED_ORIGINS`**: your exact frontend URL, not `*`.

Otherwise the expensive endpoints (OMR, audio transcription, PDF rendering) are open to anyone.

All backend settings are environment variables (copy `.env.example` to `.env`):

| Variable                   | Default                 | What it does                                              |
| -------------------------- | ----------------------- | --------------------------------------------------------- |
| `ALLOWED_ORIGINS`          | `http://localhost:5173` | Allowed CORS origins, comma-separated                     |
| `BACKEND_API_KEY`          | _(unset = open)_        | Require `X-API-Key: <value>` on every request             |
| `REQUIRE_AUTH`             | _(unset)_               | `1` refuses to start without `BACKEND_API_KEY`            |
| `RATE_LIMIT_PER_MIN`       | `60`                    | Requests per IP per minute (`0` disables)                 |
| `HEAVY_RATE_LIMIT_PER_MIN` | `10`                    | Same, for the expensive `/omr/` and `/youtube/` endpoints |
| `TRUSTED_PROXY_IPS`        | _(unset)_               | Reverse proxies whose `X-Forwarded-For` is trusted        |
| `MUSIC21_TIMEOUT_S`        | `60`                    | Time limit for MIDI ⇄ MusicXML conversion                 |
| `AUDIVERIS_TIMEOUT_S`      | `120`                   | Time limit for reading a PDF or photo                     |

## Troubleshooting

<details>
<summary><strong>No sheet music after opening a MIDI file</strong></summary>

The sheet is made on the backend. Check that it's running (`curl http://localhost:8000/health`) and look at its terminal for `music21` errors. Very dense scores can need a higher `MUSIC21_TIMEOUT_S`.

</details>

<details>
<summary><strong>No sound</strong></summary>

The first click or tap starts the audio. If it stays silent, look in the browser console for errors loading samples from `smpldsnds.github.io` or `gleitz.github.io`; some networks block them.

</details>

<details>
<summary><strong>"OMR engine is not available"</strong></summary>

Audiveris isn't installed where the backend looks (`/Applications/Audiveris.app`, `audiveris` on `PATH`, or `backend/bin/audiveris.jar`), or Java 17+ is missing. See [Optional extras](#optional-extras).

</details>

<details>
<summary><strong>Docker build fails on the frontend</strong></summary>

The frontend image builds from the repository root so it can read `pnpm-workspace.yaml` and `shared/`. If you moved those, update `build.context` in `docker-compose.yml`.

</details>

## How it's built

| Layer          | Technology                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------- |
| Frontend       | React 19, TypeScript, Vite, Tailwind CSS, Zustand                                           |
| Rendering      | PixiJS 8 (falling notes, flat piano), three.js (3D piano and hands), alphaTab (sheet music) |
| Audio and MIDI | Tone.js, smplr, Web Audio, WebMidi.js                                                       |
| Backend        | FastAPI, music21, Audiveris (optional)                                                      |

```
frontend/src/   components (FallingNotes, PianoKeyboard, SheetMusic, Transport),
                engine (sync, audio), hands (planning the hands' movement), store,
                utils, views, workers
backend/        routers (omr, transcribe, export, youtube) and services
shared/         TypeScript types used by both
```

## Contributing

Bug reports, ideas and pull requests are welcome: open an [issue](https://github.com/gigliof/bach-to-basics/issues), and see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [NOTICE](NOTICE). The studies are public domain scores from [PDMX](https://doi.org/10.5281/zenodo.15571083) (CC BY 4.0), by way of the [Keyframe Library](https://github.com/NobiDevs/keyframe-library). alphaTab is MPL-2.0 (fine as long as its own files aren't modified), and Audiveris is AGPL-3.0 and not bundled: you install it separately.
