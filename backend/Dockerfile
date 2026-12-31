# Bach to Basics: backend image
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

# System packages: Java for audiveris.jar, curl for its package (below).
# Keep the layer slim; remove apt cache.
RUN apt-get update && apt-get install -y --no-install-recommends \
        default-jre-headless \
        curl \
    && rm -rf /var/lib/apt/lists/*

# Optional extra, off by default (it adds hundreds of MB). Turn it on with a
# build arg, e.g. in .env for docker compose:
#   WITH_AUDIVERIS=true   PDF and photo import (Audiveris's own Linux package)
ARG WITH_AUDIVERIS=false
ARG AUDIVERIS_VERSION=5.11.0
# Of that version's package, as listed on its release page: change both together
ARG AUDIVERIS_SHA256=f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3

# Audiveris's own package (with its Java runtime); apt brings the libraries it
# needs. Its install script only adds a desktop menu entry, which fails in a
# container: that script is dropped and the package configured without it.
# It also loads GTK by the unversioned name (libgtk-3.so), which only the -dev
# package links: GTK is installed and the link made here.
RUN if [ "$WITH_AUDIVERIS" = "true" ]; then \
        curl -fsSL -o /tmp/audiveris.deb \
            "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb" \
        && echo "${AUDIVERIS_SHA256}  /tmp/audiveris.deb" | sha256sum -c - \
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

# Run as a user without rights, who can read the code but not change it
RUN useradd --create-home --uid 1000 app
USER app

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header"]
