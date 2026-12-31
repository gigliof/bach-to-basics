"""App-level behaviour: health, auth modes, startup checks, headers, rate limit."""
import pytest

import main


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


@pytest.mark.parametrize("value", [None, "", "   "])
def test_unset_or_blank_key_means_open_mode(client, monkeypatch, value):
    # docker-compose.yml passes BACKEND_API_KEY empty by default; that must not 403/500
    if value is None:
        monkeypatch.delenv("BACKEND_API_KEY", raising=False)
    else:
        monkeypatch.setenv("BACKEND_API_KEY", value)
    r = client.post("/transcribe/musicxml2midi", files={"file": ("x.txt", b"hi")})
    assert r.status_code == 422  # reached the route: not 403, not a 500


def test_key_set_rejects_missing_or_wrong_key(client, monkeypatch):
    monkeypatch.setenv("BACKEND_API_KEY", "s3cret")
    file = {"file": ("x.txt", b"hi")}
    assert client.post("/transcribe/musicxml2midi", files=file).status_code == 403
    r = client.post("/transcribe/musicxml2midi", files=file, headers={"X-API-Key": "nope"})
    assert r.status_code == 403


def test_key_set_accepts_correct_key(client, monkeypatch):
    monkeypatch.setenv("BACKEND_API_KEY", "s3cret")
    r = client.post(
        "/transcribe/musicxml2midi",
        files={"file": ("x.txt", b"hi")},
        headers={"X-API-Key": "s3cret"},
    )
    assert r.status_code == 422  # got past auth, rejected on file type


def test_health_is_also_behind_the_key(client, monkeypatch):
    # The dependency is app-wide; documents current behaviour
    monkeypatch.setenv("BACKEND_API_KEY", "s3cret")
    assert client.get("/health").status_code == 403


@pytest.mark.parametrize("flag", ["1", "true", "YES"])
@pytest.mark.parametrize("key", [None, "", "  "])
def test_require_auth_without_key_refuses_to_start(monkeypatch, flag, key):
    monkeypatch.setenv("REQUIRE_AUTH", flag)
    if key is None:
        monkeypatch.delenv("BACKEND_API_KEY", raising=False)
    else:
        monkeypatch.setenv("BACKEND_API_KEY", key)
    with pytest.raises(SystemExit):
        main._startup_checks()


def test_require_auth_with_key_starts(monkeypatch):
    monkeypatch.setenv("REQUIRE_AUTH", "1")
    monkeypatch.setenv("BACKEND_API_KEY", "s3cret")
    main._startup_checks()  # no exception


def test_security_headers(client):
    h = client.get("/health").headers
    assert h["X-Content-Type-Options"] == "nosniff"
    assert h["X-Frame-Options"] == "DENY"
    assert h["Referrer-Policy"] == "no-referrer"
    assert "max-age=" in h["Strict-Transport-Security"]


def test_rate_limit(client, monkeypatch):
    monkeypatch.setattr(main, "_RATE_LIMIT", 2)
    main._rate_window.clear()
    codes = [client.post("/transcribe/musicxml2midi").status_code for _ in range(3)]
    main._rate_window.clear()
    assert codes[:2] != [429, 429]
    assert codes[2] == 429


def test_health_is_not_rate_limited(client, monkeypatch):
    monkeypatch.setattr(main, "_RATE_LIMIT", 1)
    main._rate_window.clear()
    assert all(client.get("/health").status_code == 200 for _ in range(3))
    main._rate_window.clear()


def test_a_page_of_another_site_is_refused(client):
    def ask(**headers):
        return client.get("/health", headers={k.replace("_", "-"): v for k, v in headers.items()})

    assert ask(sec_fetch_site="cross-site", origin="https://evil.example").status_code == 403
    refused = ask(sec_fetch_site="cross-site")
    assert refused.status_code == 403
    assert refused.headers["X-Content-Type-Options"] == "nosniff"
    assert ask(sec_fetch_site="cross-site", origin="http://localhost:5173").status_code == 200
    assert ask(sec_fetch_site="same-origin").status_code == 200
    assert ask().status_code == 200  # not a browser
    # On plain http in the home network, browsers only say the page's address
    assert ask(origin="http://evil.example").status_code == 403
    assert ask(origin="null").status_code == 403
    assert ask(origin="http://192.168.1.9:5173", host="192.168.1.9").status_code == 200


def test_a_request_too_large_is_stopped_before_it_is_stored(client, monkeypatch):
    monkeypatch.setattr(main, "_MAX_BODY_BYTES", 1000)
    big = {"file": ("big.xml", b"x" * 5000)}
    assert client.post("/transcribe/musicxml2midi", files=big).status_code == 413

    def in_pieces():  # its size isn't told in advance
        yield b'--b\r\nContent-Disposition: form-data; name="file"; filename="a.xml"\r\n\r\n'
        for _ in range(10):
            yield b"x" * 500
        yield b"\r\n--b--\r\n"

    res = client.post(
        "/transcribe/musicxml2midi",
        content=in_pieces(),
        headers={"Content-Type": "multipart/form-data; boundary=b"},
    )
    assert res.status_code in (400, 413)  # stopped halfway: the form is cut short


def test_a_key_with_odd_characters_is_only_wrong(client, monkeypatch):
    monkeypatch.setenv("BACKEND_API_KEY", "s3cret")
    assert client.get("/health", headers={"X-API-Key": b"\xe9"}).status_code == 403


def test_the_address_behind_a_proxy(monkeypatch):
    from starlette.requests import Request

    def ip(trusted, forwarded):
        monkeypatch.setattr(main, "_TRUSTED_PROXIES", trusted)
        headers = [(b"x-forwarded-for", forwarded)]
        return main._get_client_ip(
            Request({"type": "http", "client": ("172.18.0.3", 1), "headers": headers})
        )

    assert ip(set(), b"1.2.3.4") == "172.18.0.3"  # anyone can send that header
    assert ip({"*"}, b"6.6.6.6, 1.2.3.4") == "1.2.3.4"  # what the proxy itself added
    assert ip({"*", "10.0.0.1"}, b"1.2.3.4, 10.0.0.1") == "1.2.3.4"
