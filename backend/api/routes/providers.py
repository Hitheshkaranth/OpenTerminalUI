from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import time

from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter

from backend.api.deps import get_unified_fetcher
from backend.adapters.registry import get_adapter_registry
from backend.services.llm.factory import AIAPI_NETWORK_BASE_URL, AIMLAPI_BASE_URL, ATLASCLOUD_BASE_URL, MARTLLM_BASE_URL, QUICKSILVERPRO_BASE_URL, TRUSTEDROUTER_BASE_URL, VOIGHT_BASE_URL

router = APIRouter()
logger = logging.getLogger(__name__)

_PROVIDER_DEFS: list[dict[str, Any]] = [
    {
        "id": "kite",
        "name": "Zerodha Kite",
        "markets": ["NSE", "BSE"],
        "env_keys": ["KITE_API_KEY", "KITE_API_SECRET", "KITE_ACCESS_TOKEN"],
        "unlocks": ["Real-time NSE/BSE ticks", "Kite historical bars", "Holdings & positions import"],
    },
    {
        "id": "alpaca",
        "name": "Alpaca",
        "markets": ["US"],
        "env_keys": ["ALPACA_API_KEY", "ALPACA_SECRET_KEY"],
        "unlocks": ["US bars & quotes"],
    },
    {
        "id": "fmp",
        "name": "Financial Modeling Prep",
        "markets": ["US"],
        "env_keys": ["FMP_API_KEY"],
        "unlocks": ["US fundamentals", "Earnings & estimates", "Analyst consensus"],
    },
    {
        "id": "finnhub",
        "name": "Finnhub",
        "markets": ["US"],
        "env_keys": ["FINNHUB_API_KEY"],
        "unlocks": ["Real-time US ticks", "Company profiles", "US news"],
    },
    {
        "id": "fred",
        "name": "FRED",
        "markets": ["GLOBAL"],
        "env_keys": ["FRED_API_KEY"],
        "unlocks": ["Macro series", "Yield curve history"],
    },
    {
        "id": "yahoo",
        "name": "Yahoo Finance",
        "markets": ["GLOBAL"],
        "env_keys": [],
        "unlocks": ["Delayed quotes & history (fallback)"],
    },
    {
        "id": "nse",
        "name": "NSE India (public)",
        "markets": ["NSE"],
        "env_keys": [],
        "unlocks": ["Option chain", "Corporate actions", "Market status"],
    },
    {
        "id": "openrouter",
        "name": "OpenRouter",
        "markets": ["AI"],
        "env_keys": ["OPENROUTER_API_KEY"],
        "unlocks": ["AI research agent", "Debate mode"],
    },
    {
        "id": "aimlapi",
        "name": "AI/ML API",
        "markets": ["AI"],
        "env_keys": ["AIMLAPI_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=aimlapi)", "Debate mode"],
    },
    {
        "id": "martllm",
        "name": "MartLLM",
        "markets": ["AI"],
        "env_keys": ["MARTLLM_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=martllm)", "Debate mode"],
    },
    {
        "id": "atlascloud",
        "name": "Atlas Cloud",
        "markets": ["AI"],
        "env_keys": ["ATLASCLOUD_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=atlascloud)", "Debate mode"],
    },
    {
        "id": "trustedrouter",
        "name": "TrustedRouter",
        "markets": ["AI"],
        "env_keys": ["TRUSTEDROUTER_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=trustedrouter)", "Debate mode"],
    },
    {
        "id": "aiapi_network",
        "name": "AI API (aiapi.network)",
        "markets": ["AI"],
        "env_keys": ["AIAPI_NETWORK_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=aiapi_network)", "Debate mode"],
    },
    {
        "id": "voight",
        "name": "Voight",
        "markets": ["AI"],
        "env_keys": ["VOIGHT_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=voight)", "Debate mode"],
    },
    {
        "id": "quicksilverpro",
        "name": "QuickSilver Pro",
        "markets": ["AI"],
        "env_keys": ["QUICKSILVERPRO_API_KEY"],
        "unlocks": ["AI research agent (AGENT_PROVIDER=quicksilverpro)", "Debate mode"],
    },
    {
        "id": "lmstudio",
        "name": "LM Studio (local LLM)",
        "markets": ["AI"],
        "env_keys": ["LM_STUDIO_BASE_URL"],
        "unlocks": ["Local sentiment/emotion", "Local agent"],
    },
]

# Providers that have light network probes (others use health_snapshot only)
_PROBE_MAP: dict[str, Any] = {
    "yahoo": ("get_quotes", ["AAPL"]),
    "nse": ("get_market_status", []),
}

# Free providers (yahoo, nse) — "down" overall doesn't require them to be ok
_FREE_IDS = {"yahoo", "nse"}


# ---------------------------------------------------------------------------
# Public helpers
# ---------------------------------------------------------------------------

def _build_provider_env_keys() -> dict[str, str]:
    """Build env_name -> provider_id mapping from _PROVIDER_DEFS."""
    result: dict[str, str] = {}
    for pdef in _PROVIDER_DEFS:
        pid = pdef["id"]
        for key in pdef.get("env_keys", []):
            result[key] = pid
    return result


PROVIDER_ENV_KEYS: dict[str, str] = _build_provider_env_keys()


async def probe_provider(provider_id: str) -> dict[str, Any]:
    """Single-provider view of the SAME logic as /providers/status (real Kite/FMP/Finnhub
    probes, placeholder detection, health snapshot). Used by the Settings "Test" button.
    Unknown provider -> status "unconfigured" with last_error "unknown provider"."""
    checked_at = datetime.now(timezone.utc).isoformat()
    known = {p["id"] for p in _PROVIDER_DEFS}
    if provider_id not in known:
        return {"provider": provider_id, "status": "unconfigured", "last_error": "unknown provider",
                "checked_at": checked_at, "env_keys": [], "configured": False}
    full = await _providers_status_safe(refresh_llm=True)
    row = next((r for r in full["providers"] if r["id"] == provider_id), None)
    if row is None:  # pragma: no cover - defensive
        return {"provider": provider_id, "status": "degraded", "last_error": full.get("error"),
                "checked_at": checked_at, "env_keys": [], "configured": False}
    return {"provider": provider_id, "status": row["status"], "last_error": row["last_error"],
            "checked_at": full["checked_at"], "env_keys": row["env_keys"], "configured": row["configured"]}


# Values the installer / .env.example leave behind; a key holding one of these is not configured.
_PLACEHOLDER_VALUES = {"your-api-key-here", "your-api-key", "your_api_key", "change_me", "todo", "placeholder", "test-key", "xxx"}


def is_placeholder(value: str | None) -> bool:
    v = (value or "").strip().lower()
    return not v or v in _PLACEHOLDER_VALUES or v.startswith("your-") or v.startswith("your_")


# Prefixed aliases that get_settings() reads before the plain name.
ENV_KEY_ALIASES: dict[str, str] = {
    name: f"OPENTERMINALUI_{name}"
    for name in ("FMP_API_KEY", "FINNHUB_API_KEY", "FRED_API_KEY", "OPENROUTER_API_KEY", "AIMLAPI_API_KEY", "MARTLLM_API_KEY", "ATLASCLOUD_API_KEY", "TRUSTEDROUTER_API_KEY", "AIAPI_NETWORK_API_KEY", "VOIGHT_API_KEY", "QUICKSILVERPRO_API_KEY", "LM_STUDIO_BASE_URL")
}


def _env_key(key: str) -> str | None:
    alias = ENV_KEY_ALIASES.get(key)
    value = (os.getenv(alias) if alias else None) or os.getenv(key)
    if value or key not in {"AIAPI_NETWORK_API_KEY", "VOIGHT_API_KEY", "QUICKSILVERPRO_API_KEY"}:
        return value
    # The agent also takes these keys from settings.yaml, so the card has to see them there.
    try:
        from backend.config.settings import get_settings
        return getattr(get_settings(), key.lower(), None)
    except Exception:
        return None


def _is_configured(provider: dict[str, Any]) -> bool:
    for key in provider["env_keys"]:
        if is_placeholder(_env_key(key)):
            return False
    return True


def _build_provider_list(probe_results: dict[str, dict[str, Any]], health: dict[str, dict[str, Any]], lm_studio_enabled: bool) -> list[dict[str, Any]]:
    providers: list[dict[str, Any]] = []
    for pdef in _PROVIDER_DEFS:
        pid = pdef["id"]
        configured = _is_configured(pdef)

        # Special: lmstudio also checks LM_STUDIO_ENABLED
        if pid == "lmstudio" and configured:
            configured = lm_studio_enabled

        # Determine last_success_at and last_error from health_snapshot
        hs_key = pid
        hs_entry = health.get(hs_key, {})
        last_success_at = hs_entry.get("last_success_at")
        last_error = hs_entry.get("last_error")
        probe_error = (probe_results.get(pid) or {}).get("error")
        if pid in {"openrouter", "aimlapi", "martllm", "atlascloud", "trustedrouter", "aiapi_network", "voight", "quicksilverpro"} and pid in probe_results:
            last_error = probe_error
        elif probe_error:
            last_error = probe_error
        health_available = hs_entry.get("available", False)

        probe = probe_results.get(pid)

        # Determine status
        if not configured:
            status = "unconfigured"
            # An unconfigured provider cannot have served data; don't echo a stale/bogus timestamp.
            last_success_at = None
        elif pid in {"openrouter", "aimlapi", "martllm", "atlascloud", "trustedrouter", "aiapi_network", "voight", "quicksilverpro"} and probe:
            status = probe["status"]
        elif probe and probe.get("status") == "ok":
            status = "ok"
        elif (probe and probe.get("status") in ("down",)) or (hs_entry and hs_entry.get("available") is False):
            status = "down"
        elif health_available and last_success_at:
            status = "ok"
        else:
            status = "degraded"

        providers.append({
            "id": pid,
            "name": pdef["name"],
            "markets": list(pdef["markets"]),
            "configured": configured,
            "status": status,
            "last_success_at": last_success_at,
            "last_error": last_error,
            "unlocks": list(pdef["unlocks"]),
            "env_keys": list(pdef["env_keys"]),
        })
    return providers


def _compute_overall(providers: list[dict[str, Any]]) -> str:
    configured = [p for p in providers if p["configured"]]
    if not configured:
        return "ok"
    if all(p["status"] == "ok" for p in configured):
        return "ok"
    # "down" if all configured non-free providers are down
    non_free_configured = [p for p in configured if p["id"] not in _FREE_IDS]
    if non_free_configured and all(p["status"] == "down" for p in non_free_configured):
        return "down"
    return "degraded"


class _ProbeFailure(RuntimeError):
    """A probe failure whose message is ours and safe to show to the client."""


async def _light_probe(name: str, coro) -> dict[str, Any]:
    try:
        await asyncio.wait_for(coro, timeout=2.0)
        return {"status": "ok"}
    except asyncio.TimeoutError:
        return {"status": "down", "error": f"{name} probe timed out (2s)"}
    except _ProbeFailure as exc:
        return {"status": "down", "error": str(exc)[:160]}
    except Exception as exc:
        logger.warning("Provider probe %s failed", name, exc_info=True)
        return {"status": "down", "error": f"{name} probe failed ({type(exc).__name__})"}


# One entry per provider; credentials and URLs are retained only as a digest.
_LLM_PROBE_CACHE: dict[str, tuple[str, float, dict[str, Any]]] = {}


async def _llm_key_probe(name: str, key: str, url: str, refresh: bool = False) -> dict[str, Any]:
    digest = hashlib.sha256((key + "\0" + url).encode()).hexdigest()
    cached = _LLM_PROBE_CACHE.get(name)
    if not refresh and cached and cached[0] == digest and time.monotonic() < cached[1]:
        return cached[2]

    status_code = None

    async def request() -> None:
        nonlocal status_code
        async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
            # Only the status matters: don't download the body (MartLLM's model list is large).
            async with client.stream("GET", url, headers={"Authorization": f"Bearer {key}"}) as response:
                status_code = response.status_code

    result = await _light_probe(name, request())
    if status_code == 401:
        result = {"status": "down", "error": f"{name} rejected the API key (HTTP 401)"}
    elif status_code is not None and status_code != 200:
        result = {"status": "degraded", "error": f"Could not verify the {name} key (HTTP {status_code})"}
    _LLM_PROBE_CACHE[name] = (digest, time.monotonic() + 300, result)
    return result


@router.get("/providers/status")
async def providers_status() -> dict[str, Any]:
    return await _providers_status_safe()


async def _providers_status_safe(refresh_llm: bool = False) -> dict[str, Any]:
    """Contract 2. Never raises: on internal failure every provider is reported as
    degraded/unconfigured and the error string is attached at the top level."""
    try:
        return await _providers_status_impl(refresh_llm=refresh_llm)
    except Exception:  # pragma: no cover - defensive
        logger.exception("Provider status check failed")
        providers = _build_provider_list({}, {}, False)
        for row in providers:
            if row["configured"]:
                row["status"] = "degraded"
        return {
            "checked_at": datetime.now(timezone.utc).isoformat(),
            "overall": "degraded",
            "providers": providers,
            "error": "Provider status check failed",
        }


async def _providers_status_impl(refresh_llm: bool = False) -> dict[str, Any]:
    openrouter_base_url = "https://openrouter.ai/api/v1"
    try:
        from backend.config.settings import get_settings
        settings = get_settings()
        lm_studio_enabled = settings.lm_studio_enabled
        openrouter_base_url = settings.openrouter_base_url
    except Exception:
        lm_studio_enabled = os.getenv("LM_STUDIO_ENABLED", "true").lower() in ("1", "true", "yes", "on")

    health = get_adapter_registry().health_snapshot()

    fetcher = await get_unified_fetcher()

    # Build probes
    probe_tasks: list[tuple[str, asyncio.Task[dict[str, Any]]]] = []

    # yahoo probe
    yahoo_probing = asyncio.ensure_future(
        _light_probe("yahoo", fetcher.yahoo.get_quotes(["AAPL"]))
    )
    probe_tasks.append(("yahoo", yahoo_probing))

    # nse probe
    nse_probing = asyncio.ensure_future(
        _light_probe("nse", fetcher.nse.get_market_status())
    )
    probe_tasks.append(("nse", nse_probing))

    # fmp probe (if configured)
    fmp_key = os.getenv("FMP_API_KEY") or os.getenv("OPENTERMINALUI_FMP_API_KEY")
    if not is_placeholder(fmp_key):
        fmp_probing = asyncio.ensure_future(
            _light_probe("fmp", fetcher.fmp.get_quote("AAPL"))
        )
        probe_tasks.append(("fmp", fmp_probing))

    # finnhub probe (if configured)
    finnhub_key = os.getenv("FINNHUB_API_KEY") or os.getenv("OPENTERMINALUI_FINNHUB_API_KEY")
    if not is_placeholder(finnhub_key):
        finnhub_probing = asyncio.ensure_future(
            _light_probe("finnhub", fetcher.finnhub.get_company_profile("AAPL"))
        )
        probe_tasks.append(("finnhub", finnhub_probing))

    # kite probe (if configured): /user/profile is the cheapest authenticated call.
    # KiteClient._get returns {} on 401/403, which is exactly the "token expired" case.
    kite_token = os.getenv("KITE_ACCESS_TOKEN")
    if not is_placeholder(os.getenv("KITE_API_KEY")) and not is_placeholder(kite_token):
        async def _kite_profile_ok() -> None:
            from backend.core.kite_client import KiteClient

            client = KiteClient()
            try:
                profile = await client.get_profile(kite_token)
            finally:
                try:
                    await client.close()
                except Exception:
                    pass
            if not profile:
                raise _ProbeFailure("Kite rejected the access token (it expires daily)")

        probe_tasks.append(("kite", asyncio.ensure_future(_light_probe("kite", _kite_profile_ok()))))

    for pid, name, url in (
        ("openrouter", "OpenRouter", openrouter_base_url.rstrip("/") + "/key"),
        ("aimlapi", "AI/ML API", AIMLAPI_BASE_URL + "/billing/balance"),
        ("martllm", "MartLLM", MARTLLM_BASE_URL + "/models"),
        ("atlascloud", "Atlas Cloud", ATLASCLOUD_BASE_URL + "/models"),
        # TrustedRouter's model list is public, so /models would accept any key.
        ("trustedrouter", "TrustedRouter", TRUSTEDROUTER_BASE_URL + "/key"),
        ("aiapi_network", "AI API (aiapi.network)", AIAPI_NETWORK_BASE_URL + "/models"),
        # Voight's model list is public too.
        ("voight", "Voight", VOIGHT_BASE_URL + "/key"),
        ("quicksilverpro", "QuickSilver Pro", QUICKSILVERPRO_BASE_URL + "/models"),
    ):
        key = _env_key(pid.upper() + "_API_KEY")
        if not is_placeholder(key):
            probe_tasks.append((pid, asyncio.ensure_future(
                _llm_key_probe(name, key, url, refresh=refresh_llm)
            )))

    # Run all probes concurrently
    probe_results: dict[str, dict[str, Any]] = {}
    if probe_tasks:
        results = await asyncio.gather(*[t for _, t in probe_tasks], return_exceptions=True)
        for (name, _), result in zip(probe_tasks, results):
            if isinstance(result, Exception):
                probe_results[name] = {"status": "down"}
            else:
                probe_results[name] = result
    # If no probes were run (no tasks), probe_results stays empty

    providers = _build_provider_list(probe_results, health, lm_studio_enabled)
    overall = _compute_overall(providers)

    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "overall": overall,
        "providers": providers,
    }