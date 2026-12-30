"""Provider credentials must never reach the logs."""
from __future__ import annotations

import io
import logging
import sys

import pytest

from backend.core import logging as app_logging
from backend.core.logging import JsonFormatter, RedactingFormatter, redact_secrets


@pytest.mark.parametrize(
    "text",
    [
        "GET https://x.test/a?apikey=S3CRETVALUE",
        "GET https://x.test/a?symbol=AAPL&apikey=S3CRETVALUE&limit=5",
        "GET https://x.test/a?api_key=S3CRETVALUE",
        "GET https://x.test/a?token=S3CRETVALUE",
        "GET https://x.test/a?key=S3CRETVALUE",
        "GET https://x.test/a?crumb=S3CRETVALUE",
        "wss://ws.test?api_key=S3CRETVALUE&access_token=S3CRETVALUE",
        "headers: Authorization: Bearer S3CRETVALUE.abc-def",
    ],
)
def test_credentials_are_masked(text):
    out = redact_secrets(text)
    assert "S3CRETVALUE" not in out
    assert "***" in out


def test_ordinary_parameters_are_kept():
    text = "GET https://x.test/a?symbol=AAPL&range=1y&monkey_id=3&limit=5 HTTP/1.1"
    assert redact_secrets(text) == text


def _logged(formatter: logging.Formatter, emit) -> str:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(formatter)
    log = logging.Logger("redaction-test")
    log.addHandler(handler)
    emit(log)
    return stream.getvalue()


def test_arguments_extras_and_tracebacks_are_masked():
    url = "https://x.test/a?apikey=S3CRETVALUE"

    def emit(log):
        log.info('HTTP Request: GET %s "HTTP/1.1 200 OK"', url)
        log.info("extra", extra={"url": url})
        try:
            raise RuntimeError(f"failed for {url}")
        except RuntimeError:
            log.exception("boom")

    out = _logged(RedactingFormatter(JsonFormatter()), emit)
    assert "S3CRETVALUE" not in out
    assert out.count("apikey=***") == 3 and "200 OK" in out


@pytest.mark.parametrize("log_format", ["json", "text"])
def test_configure_logging_masks_app_and_uvicorn_handlers(monkeypatch, log_format):
    monkeypatch.setenv("LOG_FORMAT", log_format)
    root, uvicorn_log = logging.getLogger(), logging.getLogger("uvicorn")
    monkeypatch.setattr(root, "handlers", [])
    monkeypatch.setattr(root, "level", root.level)
    monkeypatch.setattr(uvicorn_log, "handlers", [logging.StreamHandler(sys.stderr)])
    app_logging.configure_logging()
    app_logging.configure_logging()
    for handler in (*root.handlers, *uvicorn_log.handlers):
        assert isinstance(handler.formatter, RedactingFormatter)
        assert not isinstance(handler.formatter.inner, RedactingFormatter)
