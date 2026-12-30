"""Structured logging setup (REL-16). Stdlib only.

``configure_logging()`` installs one stream handler on the root logger with a JSON
formatter (``LOG_FORMAT=text`` for a human-readable line instead) at ``LOG_LEVEL``
(default INFO), plus the request-id filter. Safe to call more than once.
Credentials in logged URLs and headers are masked, including in uvicorn's own log lines.
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from datetime import datetime, timezone

from backend.core.request_context import RequestIdFilter

_HANDLER_MARKER = "_openterminalui_handler"

# Attributes every LogRecord has; anything else came from ``extra=`` and is emitted.
_STANDARD_ATTRS = set(vars(logging.LogRecord("", 0, "", 0, "", None, None))) | {
    "message",
    "asctime",
    "request_id",
    "taskName",
}


# Providers take credentials in the query string and httpx logs every URL it requests.
_SECRET_PARAM = re.compile(
    r"""([?&](?:[\w-]*(?:key|token|secret|password|signature)|crumb|sig)=)[^&\s"'\\<>)]+""", re.IGNORECASE
)
_BEARER = re.compile(r"(\bBearer\s+)[\w.~+/=-]{8,}", re.IGNORECASE)


def redact_secrets(text: str) -> str:
    return _BEARER.sub(r"\1***", _SECRET_PARAM.sub(r"\1***", text))


class RedactingFormatter(logging.Formatter):
    """Masks credentials in the finished line, so messages, tracebacks and extras are all covered."""

    def __init__(self, inner: logging.Formatter) -> None:
        super().__init__()
        self.inner = inner

    def format(self, record: logging.LogRecord) -> str:
        return redact_secrets(self.inner.format(record))


def _redact_uvicorn_handlers() -> None:
    # uvicorn attaches its own handlers, which log websocket URLs with their ?token=.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            if not isinstance(handler.formatter, RedactingFormatter):
                handler.setFormatter(RedactingFormatter(handler.formatter or logging.Formatter()))


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "ts": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": getattr(record, "request_id", None) or "-",
        }
        for key, value in record.__dict__.items():
            if key not in _STANDARD_ATTRS and not key.startswith("_"):
                payload[key] = value
        if record.exc_info:
            payload["exc_info"] = self.formatException(record.exc_info)
        if record.stack_info:
            payload["stack_info"] = self.formatStack(record.stack_info)
        return json.dumps(payload, default=str)


def _resolve_level(raw: str | None) -> int:
    level = logging.getLevelName((raw or "INFO").strip().upper())
    return level if isinstance(level, int) else logging.INFO


def configure_logging() -> None:
    root = logging.getLogger()
    root.setLevel(_resolve_level(os.getenv("LOG_LEVEL")))

    use_text = (os.getenv("LOG_FORMAT") or "json").strip().lower() == "text"
    formatter = RedactingFormatter(
        logging.Formatter("%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s")
        if use_text
        else JsonFormatter()
    )

    _redact_uvicorn_handlers()

    for handler in root.handlers:
        if getattr(handler, _HANDLER_MARKER, False):
            handler.setFormatter(formatter)
            return

    handler = logging.StreamHandler(sys.stderr)
    setattr(handler, _HANDLER_MARKER, True)
    handler.setFormatter(formatter)
    handler.addFilter(RequestIdFilter())
    root.addHandler(handler)
