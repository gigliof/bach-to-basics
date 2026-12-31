import asyncio
import hmac
import logging
import os
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

# M1 - Patch stdlib XML parsers before any other import uses them.
# defuse_stdlib() replaces xml.etree.ElementTree, xml.dom.minidom, etc.
# with safe equivalents that reject XXE / XML-bomb payloads.
import defusedxml
defusedxml.defuse_stdlib()

# H1 - Patch lxml's default XMLParser to disable entity resolution and
# network access.  defuse_stdlib() only covers stdlib xml.etree; music21
# may use lxml internally if it is installed.
try:
    from lxml import etree as _lxml_etree

    _orig_xmlparser_init = _lxml_etree.XMLParser.__init__

    def _safe_xmlparser_init(self, *args, **kwargs):
        kwargs.setdefault("resolve_entities", False)
        kwargs.setdefault("no_network", True)
        _orig_xmlparser_init(self, *args, **kwargs)

    _lxml_etree.XMLParser.__init__ = _safe_xmlparser_init
except ImportError:
    pass  # lxml not installed, nothing to patch

from fastapi import Depends, FastAPI, HTTPException, Request, Response, Security
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader
from routers import omr, transcribe

logging.basicConfig(level=logging.WARNING)

# ── H1: Optional API-key authentication ──────────────────────────────────────
# Set BACKEND_API_KEY env-var to enable.  When the var is absent the guard is
# a no-op so local dev works without any extra config.
_API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)

_auth_warned = False


def _require_api_key(key: str | None = Security(_API_KEY_HEADER)) -> None:
    global _auth_warned
    expected = (os.environ.get("BACKEND_API_KEY") or "").strip()
    # Unset, empty and whitespace-only all mean "auth disabled" (local/open
    # mode). docker-compose.yml and .env.example both pass an EMPTY value by
    # default, so treating "" as a misconfiguration broke every protected
    # route out of the box. Deployments that must be protected set
    # REQUIRE_AUTH=1, which refuses to start without a key (_startup_checks).
    if not expected:
        if not _auth_warned:
            logging.warning(
                "BACKEND_API_KEY is not set - all API endpoints are unauthenticated. "
                "Set it (and REQUIRE_AUTH=1) for any public deployment."
            )
            _auth_warned = True
        return
    # T2-2: constant-time comparison prevents timing-based key extraction
    if not hmac.compare_digest((key or "").encode(), expected.encode()):
        raise HTTPException(status_code=403, detail="Forbidden")


# ── Startup checks ────────────────────────────────────────────────────────────

def _startup_checks() -> None:
    """Refuse to start with settings that contradict each other."""
    # M1: fail fast if auth is explicitly required but no key is configured
    if os.environ.get("REQUIRE_AUTH", "").strip().lower() in ("1", "true", "yes"):
        if not (os.environ.get("BACKEND_API_KEY") or "").strip():
            raise SystemExit(
                "FATAL: REQUIRE_AUTH is set but BACKEND_API_KEY is empty. "
                "Set BACKEND_API_KEY or unset REQUIRE_AUTH."
            )


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    _startup_checks()
    yield


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Bach to Basics",
    version="0.1.0",
    dependencies=[Depends(_require_api_key)],
    lifespan=_lifespan,
    # The generated API pages: nothing uses them, and the key doesn't cover them
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# H2 / L1 - CORS: read allowed origins from ALLOWED_ORIGINS env var
# (comma-separated list of URLs).  Defaults to the Vite dev server so local
# development works without any extra config.
#
# Production example:
#   ALLOWED_ORIGINS=https://myapp.example.com
#   ALLOWED_ORIGINS=https://myapp.example.com,https://www.myapp.example.com
_raw_origins = os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173")
_allowed_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-API-Key"],
)


# ── Per-IP rate limiter (no extra dependencies) ───────────────────────────────
# Caps requests per IP in a rolling 60-second window.
# Set RATE_LIMIT_PER_MIN=0 to disable (e.g. when sitting behind your own
# reverse proxy that already handles rate limiting).

_rate_window: dict[str, list[float]] = defaultdict(list)
_RATE_LIMIT = int(os.environ.get("RATE_LIMIT_PER_MIN", "60"))

# L4: stricter limit for expensive endpoints (OMR)
_HEAVY_RATE_LIMIT = int(os.environ.get("HEAVY_RATE_LIMIT_PER_MIN", "10"))
_HEAVY_PREFIXES = ("/omr/",)

# M3: periodic sweep of stale entries to prevent unbounded memory growth
_last_sweep = 0.0
_SWEEP_INTERVAL = 300.0  # 5 minutes

# T4-3: hard cap on tracked IPs to prevent memory growth from botnet drip attacks
_MAX_RATE_ENTRIES = 50_000

# T2-1: asyncio.Lock prevents TOCTOU race in concurrent async handlers
_rate_lock = asyncio.Lock()

# M4: proxy-aware IP resolution: when the request arrives from a trusted
# proxy, use X-Forwarded-For instead of request.client.host.
# Set TRUSTED_PROXY_IPS=10.0.0.1,10.0.0.2 to enable. "*" trusts whoever
# connects, for a server that only its proxy can reach (docker-compose.yml).
_TRUSTED_PROXIES = {
    ip.strip()
    for ip in os.environ.get("TRUSTED_PROXY_IPS", "").split(",")
    if ip.strip()
}


def _get_client_ip(request: Request) -> str:
    """Resolve client IP, respecting X-Forwarded-For from trusted proxies."""
    direct_ip = request.client.host if request.client else "unknown"
    if direct_ip in _TRUSTED_PROXIES or "*" in _TRUSTED_PROXIES:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            # Rightmost IP not in trusted proxies = last non-proxy hop
            for ip in reversed(forwarded.split(",")):
                ip = ip.strip()
                if ip and ip not in _TRUSTED_PROXIES:
                    return ip
    return direct_ip


def _sweep_stale_entries(now: float) -> None:
    """Remove IPs with no requests in the last 2 minutes (M3).

    Also enforces a hard cap on total tracked IPs (T4-3) to prevent
    slow-drip memory growth from botnets.
    Must be called while holding _rate_lock.
    """
    global _last_sweep
    if now - _last_sweep < _SWEEP_INTERVAL:
        return
    _last_sweep = now
    stale = [ip for ip, ts in _rate_window.items() if not ts or now - ts[-1] > 120.0]
    for ip in stale:
        del _rate_window[ip]
    # T4-3: evict oldest entries if still over the hard cap
    while len(_rate_window) > _MAX_RATE_ENTRIES:
        oldest = min(_rate_window, key=lambda k: _rate_window[k][-1] if _rate_window[k] else 0)
        del _rate_window[oldest]


@app.middleware("http")
async def _rate_limit(request: Request, call_next) -> Response:
    # Skip the health probe and CORS preflight requests.
    if request.url.path == "/health" or request.method == "OPTIONS":
        return await call_next(request)

    if _RATE_LIMIT > 0:
        ip = _get_client_ip(request)
        now = time.monotonic()

        # T2-1: lock the read-check-write cycle so concurrent async
        # handlers can't all pass the limit check simultaneously
        async with _rate_lock:
            _sweep_stale_entries(now)

            # L4: apply stricter limit for heavy endpoints
            limit = _RATE_LIMIT
            if any(request.url.path.startswith(p) for p in _HEAVY_PREFIXES):
                limit = _HEAVY_RATE_LIMIT

            # Prune timestamps outside the rolling window
            window = [t for t in _rate_window[ip] if now - t < 60.0]
            if len(window) >= limit:
                return Response(
                    content='{"detail":"Too many requests - please wait a moment."}',
                    status_code=429,
                    media_type="application/json",
                    headers={"Retry-After": "60"},
                )
            window.append(now)
            _rate_window[ip] = window

    return await call_next(request)


# ── Requests from other sites ─────────────────────────────────────────────────

@app.middleware("http")
async def _refuse_other_sites(request: Request, call_next) -> Response:
    """Any page open in the browser can send files to a server on localhost.

    CORS only keeps it from reading the answer, not from keeping the server
    busy. Browsers say when a request comes from another site, but not to a
    server on plain http in the home network: there, the page's address
    (Origin) is compared with the one asked for.
    """
    origin = request.headers.get("origin")
    site = request.headers.get("sec-fetch-site")
    if site is None and origin is not None:
        try:
            same = urlsplit(origin).hostname == request.url.hostname
        except ValueError:
            same = False
        site = "same-origin" if same else "cross-site"
    if site == "cross-site" and origin not in _allowed_origins:
        return JSONResponse({"detail": "Forbidden"}, status_code=403)
    return await call_next(request)


# ── Size of requests ──────────────────────────────────────────────────────────

# The routers allow files up to 50 MB; the form around one takes a little more
_MAX_BODY_BYTES = 51 * 1024 * 1024


class _LimitBody:
    """Stop reading a request that is too large as it arrives.

    The routers' own limit comes after the whole file is on the disk.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        too_large = JSONResponse({"detail": "Upload too large (max 50 MB)"}, status_code=413)
        declared = dict(scope["headers"]).get(b"content-length", b"0")
        if not declared.isdigit() or int(declared) > _MAX_BODY_BYTES:
            return await too_large(scope, receive, send)

        total = 0

        async def limited():
            nonlocal total
            message = await receive()
            total += len(message.get("body", b""))
            if total > _MAX_BODY_BYTES:
                raise HTTPException(status_code=413, detail="Upload too large (max 50 MB)")
            return message

        await self.app(scope, limited, send)


app.add_middleware(_LimitBody)


# ── Security headers ──────────────────────────────────────────────────────────

# Added last, so it wraps the others: their refusals get the headers too
@app.middleware("http")
async def _add_security_headers(request: Request, call_next) -> Response:
    response = await call_next(request)
    # Prevent MIME-type sniffing
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    # Prevent the API from being embedded in iframes (clickjacking)
    response.headers.setdefault("X-Frame-Options", "DENY")
    # Don't send the Referer header to third parties
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    # Disable browser features this API doesn't need
    response.headers.setdefault(
        "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
    )
    # T4-2: HSTS: enforce HTTPS for 2 years (Web MIDI requires HTTPS anyway)
    response.headers.setdefault(
        "Strict-Transport-Security", "max-age=63072000"
    )
    return response


# ── Routers ───────────────────────────────────────────────────────────────────

app.include_router(transcribe.router, prefix="/transcribe", tags=["transcribe"])
app.include_router(omr.router,        prefix="/omr",        tags=["omr"])


@app.get("/health")
async def health():
    return {"status": "ok"}
