from __future__ import annotations

import asyncio
import functools
import json

import httpx
import pytest

import backend.config.settings as settings_mod
from backend.services.llm.base import LLMError, LLMMessage
from backend.services.llm.factory import (
    AIMLAPI_BASE_URL,
    default_model_for,
    get_llm_provider,
)
from backend.shared import http_client

_ENV = [
    "OPENTERMINALUI_AIMLAPI_API_KEY",
    "AIMLAPI_API_KEY",
    "OPENTERMINALUI_AIMLAPI_MODEL",
    "AIMLAPI_MODEL",
    "OPENTERMINALUI_AGENT_PROVIDER",
    "AGENT_PROVIDER",
    "OPENTERMINALUI_OPENROUTER_API_KEY",
    "OPENROUTER_API_KEY",
    "OPENTERMINALUI_OPENAI_API_KEY",
    "OPENAI_API_KEY",
    "OPENTERMINALUI_GEMINI_API_KEY",
    "GEMINI_API_KEY",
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


def _ok(model="openai/gpt-4.1-mini"):
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"role": "assistant", "content": "ok"}}],
            "model": model,
        },
    )


def test_aimlapi_preset_uses_fixed_host_own_key_and_own_model(fresh):
    fresh.setenv("AIMLAPI_API_KEY", "aiml-test-key")
    fresh.setenv(
        "AGENT_MODEL", "openai/gpt-oss-20b:free"
    )  # OpenRouter id from .env.example
    p = get_llm_provider(provider="aimlapi")
    assert p.base_url == "https://api.aimlapi.com/v1" == AIMLAPI_BASE_URL
    assert p.api_key == "aiml-test-key"
    assert p.model == "openai/gpt-4.1-mini"
    assert p.honor_model_chain is False
    assert p.fallback_models == []
    assert p.extra_headers == {}
    assert p._is_local_server() is False


def test_aimlapi_model_override_and_default_model_for(fresh):
    fresh.setenv("AIMLAPI_MODEL", "openai/gpt-5-mini")
    settings = settings_mod.get_settings()
    assert get_llm_provider(provider="aimlapi").model == "openai/gpt-5-mini"
    assert default_model_for("aimlapi", settings) == "openai/gpt-5-mini"
    assert default_model_for("openrouter", settings) == settings.agent_model
    assert default_model_for("lmstudio", settings) == settings.lm_studio_model


@pytest.mark.parametrize(
    "other",
    [
        {"OPENROUTER_API_KEY": "sk-or-x"},
        {"OPENAI_API_KEY": "sk-x"},
        {"GEMINI_API_KEY": "g-x"},
        {"AGENT_PROVIDER": "openrouter"},
        {"AGENT_PROVIDER": "lmstudio"},
    ],
)
def test_aimlapi_key_does_not_change_existing_setups(fresh, other):
    fresh.setenv("AIMLAPI_API_KEY", "aiml-test-key")
    for name, value in other.items():
        fresh.setenv(name, value)
    settings = settings_mod.get_settings()
    assert settings.agent_provider == other.get("AGENT_PROVIDER", "openrouter")
    assert get_llm_provider().api_key != "aiml-test-key"


def test_default_provider_is_openrouter_without_any_key(fresh):
    assert settings_mod.get_settings().agent_provider == "openrouter"


def test_aimlapi_becomes_default_when_it_is_the_only_hosted_key(fresh):
    fresh.setenv("AIMLAPI_API_KEY", "aiml-test-key")
    fresh.setenv("OPENROUTER_API_KEY", "")  # blank line copied from .env.example
    assert settings_mod.get_settings().agent_provider == "aimlapi"
    p = get_llm_provider()
    assert p.base_url == "https://api.aimlapi.com/v1" and p.api_key == "aiml-test-key"


def test_aimlapi_request_goes_only_to_aimlapi_host_without_local_fields(fresh):
    fresh.setenv("AIMLAPI_API_KEY", "aiml-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return _ok()

    p = get_llm_provider(provider="aimlapi")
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
    assert req.url.scheme == "https" and req.url.host == "api.aimlapi.com"
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer aiml-test-key"
    body = json.loads(req.content)
    assert body["model"] == "openai/gpt-4.1-mini"  # routed ':free' chain ignored
    assert "chat_template_kwargs" not in body


def test_aimlapi_key_is_not_forwarded_on_redirect_to_foreign_host(fresh):
    """Real shared client: a redirect off api.aimlapi.com is never followed with the key."""
    fresh.setenv("AIMLAPI_API_KEY", "aiml-test-key")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "api.aimlapi.com":
            return httpx.Response(
                307, headers={"Location": "https://evil.example/v1/chat/completions"}
            )
        return _ok()

    real_client = httpx.AsyncClient
    fresh.setattr(http_client, "_client", None)
    fresh.setattr(
        http_client.httpx,
        "AsyncClient",
        functools.partial(real_client, transport=httpx.MockTransport(handler)),
    )
    p = get_llm_provider(provider="aimlapi")
    p.max_attempts = 1
    with pytest.raises(LLMError):
        asyncio.run(p.complete([LLMMessage(role="user", content="hi")]))
    assert seen and all(r.url.host == "api.aimlapi.com" for r in seen)
    fresh.setattr(http_client, "_client", None)


def test_aimlapi_listed_as_provider_card_with_live_key(fresh, tmp_path):
    from backend.api.routes import provider_keys
    from backend.api.routes.providers import _PROVIDER_DEFS, PROVIDER_ENV_KEYS

    card = next(p for p in _PROVIDER_DEFS if p["id"] == "aimlapi")
    assert card["name"] == "AI/ML API" and card["markets"] == ["AI"]
    assert PROVIDER_ENV_KEYS["AIMLAPI_API_KEY"] == "aimlapi"
    fresh.setattr(provider_keys, "_env_path", lambda: tmp_path / ".env")
    body = asyncio.run(
        provider_keys._put_provider_keys_impl({"AIMLAPI_API_KEY": "aiml-test-key"})
    )
    assert "AIMLAPI_API_KEY" in body["applied_live"]
    assert "AIMLAPI_API_KEY=aiml-test-key" in (tmp_path / ".env").read_text(
        encoding="utf-8"
    )


@pytest.mark.asyncio
async def test_aimlapi_preflight_is_a_supported_target():
    from backend.evaluation.provider_checks import provider_preflight
    from backend.services.llm.openai_compatible import OpenAICompatibleProvider

    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "openai/gpt-4.1-mini", "type": "openai/chat-completions"}
                ]
            },
        )

    provider = OpenAICompatibleProvider(
        base_url=AIMLAPI_BASE_URL,
        api_key="aiml-test-key",
        model="openai/gpt-4.1-mini",
        transport=httpx.MockTransport(handler),
    )
    result = await provider_preflight("aimlapi", provider, "openai/gpt-4.1-mini")
    assert result["status"] != "invalid_target"
    assert result["ready"] is True
    assert [r.url.host for r in seen] == ["api.aimlapi.com"]
