# Security Policy

## Scope

Bach to Basics handles no user accounts, no personal data, and no financial information. It is a local music practice tool - the main attack surface is **file processing** (MIDI, MusicXML, PDF uploads) and the **FastAPI backend** when self-hosted.

## Threat model

Bach to Basics is designed primarily for **personal self-hosting** - running on `localhost` or your home network for solo practice. Anything beyond that is a "you opted in" scenario that requires extra configuration (see the README's "Hosting your own copy publicly" section).

What there is to protect, and from whom:

| What                             | Who could try                                  | What stops them                                                                                                              |
| -------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| The library, kept in the browser | A score, recording or backup made to harm      | Files are checked and never shown as markup; the page's policy (CSP) only runs the app's own code                            |
| The server's computer            | A file made to harm; anyone on the network     | Sizes, time and waiting files are limited; conversions run apart; the container has no extra rights and can't write its code |
| The server's time                | Another website open in the same browser       | Requests from other sites are refused; requests per address are limited                                                      |
| The code everyone gets           | A changed dependency, action, image or account | Versions are pinned with their hashes; `main` is protected; workflows can only read, except the two that publish             |
| Privacy                          | Whoever serves the sounds or the videos        | They see an address asking for piano sounds, or for the video opened; songs and scores are never sent                        |

Accepted, as the app is for personal use:

- Someone on your network can keep the server busy for a while, and without https could read what is sent to it.
- The public link shares its site, and so its storage, with the maintainer's other projects on it.
- `pnpm dev:lan` shows the project's own files to the network: use it only on one you trust.

There is no language model or AI agent in the app. Recordings are heard by a small model that is part of the app and runs in the browser: it takes sound and gives notes, nothing else.

**In scope** for hardening and reports:

- Input-validation flaws in any file-upload endpoint (MIDI, MusicXML, PDF, images)
- XXE, XML-bomb, or ZIP-bomb attacks via MusicXML / `.mxl`
- Code run in the app by a file someone opens: a score, a recording or a backup
- Command injection in subprocess invocations (Audiveris)
- Path-traversal via uploaded filenames or response Content-Disposition
- API-key authentication bypasses or timing attacks
- CSP, CORS, or security-header regressions on the frontend
- Service-worker cache leaks of `/api/*` responses (PWA)

**Out of scope:**

- Multi-tenant user isolation - the app has no concept of users
- Persistent server-side storage hardening - the backend stores nothing beyond ephemeral request-scoped tempfiles
- Distributed-denial-of-service protection beyond the simple per-IP rate limit - use a reverse proxy or CDN for serious traffic
- Vulnerabilities inside third-party optional binaries the user installs themselves (Audiveris JAR) - report those upstream
- Browser-extension or operating-system-level threats (keyloggers, screen capture, etc.)

## What to report

Worth reporting privately:

- Remote code execution or sandbox escape via a crafted MIDI, MusicXML, or PDF file
- Server-side vulnerabilities in the FastAPI backend (path traversal, SSRF, etc.)
- Dependency vulnerabilities with a realistic exploit path

Probably not a security issue (open a regular bug instead):

- Unexpected UI behaviour caused by a malformed music file
- The app crashing or producing wrong output from bad input

## Reporting

Use **GitHub's private vulnerability reporting**:

1. Go to the [Security tab](https://github.com/gigliof/bach-to-basics/security) of this repo
2. Click **"Report a vulnerability"**
3. Fill in the details - steps to reproduce, impact, any suggested fix

Reports are handled by a single maintainer in personal time, so response times vary.
