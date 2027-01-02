from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import pytest
import httpx
from types import SimpleNamespace


@pytest.fixture(autouse=True)
def llm_transport(monkeypatch):
    """Existing status fixtures may configure LLM keys; never contact their hosts."""
    from backend.api.routes import providers as mod

    mod._LLM_PROBE_CACHE.clear()
    client = httpx.AsyncClient
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(200)

    transport = httpx.MockTransport(respond)
    monkeypatch.setattr(mod.httpx, "AsyncClient", lambda **kw: client(
        **kw, transport=transport))
    yield calls
    mod._LLM_PROBE_CACHE.clear()


# Ensure repo root is on sys.path
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


class _FakeProbe:
    """Async methods that return immediately."""
    async def get_quotes(self, *a, **k):
        return []
    async def get_market_status(self, *a, **k):
        return {}
    async def get_quote(self, *a, **k):
        return {}
    async def get_company_profile(self, *a, **k):
        return {}


class _FakeFetcher:
    yahoo = _FakeProbe()
    nse = _FakeProbe()
    fmp = _FakeProbe()
    finnhub = _FakeProbe()
    kite = _FakeProbe()


class TestProvidersStatusShape:
    """Test that the providers_status function returns the correct Contract-2 shape."""

    @pytest.fixture(autouse=True)
    def _patch(self, monkeypatch):
        async def _mock():
            return _FakeFetcher()
        monkeypatch.setattr("backend.api.routes.providers.get_unified_fetcher", _mock)
        monkeypatch.setenv("FMP_API_KEY", "")
        monkeypatch.setenv("FINNHUB_API_KEY", "")

    def test_all_provider_ids_present_in_order(self):
        from backend.api.routes.providers import providers_status

        import time
        start = time.monotonic()
        result = asyncio.run(providers_status())
        elapsed = time.monotonic() - start

        # Top-level keys
        assert "checked_at" in result
        assert "overall" in result
        assert "providers" in result

        # Ordering of ids
        ids = [p["id"] for p in result["providers"]]
        expected_ids = ["kite", "alpaca", "fmp", "finnhub", "fred", "yahoo", "nse", "openrouter", "aimlapi", "martllm", "atlascloud", "trustedrouter", "aiapi_network", "voight", "quicksilverpro", "lmstudio"]
        assert ids == expected_ids

        # Each provider has all Contract-2 keys
        required_keys = {"id", "name", "markets", "configured", "status", "last_success_at", "last_error", "unlocks", "env_keys"}
        for p in result["providers"]:
            assert required_keys.issubset(set(p.keys())), f"Missing keys on {p['id']}: {required_keys - set(p.keys())}"

        # yahoo and nse are always configured (no env_keys)
        yahoo = next(p for p in result["providers"] if p["id"] == "yahoo")
        nse = next(p for p in result["providers"] if p["id"] == "nse")
        assert yahoo["configured"] is True
        assert nse["configured"] is True
        assert yahoo["env_keys"] == []
        assert nse["env_keys"] == []

        # Hanging probe timeout: < 3s
        assert elapsed < 3.0


class TestProvidersStatusConfiguredFlags:
    @pytest.fixture(autouse=True)
    def _patch(self, monkeypatch):
        async def _mock():
            return _FakeFetcher()
        monkeypatch.setattr("backend.api.routes.providers.get_unified_fetcher", _mock)
        monkeypatch.setenv("KITE_API_KEY", "k1")
        monkeypatch.setenv("KITE_API_SECRET", "s1")
        monkeypatch.setenv("KITE_ACCESS_TOKEN", "t1")
        monkeypatch.setenv("ALPACA_API_KEY", "a1")
        monkeypatch.setenv("ALPACA_SECRET_KEY", "b1")
        monkeypatch.setenv("FMP_API_KEY", "f1")
        monkeypatch.setenv("FINNHUB_API_KEY", "fn1")
        monkeypatch.setenv("FRED_API_KEY", "r1")
        monkeypatch.setenv("OPENROUTER_API_KEY", "o1")
        monkeypatch.setenv("AIMLAPI_API_KEY", "ai1")
        monkeypatch.setenv("MARTLLM_API_KEY", "m1")
        monkeypatch.setenv("ATLASCLOUD_API_KEY", "a1")
        monkeypatch.setenv("TRUSTEDROUTER_API_KEY", "tr1")
        monkeypatch.setenv("AIAPI_NETWORK_API_KEY", "ap1")
        monkeypatch.setenv("VOIGHT_API_KEY", "vo1")
        monkeypatch.setenv("QUICKSILVERPRO_API_KEY", "qp1")
        monkeypatch.setenv("LM_STUDIO_BASE_URL", "http://localhost:1234/v1")

    def test_all_configured_when_keys_set(self):
        from backend.api.routes.providers import providers_status

        result = asyncio.run(providers_status())
        for p in result["providers"]:
            assert p["configured"] is True

    def test_unconfigured_when_keys_missing(self, monkeypatch):
        from backend.api.routes.providers import providers_status

        # Unset all keys
        for key in ["KITE_API_KEY", "KITE_API_SECRET", "KITE_ACCESS_TOKEN",
                     "ALPACA_API_KEY", "ALPACA_SECRET_KEY",
                     "FMP_API_KEY", "FINNHUB_API_KEY",
                     "FRED_API_KEY", "OPENROUTER_API_KEY", "AIMLAPI_API_KEY", "MARTLLM_API_KEY", "ATLASCLOUD_API_KEY", "TRUSTEDROUTER_API_KEY", "AIAPI_NETWORK_API_KEY", "VOIGHT_API_KEY", "QUICKSILVERPRO_API_KEY", "LM_STUDIO_BASE_URL"]:
            monkeypatch.delenv(key, raising=False)

        result = asyncio.run(providers_status())
        kite = next(p for p in result["providers"] if p["id"] == "kite")
        assert kite["configured"] is False

    def test_prefixed_alias_counts_as_configured(self, monkeypatch):
        from backend.api.routes.providers import providers_status

        for key in ["AIMLAPI_API_KEY", "OPENROUTER_API_KEY", "KITE_API_KEY"]:
            monkeypatch.delenv(key, raising=False)
        monkeypatch.setenv("OPENTERMINALUI_AIMLAPI_API_KEY", "a1")
        monkeypatch.setenv("OPENTERMINALUI_OPENROUTER_API_KEY", "o1")
        # Kite has no prefixed alias in settings, so this must not count.
        monkeypatch.setenv("OPENTERMINALUI_KITE_API_KEY", "k1")

        result = asyncio.run(providers_status())
        rows = {p["id"]: p for p in result["providers"]}
        assert rows["aimlapi"]["configured"] is True
        assert rows["openrouter"]["configured"] is True
        assert rows["kite"]["configured"] is False


class TestProvidersStatusProbeTimeout:
    """A hanging probe should still return in < 3s due to asyncio.wait_for timeout."""

    @pytest.fixture(autouse=True)
    def _patch(self, monkeypatch):
        class _HangYahoo:
            async def get_quotes(self, *a, **k):
                await asyncio.sleep(10)
                return {}

        class _HangNSE:
            async def get_market_status(self, *a, **k):
                await asyncio.sleep(10)
                return {}

        class _HangFetcher:
            yahoo = _HangYahoo()
            nse = _HangNSE()
            fmp = _FakeProbe()
            finnhub = _FakeProbe()
            kite = _FakeProbe()

        async def _mock():
            return _HangFetcher()

        monkeypatch.setattr("backend.api.routes.providers.get_unified_fetcher", _mock)

    def test_hanging_probe_returns_fast(self, monkeypatch):
        monkeypatch.setenv("FMP_API_KEY", "")
        monkeypatch.setenv("FINNHUB_API_KEY", "")

        from backend.api.routes.providers import providers_status

        import time
        start = time.monotonic()
        result = asyncio.run(providers_status())
        elapsed = time.monotonic() - start

        assert elapsed < 3.0, f"providers_status took {elapsed:.2f}s, expected < 3s"
        assert "providers" in result
        assert "overall" in result
        assert "checked_at" in result


class TestProvidersStatusWithError:
    """Internal errors should be caught and return degraded."""

    @pytest.fixture(autouse=True)
    def _patch(self, monkeypatch):
        from backend.adapters import registry as reg_mod

        def _raise():
            raise RuntimeError("boom")

        monkeypatch.setattr(reg_mod, "get_adapter_registry", _raise)
        monkeypatch.setenv("FMP_API_KEY", "")
        monkeypatch.setenv("FINNHUB_API_KEY", "")

        async def _mock():
            return _FakeFetcher()

        monkeypatch.setattr("backend.api.routes.providers.get_unified_fetcher", _mock)

    def test_error_returns_degraded(self, monkeypatch):
        from backend.api.routes.providers import providers_status

        result = asyncio.run(providers_status())
        assert "providers" in result
        assert "overall" in result

def test_kite_reports_down_when_token_rejected(monkeypatch):
    """An expired KITE_ACCESS_TOKEN must surface as down with an actionable error,
    not as OK inferred from the adapter slot's fallback success."""
    import asyncio

    from backend.api.routes import providers as mod
    from backend.core import kite_client as kc

    monkeypatch.setenv("KITE_API_KEY", "k")
    monkeypatch.setenv("KITE_API_SECRET", "s")
    monkeypatch.setenv("KITE_ACCESS_TOKEN", "expired")

    async def rejected(self, token):
        return {}

    async def noop_close(self):
        return None

    monkeypatch.setattr(kc.KiteClient, "get_profile", rejected)
    monkeypatch.setattr(kc.KiteClient, "close", noop_close)

    class FakeYahoo:
        async def get_quotes(self, syms):
            return []

    class FakeNse:
        async def get_market_status(self):
            return {}

    class FakeKeyed:
        async def get_quote(self, sym):
            return {}

        async def get_company_profile(self, sym):
            return {}

    class FakeFetcher:
        yahoo = FakeYahoo()
        nse = FakeNse()
        fmp = FakeKeyed()
        finnhub = FakeKeyed()

    async def fake_fetcher():
        return FakeFetcher()

    monkeypatch.setattr(mod, "get_unified_fetcher", fake_fetcher)

    class Reg:
        def health_snapshot(self):
            return {"kite": {"available": True, "last_success_at": "2026-01-01T00:00:00+00:00", "last_error": None}}

    monkeypatch.setattr(mod, "get_adapter_registry", lambda: Reg())
    out = asyncio.run(mod.providers_status())
    assert "error" not in out, out.get("error")
    kite = next(p for p in out["providers"] if p["id"] == "kite")
    assert kite["status"] == "down"
    assert "access token" in (kite["last_error"] or "")


def test_placeholder_keys_are_not_configured(monkeypatch):
    from backend.api.routes import providers as mod

    monkeypatch.setenv("FINNHUB_API_KEY", "your-api-key")
    monkeypatch.setenv("FMP_API_KEY", "REALKEY123")
    rows = mod._build_provider_list({}, {}, False)
    by_id = {r["id"]: r for r in rows}
    assert by_id["finnhub"]["configured"] is False and by_id["finnhub"]["status"] == "unconfigured"
    assert by_id["fmp"]["configured"] is True
    assert mod.is_placeholder("CHANGE_ME") and mod.is_placeholder("") and not mod.is_placeholder("sk-or-abc")


def test_probe_provider_uses_real_status_logic(monkeypatch):
    """The Settings 'Test' button must not report Kite OK just because keys exist."""
    import asyncio

    from backend.api.routes import providers as mod

    async def fake_status(**kwargs):
        return {"checked_at": "2026-01-01T00:00:00+00:00", "overall": "degraded", "providers": [
            {"id": "kite", "status": "down", "last_error": "Kite rejected the access token (it expires daily)",
             "configured": True, "env_keys": ["KITE_API_KEY"]}]}

    monkeypatch.setattr(mod, "_providers_status_safe", fake_status)
    out = asyncio.run(mod.probe_provider("kite"))
    assert out["status"] == "down" and "access token" in out["last_error"]
    assert asyncio.run(mod.probe_provider("nope"))["last_error"] == "unknown provider"


@pytest.mark.parametrize("pid,path", [
    ("openrouter", "https://router.example/v1/key"),
    ("aimlapi", "https://api.aimlapi.com/v1/billing/balance"),
    ("martllm", "https://api.martllm.com/v1/models"),
    ("atlascloud", "https://api.atlascloud.ai/v1/models"),
    ("trustedrouter", "https://api.trustedrouter.com/v1/key"),
    ("aiapi_network", "https://api.aiapi.network/v1/models"),
    ("voight", "https://gateway.voight.xyz/v1/key"),
    ("quicksilverpro", "https://api.quicksilverpro.io/v1/models"),
])
@pytest.mark.parametrize("code,expected", [(200, "ok"), (401, "down"), (403, "degraded"), (404, "degraded"), (302, "degraded"), ("timeout", "down"), ("network", "down")])
def test_llm_key_probes(monkeypatch, pid, path, code, expected):
    from backend.api.routes import providers as mod
    from backend.config import settings as config

    monkeypatch.setattr(config, "get_settings", lambda: SimpleNamespace(
        lm_studio_enabled=False, openrouter_base_url="https://router.example/v1/"))
    async def fetcher():
        return _FakeFetcher()
    monkeypatch.setattr(mod, "get_unified_fetcher", fetcher)
    monkeypatch.setattr(mod, "get_adapter_registry", lambda: SimpleNamespace(health_snapshot=lambda: {}))
    for name in ("openrouter", "aimlapi", "martllm", "atlascloud", "trustedrouter", "aiapi_network", "voight", "quicksilverpro"):
        for prefix in ("", "OPENTERMINALUI_"):
            monkeypatch.delenv(prefix + name.upper() + "_API_KEY", raising=False)
    monkeypatch.setenv(pid.upper() + "_API_KEY", "plain-secret")
    monkeypatch.setenv("OPENTERMINALUI_" + pid.upper() + "_API_KEY", "alias-secret")
    monkeypatch.setenv("KITE_API_KEY", "")
    calls = []
    def respond(request):
        calls.append(request)
        assert str(request.url) == path
        assert request.method == "GET"
        assert request.headers["Authorization"] == "Bearer alias-secret"
        if code == "timeout":
            raise httpx.ReadTimeout("alias-secret response body", request=request)
        if code == "network":
            raise httpx.ConnectError("alias-secret", request=request)
        return httpx.Response(code, text="alias-secret", headers={"Location": "https://other.example"})
    # Recover the real class from the module (the autouse fixture replaces its attribute).
    from httpx._client import AsyncClient
    monkeypatch.setattr(mod.httpx, "AsyncClient", lambda **kw: AsyncClient(
        **kw, transport=httpx.MockTransport(respond)))

    async def check():
        first = await mod.providers_status()
        row = next(p for p in first["providers"] if p["id"] == pid)
        assert row["status"] == expected
        assert "secret" not in str(first)
        if isinstance(code, int) and code != 200:
            assert f"HTTP {code}" in row["last_error"]
        await mod.providers_status()
        assert len(calls) == 1
        tested = await mod.probe_provider(pid)
        assert tested["status"] == expected
        assert len(calls) == 2
        monkeypatch.setenv("OPENTERMINALUI_" + pid.upper() + "_API_KEY", "your-api-key")
        out = await mod.providers_status()
        assert next(p for p in out["providers"] if p["id"] == pid)["status"] == "unconfigured"
        assert len(calls) == 2
    asyncio.run(check())


def test_aiapi_network_key_from_settings_yaml_is_configured_and_probed(monkeypatch, llm_transport):
    from backend.api.routes import providers as mod
    from backend.config import settings as config

    monkeypatch.setattr(config, "get_settings", lambda: SimpleNamespace(
        lm_studio_enabled=False, openrouter_base_url="https://router.example/v1",
        aiapi_network_api_key="yaml-secret"))
    async def fetcher():
        return _FakeFetcher()
    monkeypatch.setattr(mod, "get_unified_fetcher", fetcher)
    monkeypatch.setattr(mod, "get_adapter_registry", lambda: SimpleNamespace(health_snapshot=lambda: {}))
    for name in ("OPENROUTER", "AIMLAPI", "MARTLLM", "ATLASCLOUD", "TRUSTEDROUTER", "AIAPI_NETWORK", "VOIGHT", "QUICKSILVERPRO"):
        for prefix in ("", "OPENTERMINALUI_"):
            monkeypatch.delenv(f"{prefix}{name}_API_KEY", raising=False)
    monkeypatch.setenv("KITE_API_KEY", "")

    out = asyncio.run(mod.providers_status())

    row = next(p for p in out["providers"] if p["id"] == "aiapi_network")
    assert row["configured"] is True and row["status"] == "ok"
    assert "yaml-secret" not in str(out)
    [request] = llm_transport
    assert str(request.url) == "https://api.aiapi.network/v1/models"
    assert request.headers["Authorization"] == "Bearer yaml-secret"


def test_voight_key_from_settings_yaml_is_configured_and_probed(monkeypatch, llm_transport):
    from backend.api.routes import providers as mod
    from backend.config import settings as config

    monkeypatch.setattr(config, "get_settings", lambda: SimpleNamespace(
        lm_studio_enabled=False, openrouter_base_url="https://router.example/v1",
        voight_api_key="yaml-secret"))
    async def fetcher():
        return _FakeFetcher()
    monkeypatch.setattr(mod, "get_unified_fetcher", fetcher)
    monkeypatch.setattr(mod, "get_adapter_registry", lambda: SimpleNamespace(health_snapshot=lambda: {}))
    for name in ("OPENROUTER", "AIMLAPI", "MARTLLM", "ATLASCLOUD", "TRUSTEDROUTER", "AIAPI_NETWORK", "VOIGHT", "QUICKSILVERPRO"):
        for prefix in ("", "OPENTERMINALUI_"):
            monkeypatch.delenv(f"{prefix}{name}_API_KEY", raising=False)
    monkeypatch.setenv("KITE_API_KEY", "")

    out = asyncio.run(mod.providers_status())

    row = next(p for p in out["providers"] if p["id"] == "voight")
    assert row["configured"] is True and row["status"] == "ok"
    assert "yaml-secret" not in str(out)
    [request] = llm_transport
    assert str(request.url) == "https://gateway.voight.xyz/v1/key"
    assert request.headers["Authorization"] == "Bearer yaml-secret"


def test_quicksilverpro_key_from_settings_yaml_is_configured_and_probed(monkeypatch, llm_transport):
    from backend.api.routes import providers as mod
    from backend.config import settings as config

    monkeypatch.setattr(config, "get_settings", lambda: SimpleNamespace(
        lm_studio_enabled=False, openrouter_base_url="https://router.example/v1",
        quicksilverpro_api_key="yaml-secret"))
    async def fetcher():
        return _FakeFetcher()
    monkeypatch.setattr(mod, "get_unified_fetcher", fetcher)
    monkeypatch.setattr(mod, "get_adapter_registry", lambda: SimpleNamespace(health_snapshot=lambda: {}))
    for name in ("OPENROUTER", "AIMLAPI", "MARTLLM", "ATLASCLOUD", "TRUSTEDROUTER", "AIAPI_NETWORK", "VOIGHT", "QUICKSILVERPRO"):
        for prefix in ("", "OPENTERMINALUI_"):
            monkeypatch.delenv(f"{prefix}{name}_API_KEY", raising=False)
    monkeypatch.setenv("KITE_API_KEY", "")

    out = asyncio.run(mod.providers_status())

    row = next(p for p in out["providers"] if p["id"] == "quicksilverpro")
    assert row["configured"] is True and row["status"] == "ok"
    assert "yaml-secret" not in str(out)
    [request] = llm_transport
    assert str(request.url) == "https://api.quicksilverpro.io/v1/models"
    assert request.headers["Authorization"] == "Bearer yaml-secret"


def test_llm_cache_key_and_url_and_expiry(monkeypatch, llm_transport):
    from backend.api.routes import providers as mod
    async def check():
        await mod._llm_key_probe("OpenRouter", "first", "https://router.example/key")
        await mod._llm_key_probe("OpenRouter", "second", "https://router.example/key")
        await mod._llm_key_probe("OpenRouter", "second", "https://router.example/v1/key")
        assert len(llm_transport) == 3
        monkeypatch.setattr(mod.time, "monotonic", lambda: float("inf"))
        await mod._llm_key_probe("OpenRouter", "second", "https://router.example/v1/key")
        assert len(llm_transport) == 4
    asyncio.run(check())


def test_llm_probes_settings_failure_fallback(monkeypatch, llm_transport):
    from backend.api.routes import providers as mod
    from backend.config import settings as config
    def fail():
        raise RuntimeError("settings unavailable")
    monkeypatch.setattr(config, "get_settings", fail)
    monkeypatch.setattr(mod, "get_adapter_registry", lambda: SimpleNamespace(health_snapshot=lambda: {}))
    async def fetcher():
        return _FakeFetcher()
    monkeypatch.setattr(mod, "get_unified_fetcher", fetcher)
    monkeypatch.setenv("OPENTERMINALUI_OPENROUTER_API_KEY", "fresh-secret")
    out = asyncio.run(mod.providers_status())
    assert "error" not in out
    assert any(str(r.url) == "https://openrouter.ai/api/v1/key" for r in llm_transport)
