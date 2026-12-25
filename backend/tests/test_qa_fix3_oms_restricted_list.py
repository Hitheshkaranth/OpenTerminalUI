from backend.tests.test_oms_and_ops_routes import _build_app


def test_restricted_list_shows_and_lifts(monkeypatch) -> None:
    client = _build_app(monkeypatch)
    assert client.get("/api/oms/restricted").json() == {"items": []}
    client.post("/api/oms/restricted", json={"symbol": "QA-SYM", "reason": "qa", "active": True})
    items = client.get("/api/oms/restricted").json()["items"]
    assert [i["symbol"] for i in items] == ["QA-SYM"] and items[0]["active"] is True
    client.post("/api/oms/restricted", json={"symbol": "QA-SYM", "reason": "", "active": False})
    assert client.get("/api/oms/restricted").json()["items"] == []
    assert client.get("/api/oms/restricted?include_inactive=true").json()["items"][0]["active"] is False
    ok = client.post("/api/oms/order", json={"symbol": "QA-SYM", "side": "buy", "quantity": 1})
    assert ok.json()["order"]["status"] != "rejected"
