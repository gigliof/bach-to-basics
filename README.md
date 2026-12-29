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

A piano practice app that runs in your browser. Open a **MIDI file**, a **MusicXML** or **ABC score**, a **PDF or photo of sheet music**, or an **audio recording**, and practise it with falling notes, the sheet music and a 3D piano with two hands playing it, all in sync. Connect a MIDI keyboard to play along, with loops, Wait mode, a speed trainer and tests that show you what to work on.

[![Bach to Basics demo](docs/demo.gif)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/demo.gif)

| Sheet music, colour by pitch                                                                                                                                               | Both views, dark theme                                                                                                                                                     | Hands, fingering and falling notes                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Sheet music with each note name in its own colour](docs/screenshot-sheet.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-sheet.jpg) | [![Sheet music above the falling notes in the dark theme](docs/screenshot-all.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-all.jpg) | [![Two hands playing the falling notes, with finger numbers](docs/screenshot-hands.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-hands.jpg) |
| **Mistakes after a test**                                                                                                                                                  | **Today's practice**                                                                                                                                                       | **Your library**                                                                                                                                                                  |
| [![Missed and wrong notes marked on the sheet music](docs/screenshot-test.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-test.jpg)    | [![A daily session planned by the app](docs/screenshot-today.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-today.jpg)                | [![The library, with the first bars of each piece](docs/screenshot-library.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-library.jpg)       |
| **Transposed, with annotations**                                                                                                                                           | **Crop a photo before reading it**                                                                                                                                         | **65 studies in five levels**                                                                                                                                                     |
| [![Transposed sheet music with annotations](docs/screenshot-annotate.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-annotate.jpg)     | [![Cropping a photo of sheet music](docs/screenshot-crop.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-crop.jpg)                     | [![The studies, by level](docs/screenshot-studies.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-studies.jpg)                                |

## What it does

- [Opens almost anything](#open-almost-anything): scores, photos of scores, MIDI, recordings
- [Shows the music three ways](#three-views), with hands on the keyboard
- [Helps you practise](#practice): loops, Wait mode, tests, YouTube videos
- [Has its own exercises](#exercises): a daily session, scales, studies, sight-reading, ear training
- [Works on the sheet music](#on-the-sheet-music): fingering, corrections, drawings
- [Plays with your piano, and exports](#sound-midi-and-export)

The song's name, at the bottom left, opens the menu to import and export. **Tools**, at the bottom right, has the rest: draw, fix notes, take a test, play with a video, show the original and Focus. **Settings** opens on the options used most, with the rest in eight groups, and the button beside it switches between light and dark.

### Open almost anything

- **MIDI** (`.mid`), **MusicXML** (`.musicxml`, `.xml`, `.mxl`) and **ABC** (`.abc`). A MIDI file gets its sheet music written in the browser, even when it was played freely. MusicXML and ABC can also be pasted as text, from the song's menu or with `Ctrl/Cmd+V` anywhere. An ABC file with several tunes asks which one to open.
- **PDF, photo or screenshot of sheet music** (`.pdf`, `.png`, `.jpg`, `.tiff`, iPhone and iPad `.heic`), read by [Audiveris](https://github.com/Audiveris/audiveris). Crop a photo to just the piece first; afterwards, the **original** can be shown next to the sheet music to spot what was misread.
- **Audio recordings** (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, `.aac`), turned into notes by [Basic Pitch](https://github.com/spotify/basic-pitch). The app then finds the beat, the metre, the key and the hands, and writes the sheet music; the cursor follows the recording as it speeds up and slows down.
- **Library**: every piece you open is kept on your device, with its fingering, annotations and practice settings. Search it, mark favourites, or sort it, by estimated level (1 to 5) too.
- **Make it easier** writes a simpler copy of a song: the melody in the right hand, a bass note or a simple chord in the left, no wide stretches and no ornaments.

> **Conversions aren't perfect.** Reading printed music, rebuilding notation from MIDI and detecting notes in audio all lose detail. Photos work best flat, sharp, well lit and in black and white; audio works best with solo piano. A **MusicXML** file gives the cleanest sheet music.

### Three views

- **Notes**: falling notes in the colour of each hand, drawn with a pen or plain, with bar numbers, beat lines and, if you like, pedal bands and an effect as they land.
- **Sheet**: sheet music with a cursor that follows playback, and optional **note names** and **chord names**.
- **Both**: the sheet music above the falling notes.

Below them, an **88-key piano** lights up what's playing and what you play; tap or drag across it to play. It's in 3D, or flat if you prefer.

**Two animated hands** play the piece on it, each finger pressing its key, following the song's fingering when it has one. The app works out their movement, so take it as a guide: the odd fast leap or hand crossing can look unnatural. They can be turned off in Settings.

Five colour themes or your own, four key colours, light or dark, and **Colour by pitch** (each note name its own colour) on the sheet alone or on the falling notes and keys too. **Focus** (F) leaves only the music, full screen.

### Practice

- **Wait mode** stops until you play the right notes, for either hand or both. It can also ask you to hold them.
- **Tests**: play the piece, or a loop, once and get a score per hand, with your best kept for each song. **Show mistakes** marks the missed, wrong, early and late notes on the sheet. **Practise bars** takes the ones that went worst step by step: the notes with no clock, slowly, faster, then at full speed with the bars around them. **Live accuracy** keeps a running score as you play along.
- **Play from memory**: learn the piece a few bars at a time while the sheet disappears, bar by bar. Hold a covered bar to look at it; one you forget comes back until you play it right.
- **Original, Medium or Easy**: switch the piece to an easier version and back in the song's menu, at the same bar, even while it plays. Medium gives the left hand one note a beat; Easy keeps a simpler tune and one bass note a bar. Each has its own sheet music, drawings and best scores.
- **Loop** any passage, with a **speed trainer** that goes a little faster on each pass.
- **Easier keys**: the song's menu also offers nearby keys, up to 3 semitones away, where far fewer notes fall on black keys. The sound, sheet music, keys and exports all follow.
- **Tempo** from 25 to 200%, **transpose** up to 6 semitones either way (the sheet music and the exports follow), **count-in**, **volume per hand**, and a **metronome** that follows the piece's time signatures and tempo changes.
- **Play with a YouTube video** of the piece, next to its sheet music. The sheet, the loop and the speed control follow the video, however freely it's played.
  - _Match automatically_: the app listens to the video once and finds each bar. This works on a computer, at `localhost` or an `https://` address. Chrome and Edge hear the tab itself; Safari and Firefox hear your speakers through the microphone.
  - _Tap the bars_: anywhere else, the iPad included, tap at the start of each bar as it plays.
- **Trills, mordents and turns** in a MusicXML or ABC score are played. Wait mode and tests ask only for the written note. Trills can start from above, as in Bach.
- **Stats**: days in a row, minutes per day, a practice calendar and your most practised songs.

### Exercises

From Pre-Grade to Grade 5. Those that open as a piece work with Wait mode, tests, the speed control and the hands.

| Tab               | What's in it                                                                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Today**         | A session of 10, 20 or 30 minutes planned from what you've been playing: a warm-up, a piece to read at sight and your current song, plus a study and ear training from 20 minutes, and a song you haven't played for a while in 30. Swap any step, or stop and carry on later the same day |
| **Scales**        | Major, the three minors, chromatic and arpeggios in every key, with the usual fingering, up to three octaves, in contrary motion too                                                                                                                                                       |
| **Chords**        | Major and minor through their inversions, solid and broken, and dominant sevenths from Grade 3                                                                                                                                                                                             |
| **Patterns**      | Twelve finger patterns in the style of Hanon, in every major and minor key                                                                                                                                                                                                                 |
| **Studies**       | 65 by Bach, Beyer, Burgmüller, Czerny, Duvernoy, Gurlitt, Heller and Lemoine, in five levels                                                                                                                                                                                               |
| **Sight-reading** | Short pieces written for each grade, as many as you like, without fingering                                                                                                                                                                                                                |
| **Note reading**  | Find a note of the treble or bass staff on the piano, in rounds of 20                                                                                                                                                                                                                      |
| **Ear**           | Intervals, chords, melodies and rhythms to play back by ear, in rounds of 10                                                                                                                                                                                                               |

### On the sheet music

- **Fingering** is worked out in the browser when the score has none, and its gaps are filled in when it has. Change any finger by tapping a note with the Pencil or right-clicking it.
- **Fix notes** when a photo or PDF was misread: change a note's pitch, accidental or length, tie it, make a triplet, move it to the other hand, delete it or add a missing one. The time and key signature can be changed too, the bar lines moved a beat earlier or later, from any bar on, and every note written half or twice as long, for a recording heard at the wrong speed. The sound, the falling notes and the exports follow, and the score can always go back to how it was imported.
- **Draw on the score** with a pen, a highlighter, music stamps (dynamics, hairpins, accents, fermata, pedal, fingers), text and shapes. Drawings follow their bar in every view and are saved with the song.
- **Apple Pencil**: hover over a note to see its name and light up its key, or tap two bars to loop them. Drawing and fixing work with the mouse too.

### Sound, MIDI and export

- **MIDI keyboards** over USB or Bluetooth, with a pedal light and automatic reconnection.
- **Five instruments** (grand piano, bright piano, electric piano, harpsichord, honky-tonk), sampled via [smplr](https://github.com/danigb/smplr), with the file's **sustain pedal**.
- **Export** to MIDI, MusicXML, PDF (needs LilyPond), MP3 or WAV. **Print** the sheet music as it is on screen, with your annotations, or save it as a PDF from the print dialog, no LilyPond needed.
- **Installable** as an app (PWA), and usable offline once loaded: MIDI, MusicXML, ABC and the exercises open without the backend.
- **Private**: your songs, edits and scores stay on your device, and nothing is collected. Files go only to the app's own backend, to be converted. YouTube is contacted only when you open a video, and what the app hears of it is dropped once its bars are found. **Back up** saves everything to a file, and **Clear all data** erases it.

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

The sheet is written in the browser. Only a file too unusual for that goes to the backend: check that it's running (`curl http://localhost:8000/health`), press **Try again**, and look at its terminal for `music21` errors. Very dense scores can need a higher `MUSIC21_TIMEOUT_S`.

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
