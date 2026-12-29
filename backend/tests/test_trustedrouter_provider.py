from __future__ import annotations

import asyncio
import json

import httpx
import pytest

import backend.config.settings as settings_mod
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import (
    TRUSTEDROUTER_BASE_URL,
    default_model_for,
    get_llm_provider,
)

_ENV = [
    "OPENTERMINALUI_TRUSTEDROUTER_API_KEY",
    "TRUSTEDROUTER_API_KEY",
    "OPENTERMINALUI_TRUSTEDROUTER_MODEL",
    "TRUSTEDROUTER_MODEL",
    "OPENTERMINALUI_AGENT_PROVIDER",
    "AGENT_PROVIDER",
    "OPENTERMINALUI_OPENROUTER_API_KEY",
    "OPENROUTER_API_KEY",
    "OPENTERMINALUI_OPENAI_API_KEY",
    "OPENAI_API_KEY",
    "OPENTERMINALUI_GEMINI_API_KEY",
    "GEMINI_API_KEY",
    "OPENTERMINALUI_AIMLAPI_API_KEY",
    "AIMLAPI_API_KEY",
    "OPENTERMINALUI_AGENT_MODEL",
    "AGENT_MODEL",
]


@pytest.fixture
def fresh(monkeypatch):
    for var in _ENV:
        monkeypatch.delenv(var, raising=False)
    settings_mod.get_settings.cache_clear()
    yield monkeypatch
    settings_mod.get_settings.cache_clear()


def test_trustedrouter_preset_uses_fixed_host_own_key_and_own_model(fresh):
    fresh.setenv("TRUSTEDROUTER_API_KEY", "tr-test-key")
    fresh.setenv("AGENT_MODEL", "openai/gpt-oss-20b:free")  # OpenRouter id from .env.example
    p = get_llm_provider(provider="trustedrouter")
    assert p.base_url == "https://api.trustedrouter.com/v1" == TRUSTEDROUTER_BASE_URL
    assert p.api_key == "tr-test-key"
    assert p.model == "deepseek/deepseek-v4-flash"
    assert p.honor_model_chain is False
    assert p._is_local_server() is False


def test_trustedrouter_model_override_and_default_model_for(fresh):
    fresh.setenv("TRUSTEDROUTER_MODEL", "google/gemini-3.7-flash")
    settings = settings_mod.get_settings()
    assert get_llm_provider(provider="trustedrouter").model == "google/gemini-3.7-flash"
    assert default_model_for("trustedrouter", settings) == "google/gemini-3.7-flash"


def test_trustedrouter_key_alone_does_not_change_the_default_provider(fresh):
    fresh.setenv("TRUSTEDROUTER_API_KEY", "tr-test-key")
    assert settings_mod.get_settings().agent_provider == "openrouter"


def test_trustedrouter_request_goes_only_to_trustedrouter_host(fresh):
    fresh.setenv("TRUSTEDROUTER_API_KEY", "tr-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": "ok"}}],
                  "model": "deepseek/deepseek-v4-flash"},
        )

    p = get_llm_provider(provider="trustedrouter")
    p._transport = httpx.MockTransport(handler)
    out = asyncio.run(
        p.complete(
            [LLMMessage(role="user", content="hi")],
            models=["meta-llama/llama-3.3-70b-instruct:free"],
            disable_thinking=True,
        )
    )
    assert out.content == "ok"
    assert len(seen) == 1
    req = seen[0]
    assert req.url.scheme == "https" and req.url.host == "api.trustedrouter.com"
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer tr-test-key"
    assert req.headers["X-Title"] == "OpenTerminalUI Agent"
    body = json.loads(req.content)
    assert body["model"] == "deepseek/deepseek-v4-flash"  # routed ':free' chain ignored
    assert "chat_template_kwargs" not in body


def test_trustedrouter_listed_as_provider_card(fresh):
    from backend.api.routes.providers import _PROVIDER_DEFS, PROVIDER_ENV_KEYS

    card = next(p for p in _PROVIDER_DEFS if p["id"] == "trustedrouter")
    assert card["name"] == "TrustedRouter" and card["markets"] == ["AI"]
    assert PROVIDER_ENV_KEYS["TRUSTEDROUTER_API_KEY"] == "trustedrouter"
