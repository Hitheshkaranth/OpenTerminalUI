from __future__ import annotations

import asyncio
import json

import httpx
import pytest

import backend.config.settings as settings_mod
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import (
    MARTLLM_BASE_URL,
    default_model_for,
    get_llm_provider,
)

_ENV = [
    "OPENTERMINALUI_MARTLLM_API_KEY",
    "MARTLLM_API_KEY",
    "OPENTERMINALUI_MARTLLM_MODEL",
    "MARTLLM_MODEL",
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


def test_martllm_preset_uses_fixed_host_own_key_and_own_model(fresh):
    fresh.setenv("MARTLLM_API_KEY", "mart-test-key")
    fresh.setenv("AGENT_MODEL", "openai/gpt-oss-20b:free")  # OpenRouter id from .env.example
    p = get_llm_provider(provider="martllm")
    assert p.base_url == "https://api.martllm.com/v1" == MARTLLM_BASE_URL
    assert p.api_key == "mart-test-key"
    assert p.model == "deepseek/deepseek-v4.1-flash"
    assert p.honor_model_chain is False
    assert p._is_local_server() is False


def test_martllm_model_override_and_default_model_for(fresh):
    fresh.setenv("MARTLLM_MODEL", "google/gemini-3.7-flash")
    settings = settings_mod.get_settings()
    assert get_llm_provider(provider="martllm").model == "google/gemini-3.7-flash"
    assert default_model_for("martllm", settings) == "google/gemini-3.7-flash"


def test_martllm_key_alone_does_not_change_the_default_provider(fresh):
    fresh.setenv("MARTLLM_API_KEY", "mart-test-key")
    assert settings_mod.get_settings().agent_provider == "openrouter"


def test_martllm_request_goes_only_to_martllm_host(fresh):
    fresh.setenv("MARTLLM_API_KEY", "mart-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": "ok"}}],
                  "model": "deepseek/deepseek-v4.1-flash"},
        )

    p = get_llm_provider(provider="martllm")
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
    assert req.url.scheme == "https" and req.url.host == "api.martllm.com"
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer mart-test-key"
    body = json.loads(req.content)
    assert body["model"] == "deepseek/deepseek-v4.1-flash"  # routed ':free' chain ignored
    assert "chat_template_kwargs" not in body


def test_martllm_listed_as_provider_card(fresh):
    from backend.api.routes.providers import _PROVIDER_DEFS, PROVIDER_ENV_KEYS

    card = next(p for p in _PROVIDER_DEFS if p["id"] == "martllm")
    assert card["name"] == "MartLLM" and card["markets"] == ["AI"]
    assert PROVIDER_ENV_KEYS["MARTLLM_API_KEY"] == "martllm"
