from __future__ import annotations

import importlib
import logging
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from backend.shared.db import SessionLocal
from backend.plugins.base import Plugin
from backend.plugins.context import PluginContextImpl

logger = logging.getLogger(__name__)

ALLOWED_PERMISSIONS = {"read_quotes", "read_portfolio", "create_alerts", "execute_scripts"}
REQUIRED_MANIFEST_FIELDS = ("name", "version", "author", "description", "entry_point", "required_permissions")


@dataclass
class PluginRecord:
    id: str
    manifest_path: str
    manifest: dict[str, Any]
    enabled: bool
    instance: Plugin | None = None


class PluginLoader:
    def __init__(self, plugins_root: str = "plugins") -> None:
        root = Path(plugins_root)
        if root.is_absolute():
            self.plugins_root = root
        else:
            cwd_root = (Path.cwd() / root).resolve()
            repo_root = (Path(__file__).resolve().parents[2] / root).resolve()

            def has_manifests(path: Path) -> bool:
                return path.exists() and any(path.rglob("plugin.yaml"))

            if has_manifests(cwd_root):
                self.plugins_root = cwd_root
            elif has_manifests(repo_root):
                self.plugins_root = repo_root
            else:
                # Default to cwd-relative behavior when no manifests exist yet.
                self.plugins_root = cwd_root
        self.records: dict[str, PluginRecord] = {}
        # Manifests that were found but rejected, with the reason, so they don't vanish silently.
        self.invalid: list[dict[str, str]] = []

    def discover(self) -> list[PluginRecord]:
        """Rescan manifests. Enabled plugins keep running: their records (and instances) are kept."""
        previous = self.records
        self.records = {}
        self.invalid = []
        if not self.plugins_root.exists():
            self._keep_enabled(previous)
            return list(self.records.values())
        for manifest in sorted(self.plugins_root.rglob("plugin.yaml")):
            try:
                payload = yaml.safe_load(manifest.read_text(encoding="utf-8")) or {}
            except Exception as exc:  # noqa: BLE001
                self._reject(manifest, f"unreadable plugin.yaml: {exc}")
                continue
            if not isinstance(payload, dict):
                self._reject(manifest, "plugin.yaml is not a mapping")
                continue
            reason = self._manifest_problem(payload)
            if reason:
                self._reject(manifest, reason)
                continue
            plugin_id = f"{payload['name']}@{payload['version']}"
            kept = previous.get(plugin_id)
            if kept is not None and kept.enabled:
                self.records[plugin_id] = kept
                continue
            self.records[plugin_id] = PluginRecord(
                id=plugin_id,
                manifest_path=str(manifest),
                manifest=payload,
                enabled=False,
            )
        self._keep_enabled(previous)
        return list(self.records.values())

    def _keep_enabled(self, previous: dict[str, PluginRecord]) -> None:
        # A running plugin whose manifest disappeared stays listed until it is disabled.
        for plugin_id, rec in previous.items():
            if rec.enabled and plugin_id not in self.records:
                self.records[plugin_id] = rec

    def _reject(self, manifest: Path, reason: str) -> None:
        logger.warning("Plugin manifest %s rejected: %s", manifest, reason)
        self.invalid.append({"manifest_path": str(manifest), "reason": reason})

    def _manifest_problem(self, m: dict[str, Any]) -> str | None:
        missing = [k for k in REQUIRED_MANIFEST_FIELDS if k not in m]
        if missing:
            return f"missing fields: {', '.join(missing)}"
        unknown = sorted(set(m.get("required_permissions") or []) - ALLOWED_PERMISSIONS)
        if unknown:
            return (
                f"unknown permissions: {', '.join(unknown)} "
                f"(allowed: {', '.join(sorted(ALLOWED_PERMISSIONS))})"
            )
        return None

    def _validate_manifest(self, m: dict[str, Any]) -> bool:
        return self._manifest_problem(m) is None

    def enabled_instances(self) -> list[tuple[str, Plugin]]:
        return [(rid, rec.instance) for rid, rec in self.records.items() if rec.enabled and rec.instance is not None]

    async def enable(self, plugin_id: str, user_id: Any = None) -> PluginRecord:
        rec = self.records.get(plugin_id)
        if rec is None:
            raise KeyError("Plugin not found")
        if rec.enabled and rec.instance is not None:
            return rec
        module_name = str(rec.manifest.get("entry_point"))
        mod = importlib.import_module(module_name)
        cls = getattr(mod, "PluginImpl", None)
        if cls is None:
            raise RuntimeError("Plugin entry point missing PluginImpl")
        instance = cls()
        if not isinstance(instance, Plugin):
            raise TypeError("PluginImpl must inherit Plugin")
        permissions = set(rec.manifest.get("required_permissions") or [])
        # The admin who enables a plugin owns what it creates (alerts) and what it may read.
        context = PluginContextImpl(
            db_factory=SessionLocal,
            permissions=permissions,
            user_id=user_id,
            plugin_name=str(rec.manifest.get("name") or plugin_id),
        )
        instance._ot_context = context  # type: ignore[attr-defined]
        await instance.on_init(context)  # type: ignore[arg-type]
        rec.instance = instance
        rec.enabled = True
        return rec

    async def disable(self, plugin_id: str) -> PluginRecord:
        rec = self.records.get(plugin_id)
        if rec is None:
            raise KeyError("Plugin not found")
        if rec.instance is not None:
            await rec.instance.on_shutdown()
        rec.instance = None
        rec.enabled = False
        return rec

    async def reload(self, plugin_id: str) -> PluginRecord:
        if plugin_id not in self.records:
            raise KeyError("Plugin not found")
        rec = self.records[plugin_id]
        was_enabled = rec.enabled and rec.instance is not None
        owner = getattr(getattr(rec.instance, "_ot_context", None), "user_id", None)
        if was_enabled:
            await self.disable(plugin_id)
        # Re-import the entry point so code changes are picked up; a broken module raises here.
        self._reimport(rec)
        if not was_enabled:
            # Reload keeps the enabled/disabled state: a disabled plugin stays disabled
            # (and so never runs without the admin who enabled it as its owner).
            return rec
        return await self.enable(plugin_id, user_id=owner)

    @staticmethod
    def _reimport(rec: PluginRecord) -> None:
        module_name = str(rec.manifest.get("entry_point"))
        existing = sys.modules.get(module_name)
        mod = importlib.reload(existing) if existing is not None else importlib.import_module(module_name)
        if getattr(mod, "PluginImpl", None) is None:
            raise RuntimeError("Plugin entry point missing PluginImpl")


plugin_loader = PluginLoader()
