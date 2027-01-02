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

| Sheet music, colour by pitch                                                                                                                                               | Score and falling notes                                                                                                                                                    | Hands, fingering and falling notes                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Sheet music with each note name in its own colour](docs/screenshot-sheet.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-sheet.jpg) | [![Sheet music above the falling notes in the dark theme](docs/screenshot-all.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-all.jpg) | [![Two hands playing the falling notes, with finger numbers](docs/screenshot-hands.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-hands.jpg) |
| **Mistakes after a test**                                                                                                                                                  | **Today's practice**                                                                                                                                                       | **Your library**                                                                                                                                                                  |
| [![Missed and wrong notes marked on the sheet music](docs/screenshot-test.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-test.jpg)    | [![A daily session planned by the app](docs/screenshot-today.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-today.jpg)                | [![The library, with the first bars of each piece](docs/screenshot-library.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-library.jpg)       |
| **Transposed, with annotations**                                                                                                                                           | **Crop a photo before reading it**                                                                                                                                         | **65 studies in five levels**                                                                                                                                                     |
| [![Transposed sheet music with annotations](docs/screenshot-annotate.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-annotate.jpg)     | [![Cropping a photo of sheet music](docs/screenshot-crop.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-crop.jpg)                     | [![The studies, by level](docs/screenshot-studies.jpg)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-studies.jpg)                                |

## Three ways to use it

It's the same app each time: the same views, practice tools, exercises and exports. What changes is what you install, and whether it can read a PDF or a photo.

|                                | [Online](https://gigliof.github.io/bach-to-basics/) | [Docker](#docker)                             | [From the code](#from-the-code)                       |
| ------------------------------ | --------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------- |
| **Best for**                   | Starting now, on a computer, tablet or phone        | Reading PDFs and photos, on your own computer | Changing the app, or reading PDFs and photos on a Mac |
| **To install**                 | Nothing                                             | Docker                                        | Node.js, pnpm and Python                              |
| **MIDI, MusicXML, ABC, audio** | Yes                                                 | Yes                                           | Yes                                                   |
| **PDF and photos**             | No                                                  | Yes, with [Audiveris](#pdf-and-photo-import)  | Yes, with [Audiveris](#pdf-and-photo-import)          |
| **Unusual MIDI or MusicXML**   | A few open only in part                             | The app's server helps with them              | The app's server helps with them                      |
| **Updates**                    | By itself; the app says when there is one           | When you download the new version             | When you download the new version                     |

Your songs stay in the browser you use, whichever way you choose, so each address has its own library. To take yours from one to another, use **Back up** and **Restore** in Settings.

## What it does

### Open almost anything

- **MIDI**, **MusicXML** and **ABC** files, or MusicXML and ABC pasted as text. A MIDI file gets its sheet music written for it, even when it was played freely.
- **PDFs, photos and screenshots of sheet music**, read by [Audiveris](https://github.com/Audiveris/audiveris) (not online, see above). Crop a photo first, and compare the result with the original.
- **Audio recordings** (MP3, WAV, M4A, OGG, FLAC, AAC), turned into notes on your device with [Basic Pitch](https://github.com/spotify/basic-pitch)'s model. The app finds the beat, the key and the hands, and writes the sheet music.
- **Library**: every piece you open is kept, with its fingering, drawings and practice settings.

> **Conversions aren't perfect.** Photos work best flat, sharp and well lit; audio works best with solo piano. A **MusicXML** file gives the cleanest sheet music.

### Three views

- **Notes** (falling notes), **Sheet** (sheet music with a cursor, and optional note and chord names) or **Both**. The sheet scrolls or turns its pages, and the piano's left pedal can turn them too.
- An **88-key piano**, in 3D or flat, lights up what's playing and what you play. **Two animated hands** play the piece on it: a guide, as the odd fast leap can look unnatural.
- Light or dark, five colour themes or your own, and **Colour by pitch**. **Focus** (F) leaves only the music, full screen.

### Practice

- **Wait mode** stops until you play the right notes, for either hand or both. Without MIDI, the microphone can listen to any piano.
- **Tests** score each hand, mark your mistakes on the sheet, and take the hardest bars from slow to full speed.
- **Your takes**: the last time you played along is held for you. Listen to it over what's written, keep it, and compare it with an older one bar by bar (MIDI piano or on-screen keys).
- **Play from memory**: the sheet disappears bar by bar as you learn it.
- **Easier versions** and **easier keys**, with fewer black keys, for any piece.
- **Loop**, **speed trainer**, tempo from 25 to 200%, transpose, count-in and metronome.
- **Play with a YouTube video**: the sheet follows it. On a computer the app can match the bars by listening; elsewhere, tap the start of each bar.
- **Stats**: days in a row, minutes per day and your most practised songs.

### Exercises

From Pre-Grade to Grade 5:

- **Today**: a session of 10, 20 or 30 minutes, planned from what you've been playing.
- **Course**: six units for each grade, each with a scale, a pattern or chords, something to read, ear training and a study. A Test passes a step, or tick it yourself.
- **Scales**, arpeggios, **chords** and Hanon-style **patterns**, in every key, with fingering.
- **65 studies** by Bach, Beyer, Burgmüller, Czerny, Duvernoy, Gurlitt, Heller and Lemoine, in five levels.
- **Sight-reading** pieces, as many as you like, **note reading** and **ear** training.

### On the sheet music

- **Fingering** is worked out when the score has none. Tap a note with the Pencil, or right-click it, to change a finger.
- **Fix notes** that were misread, one or several at once: pitch, length, ties, triplets, hand, time and key signature, bar lines. On the falling notes, choose which hand plays them. The sound and the exports follow, and you can always go back to the original.
- **Draw on the score** with a pen, a highlighter, music stamps, text and shapes, with the mouse or the Apple Pencil.

### Sound, MIDI and export

- **MIDI keyboards** over USB or Bluetooth, and five sampled instruments, with the sustain pedal. Your piano can also play the app's notes with its own sound.
- **Export** to MIDI, MusicXML, PDF, MP3 or WAV, or **print** the sheet with your drawings.
- **Installable** as an app, usable offline once loaded, and laid out for phones too.
- **Private**: your songs and scores stay on your device, and nothing is collected. What the microphone hears is never stored or sent. Files leave the browser only to be converted by your own copy of the app's server; online there isn't one. The piano sounds come from `github.io` the first time, and YouTube is contacted only when you open a video. **Clear all data** erases everything.

## Getting started

### Online

Open **[gigliof.github.io/bach-to-basics](https://gigliof.github.io/bach-to-basics/)**. To keep it as an app, install it from the browser's menu, or with **Share > Add to Home Screen** on the iPad or iPhone.

### Docker

```bash
git clone https://github.com/gigliof/bach-to-basics.git
cd bach-to-basics
docker compose up
```

Then open http://localhost:5173. Stop with `Ctrl+C`.

### From the code

Needs **Node.js 22+** with **pnpm**, and **Python 3.11 or 3.12**.

```bash
git clone https://github.com/gigliof/bach-to-basics.git
cd bach-to-basics
pnpm install
pnpm backend:setup      # creates backend/.venv with the core dependencies
pnpm dev                # app on :5173, server on :8000, with hot reload
```

To open your copy on an iPad or another device on your network, run `pnpm preview:lan` (or `pnpm dev:lan`, with hot reload) and go to `http://<your-computer's-IP>:5173` there. On macOS, `ipconfig getifaddr en0` prints the IP.

### PDF and photo import

Needs [Audiveris](https://github.com/Audiveris/audiveris/releases), which isn't included. Restart the server after installing it.

- **Docker**: put `WITH_AUDIVERIS=true` in `.env` and run `docker compose up --build`. For Intel and AMD processors; on a Mac with Apple silicon, run the app from the code instead.
- **macOS**: install the `.dmg` (found in `/Applications`).
- **Linux**: install the `.deb` (`audiveris` on `PATH`).

The older `audiveris.jar`, placed in `backend/bin/`, works too, with Java 17+.

## Browser support

Any modern browser runs the app. A **MIDI keyboard** needs Web MIDI: Chrome, Edge, Brave or Arc on a computer. Safari and Firefox don't support it, nor does any usual browser on the iPad or iPhone: there, open the app in **MIDIWeb Browser** or **Web MIDI Browser** (App Store) and pair the piano from it.

## Hosting your own copy publicly

Web MIDI needs **HTTPS** outside `localhost`. The app has no sign-in, so anyone who can open it can use your server to read PDFs and photos. Put it behind a reverse proxy that asks for a password, and set:

- **`ALLOWED_ORIGINS`**: your exact frontend URL, not `*`.
- **`BACKEND_API_KEY`**, if the backend can be reached on its own: a long random value. The app doesn't send it, so have your proxy add it as `X-API-Key` to `/api/` requests.
- **`REQUIRE_AUTH=1`**, with that key: refuse to start without it.

All backend settings are environment variables (copy `.env.example` to `.env`):

| Variable                   | Default                 | What it does                                                     |
| -------------------------- | ----------------------- | ---------------------------------------------------------------- |
| `ALLOWED_ORIGINS`          | `http://localhost:5173` | Allowed CORS origins, comma-separated                            |
| `BACKEND_API_KEY`          | _(unset = open)_        | Require `X-API-Key: <value>` on every request                    |
| `REQUIRE_AUTH`             | _(unset)_               | `1` refuses to start without `BACKEND_API_KEY`                   |
| `RATE_LIMIT_PER_MIN`       | `60`                    | Requests per IP per minute (`0` disables)                        |
| `HEAVY_RATE_LIMIT_PER_MIN` | `10`                    | Same, for the expensive `/omr/` endpoints                        |
| `TRUSTED_PROXY_IPS`        | _(unset)_               | Reverse proxies whose `X-Forwarded-For` is trusted (Docker: `*`) |
| `MUSIC21_TIMEOUT_S`        | `60`                    | Time limit for MIDI ⇄ MusicXML conversion                        |
| `AUDIVERIS_TIMEOUT_S`      | `120`                   | Time limit for reading a PDF or photo                            |

## Troubleshooting

<details>
<summary><strong>No sheet music after opening a MIDI file</strong></summary>

The sheet is written in the browser. Only a file too unusual for that needs the backend. Online there isn't one: run the app on your computer. There, check that it's running (`curl http://localhost:8000/health`), press **Try again**, and look at its terminal for `music21` errors. Very dense scores can need a higher `MUSIC21_TIMEOUT_S`.

</details>

<details>
<summary><strong>No sound</strong></summary>

The first click or tap starts the audio. If it stays silent, look in the browser console for errors loading samples from `smpldsnds.github.io` or `gleitz.github.io`; some networks block them.

</details>

<details>
<summary><strong>"OMR engine is not available"</strong></summary>

Audiveris isn't installed where the backend looks (`/Applications/Audiveris.app`, `audiveris` on `PATH`, or `backend/bin/audiveris.jar`), or Java 17+ is missing. See [PDF and photo import](#pdf-and-photo-import).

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
backend/        routers (omr, transcribe) and services
shared/         TypeScript types used by both
```

## Contributing

Bug reports, ideas and pull requests are welcome: open an [issue](https://github.com/gigliof/bach-to-basics/issues), and see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [NOTICE](NOTICE). The studies are public domain scores from [PDMX](https://doi.org/10.5281/zenodo.15571083) (CC BY 4.0), by way of the [Keyframe Library](https://github.com/NobiDevs/keyframe-library). alphaTab is MPL-2.0 (fine as long as its own files aren't modified), and Audiveris is AGPL-3.0 and not bundled: you install it separately.
