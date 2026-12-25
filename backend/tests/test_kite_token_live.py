from backend.core.kite_client import KiteClient


def test_token_saved_after_start_is_used_without_restart(monkeypatch):
    monkeypatch.setenv("KITE_ACCESS_TOKEN", "old")
    client = KiteClient(api_key="k", api_secret="s")
    assert client.resolve_access_token() == "old"
    monkeypatch.setenv("KITE_ACCESS_TOKEN", "new")  # what Settings → provider keys does
    assert client.resolve_access_token() == "new"


def test_explicit_token_and_override_still_win(monkeypatch):
    monkeypatch.setenv("KITE_ACCESS_TOKEN", "env")
    assert KiteClient(access_token="explicit").resolve_access_token() == "explicit"
    assert KiteClient().resolve_access_token("header") == "header"
    client = KiteClient()
    client.access_token = "session"  # set after a login exchange
    assert client.resolve_access_token() == "session"
