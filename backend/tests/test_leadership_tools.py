"""Exercise the real agent and MCP registry with a local HTTP transport."""

import json

import httpx
import pytest

from backend.agent.tools import leadership_tools as tools
from backend.agent.tools.historical_tools import build_historical_registry
from backend.agent.tools.market_tools import build_default_registry
from backend.mcp.server import call_tool_for, list_tools_for

_FILING = "https://www.sec.gov/Archives/edgar/data/123/000000012326000001/example.htm"


def change(**fields):
    row = dict(
        ticker="EX", company="Example", announced="2026-04-01", effective="2026-05-01",
        oldCeo="Acting", oldRole="CEO", oldInterim=True, newCeo="Incoming", newRole="CEO",
        interim=False, filing=_FILING, quote="An unrequested quote",
    )
    return {**row, **fields}


def snapshot(*rows):
    return dict(
        schemaVersion=1, dataset="sp500-ceo-changes", year=2026, checked="2026-07-01",
        membership="2026-06-01", counts={"ceo-changes": len(rows)}, records=list(rows),
    )


def respond(monkeypatch, response):
    requests = []
    client = httpx.AsyncClient

    def handler(request):
        requests.append(request)
        return response

    def connect(**kwargs):
        return client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(tools.httpx, "AsyncClient", connect)
    return requests


@pytest.mark.asyncio
async def test_mcp_keeps_transitions_and_uses_only_the_public_feed(monkeypatch):
    payload = snapshot(
        change(), change(ticker="EX-A", effective=None, newCeo=None, note="When a successor is named"),
        change(oldCeo="Outgoing", oldInterim=False, newCeo="Acting", interim=True, effective="2026-04-01"),
        change(ticker="OTR"),
    )
    requests = respond(monkeypatch, httpx.Response(200, json=payload))
    registry = build_default_registry().filtered(allow_writes=False)
    assert "get_ceo_changes" in {tool.name for tool in list_tools_for(registry)}
    assert "get_ceo_changes" not in build_historical_registry("2025-01-31").names()
    result, = await call_tool_for(registry, "get_ceo_changes", {"symbols": [" ex ", "ex.a", "EX-A", "NONE"]})
    output = json.loads(result.text)
    assert output["ok"]
    rows = output["data"]["announcements"]
    assert [r["newCeo"] for r in rows] == ["Acting", "Incoming", None]
    assert rows[0]["interim"] and rows[1]["oldInterim"]
    assert rows[2]["effective"] is None and rows[2]["note"] == "When a successor is named"
    assert all(r["filing"] == _FILING and "quote" not in r for r in rows)
    assert output["data"]["unmatched"] == ["NONE"]
    assert output["data"]["membership"] == "2026-06-01"
    assert output["provenance"]["as_of"] == "2026-07-01"
    assert output["provenance"]["quality"] == "delayed"
    assert "CC BY 4.0" in output["provenance"]["note"]
    assert [(r.method, str(r.url), r.content) for r in requests] == [("GET", tools._FEED, b"")]


@pytest.mark.asyncio
async def test_class_match_preserves_month_and_timing_condition(monkeypatch):
    payload = snapshot(change(ticker="EX-B", effective="2027-03", note="After filing, if later"))
    respond(monkeypatch, httpx.Response(200, json=payload))
    out = await tools.get_ceo_changes({"symbols": ["EX.B", "EX"]})
    assert out["data"]["unmatched"] == ["EX"]
    row, = out["data"]["announcements"]
    assert (row["effective"], row["note"]) == ("2027-03", "After filing, if later")


@pytest.mark.asyncio
async def test_absent_symbol_is_distinct_from_unavailable_source(monkeypatch):
    respond(monkeypatch, httpx.Response(200, json=snapshot(change())))
    out = await tools.get_ceo_changes({"symbols": ["EX-A"]})
    assert out["ok"] and not out["data"]["announcements"]
    assert out["data"]["unmatched"] == ["EX-A"]


@pytest.mark.asyncio
@pytest.mark.parametrize("args", [
    {}, {"symbols": []}, {"symbols": "EX"}, {"symbols": [None]}, {"symbols": ["EX", "123"]},
    {"symbols": ["EX.NS"]}, {"symbols": ["EX/ABC"]}, {"symbols": ["EX"] * 26},
    {"symbols": ["EX"], "as_of": "2024-01-01"},
])
async def test_invalid_or_historical_requests_never_fetch(args, monkeypatch):
    requests = respond(monkeypatch, httpx.Response(500))
    out = await tools.get_ceo_changes(args)
    assert not out["ok"] and not requests


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", [
    {"oops": []},
    {**snapshot(change()), "schemaVersion": True},
    {**snapshot(change()), "schemaVersion": 2},
    {**snapshot(change()), "counts": {"ceo-changes": 0}},
    {**snapshot(change()), "dataset": "other"},
    snapshot(change(filing="https://www.sec.gov.example.com/invalid")),
    snapshot(change(announced="2026-02-29")),
    snapshot(change(effective="2027-13")),
    snapshot(change(interim="false")),
])
async def test_malformed_feed_is_not_a_negative_lookup(monkeypatch, payload):
    respond(monkeypatch, httpx.Response(200, json=payload))
    out = await tools.get_ceo_changes({"symbols": ["EX"]})
    assert not out["ok"] and "data" not in out


@pytest.mark.asyncio
async def test_timeout_is_not_a_negative_lookup(monkeypatch):
    async def timeout():
        raise httpx.ReadTimeout("upstream details")

    monkeypatch.setattr(tools, "_snapshot", timeout)
    out = await tools.get_ceo_changes({"symbols": ["EX"]})
    assert not out["ok"] and out["error"]["code"] == "upstream_error"
    assert "upstream details" not in str(out)


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [302, 503])
async def test_no_redirects_or_error_body_in_model_context(monkeypatch, status):
    requests = respond(monkeypatch, httpx.Response(
        status, headers={"Location": "https://example.org/other"}, text="untrusted contents",
    ))
    out = await tools.get_ceo_changes({"symbols": ["EX"]})
    assert len(requests) == 1 and not out["ok"]
    assert "untrusted contents" not in str(out)


@pytest.mark.asyncio
async def test_response_size_is_bounded(monkeypatch):
    monkeypatch.setattr(tools, "_MAX_BYTES", 128)
    respond(monkeypatch, httpx.Response(200, json=snapshot(change())))
    out = await tools.get_ceo_changes({"symbols": ["EX"]})
    assert not out["ok"]


@pytest.mark.asyncio
async def test_cap_reports_omissions_without_marking_a_match_absent(monkeypatch):
    changes = [change(announced=f"2026-02-{day:02d}") for day in range(1, 27)]
    respond(monkeypatch, httpx.Response(200, json=snapshot(change(ticker="ALT"), *changes)))
    out = await tools.get_ceo_changes({"symbols": ["ALT", "EX"]})
    assert out["truncated"] == 2 and out["data"]["unmatched"] == []
    assert len(out["data"]["announcements"]) == 25
    assert out["data"]["announcements"][0]["ticker"] == "ALT"
