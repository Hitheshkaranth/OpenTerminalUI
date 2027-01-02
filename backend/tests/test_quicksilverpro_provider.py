from __future__ import annotations

import asyncio
import json

import httpx
import pytest

import backend.config.settings as settings_mod
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import (
    QUICKSILVERPRO_BASE_URL,
    default_model_for,
    get_llm_provider,
)

_ENV = [
    "OPENTERMINALUI_QUICKSILVERPRO_API_KEY",
    "QUICKSILVERPRO_API_KEY",
    "OPENTERMINALUI_QUICKSILVERPRO_MODEL",
    "QUICKSILVERPRO_MODEL",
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


def test_quicksilverpro_preset_uses_fixed_host_own_key_and_own_model(fresh):
    fresh.setenv("QUICKSILVERPRO_API_KEY", "quicksilverpro-test-key")
    fresh.setenv("AGENT_MODEL", "openai/gpt-oss-20b:free")  # OpenRouter id from .env.example
    p = get_llm_provider(provider="quicksilverpro")
    assert p.base_url == "https://api.quicksilverpro.io/v1" == QUICKSILVERPRO_BASE_URL
    assert p.api_key == "quicksilverpro-test-key"
    assert p.model == "deepseek-v4.1-flash-1214"
    assert p.honor_model_chain is False
    assert p._is_local_server() is False


def test_quicksilverpro_model_override_and_default_model_for(fresh):
    fresh.setenv("QUICKSILVERPRO_MODEL", "glm-5.4")
    settings = settings_mod.get_settings()
    assert get_llm_provider(provider="quicksilverpro").model == "glm-5.4"
    assert default_model_for("quicksilverpro", settings) == "glm-5.4"


def test_quicksilverpro_key_alone_does_not_change_the_default_provider(fresh):
    fresh.setenv("QUICKSILVERPRO_API_KEY", "quicksilverpro-test-key")
    assert settings_mod.get_settings().agent_provider == "openrouter"


def test_quicksilverpro_request_goes_only_to_quicksilverpro_host(fresh):
    fresh.setenv("QUICKSILVERPRO_API_KEY", "quicksilverpro-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": "ok"}}],
                  "model": "deepseek-v4.1-flash-1214"},
        )

    p = get_llm_provider(provider="quicksilverpro")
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
    assert req.url.scheme == "https" and req.url.host == "api.quicksilverpro.io"
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer quicksilverpro-test-key"
    body = json.loads(req.content)
    assert body["model"] == "deepseek-v4.1-flash-1214"  # routed ':free' chain ignored
    assert "chat_template_kwargs" not in body


@pytest.mark.parametrize(
    "model, disable_thinking, expected",
    [
        (None, True, {"enabled": False}),
        (None, False, None),
        ("glm-5.4", True, None),  # only sent to the model known to accept it
    ],
)
def test_quicksilverpro_turns_reasoning_off_for_json_only_calls(fresh, model, disable_thinking, expected):
    fresh.setenv("QUICKSILVERPRO_API_KEY", "quicksilverpro-test-key")
    bodies = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": "{}"}}]})

    p = get_llm_provider(provider="quicksilverpro", model=model)
    p._transport = httpx.MockTransport(handler)
    asyncio.run(p.complete([LLMMessage(role="user", content="hi")], disable_thinking=disable_thinking))
    assert [b.get("reasoning") for b in bodies] == [expected]


def test_quicksilverpro_listed_as_provider_card(fresh):
    from backend.api.routes.providers import _PROVIDER_DEFS, PROVIDER_ENV_KEYS

    card = next(p for p in _PROVIDER_DEFS if p["id"] == "quicksilverpro")
    assert card["name"] == "QuickSilver Pro" and card["markets"] == ["AI"]
    assert PROVIDER_ENV_KEYS["QUICKSILVERPRO_API_KEY"] == "quicksilverpro"
