from __future__ import annotations

import json

import httpx
import pytest

from backend.config.settings import get_settings
from backend.services.llm.base import LLMMessage
from backend.services.llm.factory import default_model_for, get_llm_provider


@pytest.fixture
def fresh(monkeypatch):
    for name in ("AGENT_PROVIDER", "AGENT_MODEL", "INFRON_API_KEY", "INFRON_MODEL",
                 "AIMLAPI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"):
        for prefix in ("", "OPENTERMINALUI_"):
            monkeypatch.delenv(prefix + name, raising=False)
    get_settings.cache_clear()
    yield monkeypatch
    get_settings.cache_clear()


def test_infron_requires_explicit_selection_and_its_own_key(fresh):
    fresh.setenv("OPENROUTER_API_KEY", "unrelated")
    fresh.setenv("OPENAI_API_KEY", "unrelated")
    assert get_llm_provider(provider="infron").api_key is None
    fresh.setenv("INFRON_API_KEY", "plain")
    fresh.setenv("OPENTERMINALUI_INFRON_API_KEY", "prefixed")
    fresh.setenv("INFRON_MODEL", "qwen/qwen3.6-plus")
    get_settings.cache_clear()
    settings = get_settings()
    assert settings.agent_provider == "openrouter"
    assert default_model_for("infron", settings) == "qwen/qwen3.6-plus"
    provider = get_llm_provider(provider="infron")
    assert provider.api_key == "prefixed"
    assert provider.model == "qwen/qwen3.6-plus"


@pytest.mark.asyncio
async def test_infron_keeps_the_qualified_chat_model_and_ignores_the_free_chain(fresh):
    fresh.setenv("AGENT_PROVIDER", "infron")
    fresh.setenv("INFRON_API_KEY", "test-infron")
    fresh.setenv("AGENT_MODEL", "unrelated/model:free")
    provider = get_llm_provider()
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": "ok"}}]})

    provider._transport = httpx.MockTransport(handle)
    reply = await provider.complete([LLMMessage(role="user", content="test")],
                                    models=["unrelated/model:free"], disable_thinking=True)
    assert reply.content == "ok"
    request, = requests
    assert str(request.url) == "https://llm.onerouter.pro/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-infron"
    payload = json.loads(request.content)
    assert payload["model"] == "deepseek/deepseek-v4-flash"
    assert "chat_template_kwargs" not in payload
