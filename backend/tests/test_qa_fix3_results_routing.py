from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.results_tracker import routes, service


def test_latest_path_is_not_captured_by_symbol_route(monkeypatch) -> None:
    calls: list[str] = []

    async def _fake_latest(market: str = "IN", limit: int = 50):  # noqa: ANN001
        calls.append(f"latest:{market}")
        return {"market": market, "items": [], "warnings": [], "updated_at": None}

    async def _fake_history(symbol: str, quarters: int = 8):  # noqa: ANN001
        calls.append(f"history:{symbol}")
        return {"symbol": symbol, "quarters": []}

    monkeypatch.setattr(service, "get_latest", _fake_latest)
    monkeypatch.setattr(service, "build_history", _fake_history)
    app = FastAPI()
    app.include_router(routes.router)
    client = TestClient(app)
    assert client.get("/api/results/latest?market=US").json()["market"] == "US"
    assert client.get("/api/results/RELIANCE").json()["symbol"] == "RELIANCE"
    assert calls == ["latest:US", "history:RELIANCE"]
