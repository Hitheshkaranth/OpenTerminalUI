from __future__ import annotations

from backend.config.settings import get_settings
from backend.services.llm.base import LLMError
from backend.services.llm.openai_compatible import OpenAICompatibleProvider

AGENT_PROVIDERS = ("openrouter", "openai", "lmstudio", "gemini", "aimlapi", "martllm", "atlascloud", "trustedrouter", "aiapi_network", "voight", "quicksilverpro")

# Fixed on purpose: the AI/ML API key is only ever sent to this host.
AIMLAPI_BASE_URL = "https://api.aimlapi.com/v1"
# Fixed on purpose: the MartLLM key is only ever sent to this host.
MARTLLM_BASE_URL = "https://api.martllm.com/v1"
# Fixed on purpose: the Atlas Cloud key is only ever sent to this host.
ATLASCLOUD_BASE_URL = "https://api.atlascloud.ai/v1"
# Fixed on purpose: the TrustedRouter key is only ever sent to this host.
TRUSTEDROUTER_BASE_URL = "https://api.trustedrouter.com/v1"
# Fixed on purpose: the AI API key is only ever sent to this host.
AIAPI_NETWORK_BASE_URL = "https://api.aiapi.network/v1"
# Fixed on purpose: the Voight key is only ever sent to this host.
VOIGHT_BASE_URL = "https://gateway.voight.xyz/v1"
# Fixed on purpose: the QuickSilver Pro key is only ever sent to this host.
QUICKSILVERPRO_BASE_URL = "https://api.quicksilverpro.io/v1"
QUICKSILVERPRO_DEFAULT_MODEL = "deepseek-v4.1-flash-1214"


def default_model_for(provider: str | None, settings) -> str:
    """Model used when a request names none. LM Studio, AI/ML API, MartLLM, Atlas Cloud, TrustedRouter, AI API,
    Voight and QuickSilver Pro have their own model setting because AGENT_MODEL holds OpenRouter ids (e.g. ':free') they do not serve."""
    name = (provider or settings.agent_provider or "openrouter").lower()
    if name == "lmstudio":
        return settings.lm_studio_model
    if name == "aimlapi":
        return settings.aimlapi_model
    if name == "martllm":
        return settings.martllm_model
    if name == "atlascloud":
        return settings.atlascloud_model
    if name == "trustedrouter":
        return settings.trustedrouter_model
    if name == "aiapi_network":
        return settings.aiapi_network_model
    if name == "voight":
        return settings.voight_model
    if name == "quicksilverpro":
        return settings.quicksilverpro_model
    return settings.agent_model


def get_llm_provider(
    *, provider: str | None = None, model: str | None = None,
    api_key: str | None = None,
) -> OpenAICompatibleProvider:
    """Build an OpenAI-compatible provider for the agent from settings + overrides."""
    settings = get_settings()
    provider = (provider or settings.agent_provider or "openrouter").lower()
    timeout = settings.agent_timeout_seconds

    if provider == "openrouter":
        return OpenAICompatibleProvider(
            base_url=settings.openrouter_base_url,
            api_key=api_key or settings.openrouter_api_key,
            model=model or settings.agent_model,
            timeout=timeout,
            extra_headers={
                "HTTP-Referer": "https://openterminalui.local",
                "X-Title": "OpenTerminalUI Agent",
            },
            # Free models are flaky (429/404); try the configured free chain.
            fallback_models=[] if settings.agent_disable_model_fallbacks else [
                m for m in (settings.agent_fallback_models or []) if m != (model or settings.agent_model)
            ],
        )
    if provider == "openai":
        return OpenAICompatibleProvider(
            base_url="https://api.openai.com/v1",
            api_key=api_key or settings.openai_api_key,
            model=model or settings.agent_model,
            timeout=timeout,
        )
    if provider == "lmstudio":
        return OpenAICompatibleProvider(
            base_url=settings.lm_studio_base_url,
            api_key=api_key or settings.lm_studio_api_key or None,
            model=model or settings.lm_studio_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids would 404 on a local server.
            honor_model_chain=False,
        )
    if provider == "gemini":
        return OpenAICompatibleProvider(
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            api_key=api_key or settings.gemini_api_key,
            model=model or settings.agent_model,
            timeout=timeout,
        )
    if provider == "aimlapi":
        return OpenAICompatibleProvider(
            base_url=AIMLAPI_BASE_URL,
            api_key=api_key or settings.aimlapi_api_key,
            model=model or settings.aimlapi_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not AI/ML API model ids.
            honor_model_chain=False,
        )
    if provider == "martllm":
        return OpenAICompatibleProvider(
            base_url=MARTLLM_BASE_URL,
            api_key=api_key or settings.martllm_api_key,
            model=model or settings.martllm_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not MartLLM model ids.
            honor_model_chain=False,
        )
    if provider == "atlascloud":
        return OpenAICompatibleProvider(
            base_url=ATLASCLOUD_BASE_URL,
            api_key=api_key or settings.atlascloud_api_key,
            model=model or settings.atlascloud_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not Atlas Cloud model ids.
            honor_model_chain=False,
        )
    if provider == "trustedrouter":
        return OpenAICompatibleProvider(
            base_url=TRUSTEDROUTER_BASE_URL,
            api_key=api_key or settings.trustedrouter_api_key,
            model=model or settings.trustedrouter_model,
            timeout=timeout,
            extra_headers={"X-Title": "OpenTerminalUI Agent"},
            # The router's ":free" OpenRouter ids are not TrustedRouter model ids.
            honor_model_chain=False,
        )
    if provider == "aiapi_network":
        return OpenAICompatibleProvider(
            base_url=AIAPI_NETWORK_BASE_URL,
            api_key=api_key or settings.aiapi_network_api_key,
            model=model or settings.aiapi_network_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not AI API model ids.
            honor_model_chain=False,
        )
    if provider == "voight":
        return OpenAICompatibleProvider(
            base_url=VOIGHT_BASE_URL,
            api_key=api_key or settings.voight_api_key,
            model=model or settings.voight_model,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not Voight model ids.
            honor_model_chain=False,
        )
    if provider == "quicksilverpro":
        chosen = model or settings.quicksilverpro_model
        return OpenAICompatibleProvider(
            base_url=QUICKSILVERPRO_BASE_URL,
            api_key=api_key or settings.quicksilverpro_api_key,
            model=chosen,
            timeout=timeout,
            # The router's ":free" OpenRouter ids are not QuickSilver Pro model ids.
            honor_model_chain=False,
            # Only for the default model: some other models always reason and reject the field.
            no_thinking_options=(
                {"reasoning": {"enabled": False}} if chosen == QUICKSILVERPRO_DEFAULT_MODEL else None
            ),
        )
    raise LLMError(f"Unknown agent provider: {provider}")
