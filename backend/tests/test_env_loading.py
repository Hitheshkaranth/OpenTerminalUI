from __future__ import annotations

import os
from pathlib import Path

import pytest

from backend.config import env as env_module
from backend.config.settings import get_settings


def test_load_local_env_prefers_repo_root_env(monkeypatch, tmp_path: Path) -> None:
    root_env = tmp_path / ".env"
    backend_env = tmp_path / "backend.env"
    root_env.write_text("FMP_API_KEY=root-key\nJWT_SECRET_KEY=root-secret\n", encoding="utf-8")
    backend_env.write_text("FMP_API_KEY=backend-key\nJWT_SECRET_KEY=backend-secret\n", encoding="utf-8")

    monkeypatch.delenv("FMP_API_KEY", raising=False)
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    monkeypatch.setattr(env_module, "_candidate_env_files", lambda: (root_env, backend_env))
    env_module.load_local_env.cache_clear()
    get_settings.cache_clear()

    try:
        env_module.load_local_env()
        settings = get_settings()
        assert settings.fmp_api_key == "root-key"
    finally:
        env_module.load_local_env.cache_clear()
        get_settings.cache_clear()


@pytest.mark.parametrize("key", ["MARTLLM_API_KEY", "OPENROUTER_API_KEY"])
@pytest.mark.parametrize("process_value", [None, "", "process-key"])
def test_load_local_env_process_precedence(monkeypatch, tmp_path: Path, key, process_value) -> None:
    root_env = tmp_path / ".env"
    backend_env = tmp_path / "backend.env"
    root_env.write_text(f"{key}=saved-key\n", encoding="utf-8")
    backend_env.write_text(f"{key}=backend-key\n", encoding="utf-8")

    if process_value is None:
        monkeypatch.delenv(key, raising=False)
    else:
        monkeypatch.setenv(key, process_value)
    monkeypatch.setattr(env_module, "_candidate_env_files", lambda: (root_env, backend_env))
    env_module.load_local_env.cache_clear()
    get_settings.cache_clear()

    try:
        env_module.load_local_env()
        assert os.environ[key] == (process_value or "saved-key")
    finally:
        env_module.load_local_env.cache_clear()
        get_settings.cache_clear()


def test_load_local_env_empty_root_value_falls_through(monkeypatch, tmp_path: Path) -> None:
    root_env = tmp_path / ".env"
    backend_env = tmp_path / "backend.env"
    root_env.write_text("MARTLLM_API_KEY=\nOPENROUTER_API_KEY=\n", encoding="utf-8")
    backend_env.write_text("MARTLLM_API_KEY=saved-key\nOPENROUTER_API_KEY=\n", encoding="utf-8")

    monkeypatch.delenv("MARTLLM_API_KEY", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "process-key")
    monkeypatch.setattr(env_module, "_candidate_env_files", lambda: (root_env, backend_env))
    env_module.load_local_env.cache_clear()
    get_settings.cache_clear()

    try:
        env_module.load_local_env()
        assert os.environ["MARTLLM_API_KEY"] == "saved-key"
        assert os.environ["OPENROUTER_API_KEY"] == "process-key"
    finally:
        env_module.load_local_env.cache_clear()
        get_settings.cache_clear()
