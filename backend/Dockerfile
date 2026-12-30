# Bach to Basics: backend image
FROM python:3.12-slim

# System packages: Java for Audiveris (PDF-to-MusicXML), ffmpeg for audio export,
# poppler-utils for pdf2image. Keep the layer slim; remove apt cache.
RUN apt-get update && apt-get install -y --no-install-recommends \
        default-jre-headless \
        ffmpeg \
        poppler-utils \
        curl \
    && rm -rf /var/lib/apt/lists/*

# Optional extras, off by default (each adds hundreds of MB). Turn them on
# with build args, e.g. in .env for docker compose:
#   WITH_LILYPOND=true    PDF export
#   WITH_AUDIVERIS=true   PDF and photo import (Audiveris's own Linux package)
ARG WITH_LILYPOND=false
ARG WITH_AUDIVERIS=false
ARG AUDIVERIS_VERSION=5.11.0

RUN if [ "$WITH_LILYPOND" = "true" ]; then \
        apt-get update && apt-get install -y --no-install-recommends lilypond \
        && rm -rf /var/lib/apt/lists/*; \
    fi

# Audiveris's own package (with its Java runtime); apt brings the libraries it
# needs. Its install script only adds a desktop menu entry, which fails in a
# container: that script is dropped and the package configured without it.
# It also loads GTK by the unversioned name (libgtk-3.so), which only the -dev
# package links: GTK is installed and the link made here.
RUN if [ "$WITH_AUDIVERIS" = "true" ]; then \
        curl -fsSL -o /tmp/audiveris.deb \
            "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb" \
        && apt-get update \
        && { apt-get install -y --no-install-recommends /tmp/audiveris.deb \
             || { rm -f /var/lib/dpkg/info/audiveris.postinst && dpkg --configure audiveris; }; } \
        && apt-get install -y --no-install-recommends libgtk-3-0t64 \
        && ln -sf /usr/lib/x86_64-linux-gnu/libgtk-3.so.0 /usr/lib/x86_64-linux-gnu/libgtk-3.so \
        && rm -rf /tmp/audiveris.deb /var/lib/apt/lists/* \
        && ln -sf "$(dpkg -L audiveris | grep -E '/bin/Audiveris$' | head -1)" /usr/local/bin/audiveris \
        && test -x /usr/local/bin/audiveris; \
    fi

WORKDIR /app

# Install Python deps first so they cache independently of source changes
COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# Source last, small, changes often
COPY . .

EXPOSE 8000

# Run as a non-root user for safety
RUN useradd --create-home --uid 1000 app && chown -R app:app /app
USER app

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
