"""Shared LLM insight helper backed by OpenRouter with local fallback.

Several read-heavy screens (stock briefing, backtest explainer, risk insights)
need the same thing: hand the model some structured data, get back a concise,
sectioned analysis. This module centralises that so every feature uses one
schema and one graceful-fallback path.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

from backend.config.settings import get_settings
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import get_llm_provider
from backend.services.lm_studio_client import (
    LMStudioError,
    get_lm_studio_client,
    parse_json_response,
)

_VALID_TONES = {"positive", "negative", "neutral"}

# Unified structured-output schema shared by every insight endpoint so a single
# frontend card can render all of them.
INSIGHT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string", "maxLength": 600},
        "sections": {
            "type": "array",
            "minItems": 2,
            "maxItems": 4,
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "maxLength": 48},
                    "tone": {"type": "string", "enum": ["positive", "negative", "neutral"]},
                    "points": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 5,
                        "items": {"type": "string", "maxLength": 220},
                    },
                },
                "required": ["title", "tone", "points"],
            },
        },
    },
    "required": ["summary", "sections"],
}


def current_model() -> str:
    return get_settings().lm_studio_model


def _sanitize_sections(raw: Any) -> list[dict[str, Any]]:
    sections: list[dict[str, Any]] = []
    if not isinstance(raw, list):
        return sections
    for node in raw:
        if not isinstance(node, dict):
            continue
        title = str(node.get("title") or "").strip()[:64]
        tone = str(node.get("tone") or "neutral").strip().lower()
        if tone not in _VALID_TONES:
            tone = "neutral"
        points_raw = node.get("points")
        points = [
            str(p).strip()[:240]
            for p in (points_raw if isinstance(points_raw, list) else [])
            if str(p).strip()
        ]
        if title and points:
            sections.append({"title": title, "tone": tone, "points": points[:5]})
    return sections[:4]


_REASON_TEXT = {
    "rate_limited": "rate limited",
    "auth": "API key rejected",
    "timeout": "timed out",
    "unreachable": "not reachable",
    "no_answer": "returned no usable answer",
    "error": "request failed",
}


def _failure_reason(exc: BaseException) -> str:
    """Classify a provider failure so the user is told what actually went wrong."""
    if isinstance(exc, asyncio.TimeoutError) or "timeout" in type(exc).__name__.lower():
        return "timeout"
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    text = str(exc).lower()
    if status == 429 or "429" in text or "rate limit" in text or "rate-limit" in text or "too many requests" in text:
        return "rate_limited"
    if status in (401, 403) or " 401" in text or " 403" in text or "unauthorized" in text:
        return "auth"
    if "timed out" in text or "timeout" in text:
        return "timeout"
    if "connect" in text or "unreachable" in text or "name or service" in text:
        return "unreachable"
    if "parse" in text or "unexpected payload" in text:
        return "no_answer"
    return "error"


def unavailable_message(subject: str, attempts: list[dict[str, str]]) -> str:
    if not attempts:
        return (
            f"{subject} is unavailable - no AI provider is configured. "
            "Add an OpenRouter API key or enable a local model in Settings."
        )
    tried = "; ".join(f"{a['label']} {_REASON_TEXT.get(a['reason'], a['reason'])}" for a in attempts)
    return f"{subject} is unavailable - {tried}. Try again in a moment."


async def run_insight(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 900,
    subject: str = "AI analysis",
    subject_vars: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Produce a `{summary, sections}` insight, falling back gracefully.

    Returns ``engine: "openrouter"`` or ``"lmstudio"`` when a model answered,
    ``"unavailable"`` when no configured provider returned usable content. In the
    unavailable case ``summary`` names the providers that were tried and why each
    failed, and ``unavailable`` carries the same facts as structured data
    (``subject`` is a template filled from ``subject_vars``) so the UI can translate it.
    """
    settings = get_settings()
    model = settings.lm_studio_model
    generated_at = datetime.now(timezone.utc).isoformat()
    attempts: list[dict[str, str]] = []
    vars_ = dict(subject_vars or {})
    subject_text = subject.format(**vars_) if vars_ else subject

    def _unavailable() -> dict[str, Any]:
        return {
            "engine": "unavailable",
            "model": model,
            "summary": unavailable_message(subject_text, attempts),
            "sections": [],
            "generated_at": generated_at,
            "unavailable": {"subject": subject, "subject_vars": vars_, "attempts": list(attempts)},
        }

    if getattr(settings, "openrouter_api_key", None):
        openrouter_system_prompt = (
            f"{system_prompt}\n\n"
            "Respond with ONLY a JSON object matching this JSON schema. "
            "Do not include Markdown fences, prose, or fields not listed in the schema:\n"
            f"{json.dumps(INSIGHT_SCHEMA, separators=(',', ':'))}"
        )
        try:
            provider = get_llm_provider(provider="openrouter")
            result = await provider.complete(
                [
                    LLMMessage(role="system", content=openrouter_system_prompt),
                    LLMMessage(role="user", content=user_content),
                ],
                temperature=0.3,
                max_tokens=max_tokens,
            )
            parsed = parse_json_response(result.content or "")
            summary = str(parsed.get("summary") or "").strip()
            sections = _sanitize_sections(parsed.get("sections"))
            if summary or sections:
                return {
                    "engine": "openrouter",
                    "model": result.model or provider.model,
                    "summary": summary,
                    "sections": sections,
                    "generated_at": generated_at,
                }
            attempts.append({"provider": "openrouter", "label": "OpenRouter", "reason": "no_answer"})
        except Exception as exc:
            attempts.append({"provider": "openrouter", "label": "OpenRouter", "reason": _failure_reason(exc)})

    client = get_lm_studio_client()
    # No health pre-check: on a busy shared gateway the 5 s /models probe timed out and the insight
    # reported "unavailable" without ever asking the model. A real failure is caught below.
    if not settings.lm_studio_enabled:
        return _unavailable()

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content},
    ]
    try:
        content = await client.chat(
            messages,
            temperature=0.3,
            max_tokens=max_tokens,
            json_schema=INSIGHT_SCHEMA,
            frequency_penalty=0.3,
        )
        parsed = parse_json_response(content)
    except (LMStudioError, asyncio.TimeoutError) as exc:
        attempts.append({"provider": "lmstudio", "label": "Local model (LM Studio)", "reason": _failure_reason(exc)})
        return _unavailable()

    summary = str(parsed.get("summary") or "").strip()
    sections = _sanitize_sections(parsed.get("sections"))
    if not summary and not sections:
        attempts.append({"provider": "lmstudio", "label": "Local model (LM Studio)", "reason": "no_answer"})
        return _unavailable()
    return {
        "engine": "lmstudio",
        "model": model,
        "summary": summary,
        "sections": sections,
        "generated_at": generated_at,
    }
