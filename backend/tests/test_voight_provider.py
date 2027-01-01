from __future__ import annotations

import asyncio
import json

import httpx
import pytest

import backend.config.settings as settings_mod
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import (
    VOIGHT_BASE_URL,
    default_model_for,
    get_llm_provider,
)

_ENV = [
    "OPENTERMINALUI_VOIGHT_API_KEY",
    "VOIGHT_API_KEY",
    "OPENTERMINALUI_VOIGHT_MODEL",
    "VOIGHT_MODEL",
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


def test_voight_preset_uses_fixed_host_own_key_and_own_model(fresh):
    fresh.setenv("VOIGHT_API_KEY", "voight-test-key")
    fresh.setenv("AGENT_MODEL", "openai/gpt-oss-20b:free")  # OpenRouter id from .env.example
    p = get_llm_provider(provider="voight")
    assert p.base_url == "https://gateway.voight.xyz/v1" == VOIGHT_BASE_URL
    assert p.api_key == "voight-test-key"
    assert p.model == "qwen/qwen4-35b-a3b"
    assert p.honor_model_chain is False
    assert p._is_local_server() is False


def test_voight_model_override_and_default_model_for(fresh):
    fresh.setenv("VOIGHT_MODEL", "z-ai/glm-5.3-flash")
    settings = settings_mod.get_settings()
    assert get_llm_provider(provider="voight").model == "z-ai/glm-5.3-flash"
    assert default_model_for("voight", settings) == "z-ai/glm-5.3-flash"


def test_voight_key_alone_does_not_change_the_default_provider(fresh):
    fresh.setenv("VOIGHT_API_KEY", "voight-test-key")
    assert settings_mod.get_settings().agent_provider == "openrouter"


def test_voight_request_goes_only_to_voight_host(fresh):
    fresh.setenv("VOIGHT_API_KEY", "voight-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": "ok"}}],
                  "model": "qwen/qwen4-35b-a3b"},
        )

    p = get_llm_provider(provider="voight")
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
    assert req.url.scheme == "https" and req.url.host == "gateway.voight.xyz"
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer voight-test-key"
    body = json.loads(req.content)
    assert body["model"] == "qwen/qwen4-35b-a3b"  # routed ':free' chain ignored
    assert "chat_template_kwargs" not in body


def test_voight_listed_as_provider_card(fresh):
    from backend.api.routes.providers import _PROVIDER_DEFS, PROVIDER_ENV_KEYS

    card = next(p for p in _PROVIDER_DEFS if p["id"] == "voight")
    assert card["name"] == "Voight" and card["markets"] == ["AI"]
    assert PROVIDER_ENV_KEYS["VOIGHT_API_KEY"] == "voight"
