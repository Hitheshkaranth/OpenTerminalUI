from __future__ import annotations

import json
import logging
import os
import smtplib
import ssl
import threading
import uuid
from dataclasses import asdict, dataclass, fields
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger


logger = logging.getLogger(__name__)


@dataclass
class ScheduledReportConfig:
    id: str
    report_type: str
    frequency: str
    email: str
    enabled: bool = True
    data_type: str = "positions"
    user_id: str | None = None
    last_run_at: str | None = None
    last_status: str | None = None
    last_error: str | None = None


def smtp_configured() -> bool:
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_USER") and os.getenv("SMTP_PASSWORD"))


def _default_store_path() -> Path | None:
    explicit = os.getenv("OPENTERMINALUI_SCHEDULED_REPORTS_FILE")
    if explicit:
        return Path(explicit)
    try:
        from backend.config.settings import _sqlite_path_from_url, get_settings

        db_path = _sqlite_path_from_url(get_settings().sqlite_url)
    except Exception:  # pragma: no cover - settings are always importable in the app
        db_path = None
    return (db_path.parent / "scheduled_reports.json") if db_path is not None else None


class ScheduledReportsService:
    def __init__(self, store_path: Path | None | str = "default") -> None:
        self._scheduler = BackgroundScheduler(timezone="UTC")
        self._started = False
        self._configs: dict[str, ScheduledReportConfig] = {}
        self._store_path_arg = store_path
        self._loaded = False
        self._lock = threading.RLock()

    @property
    def store_path(self) -> Path | None:
        if self._store_path_arg == "default":
            return _default_store_path()
        return Path(self._store_path_arg) if self._store_path_arg else None

    def start(self) -> None:
        if not self._started:
            self._scheduler.start()
            self._started = True

    def stop(self) -> None:
        if self._started:
            self._scheduler.shutdown(wait=False)
            self._started = False

    # -- persistence -------------------------------------------------------
    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._loaded:
                return
            self._loaded = True
            path = self.store_path
            if path is None or not path.exists():
                return
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                logger.exception("Could not read scheduled reports from %s", path)
                return
            known = {f.name for f in fields(ScheduledReportConfig)}
            for item in raw if isinstance(raw, list) else []:
                if not isinstance(item, dict) or not item.get("id"):
                    continue
                cfg = ScheduledReportConfig(**{k: v for k, v in item.items() if k in known})
                self._configs[cfg.id] = cfg
                self._schedule(cfg)

    def _save(self) -> None:
        path = self.store_path
        if path is None:
            return
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps([asdict(c) for c in self._configs.values()], indent=2), encoding="utf-8")
            tmp.replace(path)
        except Exception:
            logger.exception("Could not persist scheduled reports to %s", path)

    def _schedule(self, cfg: ScheduledReportConfig) -> None:
        if not cfg.enabled:
            return
        self.start()
        self._scheduler.add_job(
            self.deliver,
            trigger=self._trigger_for_frequency(cfg.frequency),
            id=cfg.id,
            replace_existing=True,
            kwargs={"config_id": cfg.id},
        )

    # -- CRUD --------------------------------------------------------------
    def list(self, user_id: str | None = None) -> list[ScheduledReportConfig]:
        self._ensure_loaded()
        rows = self._configs.values()
        if user_id is not None:
            rows = [c for c in rows if c.user_id in (None, user_id)]
        return sorted(rows, key=lambda x: x.id)

    def get(self, config_id: str) -> ScheduledReportConfig | None:
        self._ensure_loaded()
        return self._configs.get(config_id)

    def upsert(
        self,
        report_type: str,
        frequency: str,
        email: str,
        data_type: str = "positions",
        user_id: str | None = None,
    ) -> ScheduledReportConfig:
        self._ensure_loaded()
        cfg = ScheduledReportConfig(
            id=str(uuid.uuid4()),
            report_type=report_type,
            frequency=frequency,
            email=email,
            data_type=data_type,
            user_id=user_id,
        )
        with self._lock:
            self._configs[cfg.id] = cfg
            self._save()
        self._schedule(cfg)
        return cfg

    def delete(self, config_id: str) -> bool:
        self._ensure_loaded()
        with self._lock:
            existed = config_id in self._configs
            self._configs.pop(config_id, None)
            if existed:
                self._save()
        try:
            self._scheduler.remove_job(config_id)
        except Exception:
            pass
        return existed

    # -- delivery ----------------------------------------------------------
    def build_attachment(self, cfg: ScheduledReportConfig) -> tuple[str, bytes]:
        from backend.reports.generator import generate_csv_bytes, rows_for_data_type
        from backend.shared.db import SessionLocal

        db = SessionLocal()
        try:
            rows = rows_for_data_type(db, cfg.data_type, user_id=cfg.user_id)
        finally:
            db.close()
        return f"{cfg.data_type}.csv", generate_csv_bytes(rows)

    def deliver(self, config_id: str) -> bool:
        """Build the report for *config_id* and email it. Records the outcome on the config."""
        cfg = self.get(config_id)
        if cfg is None:
            return False
        cfg.last_run_at = datetime.now(timezone.utc).isoformat()
        try:
            name, payload = self.build_attachment(cfg)
            self.send_email(
                cfg.email,
                f"OpenTerminalUI {cfg.report_type} ({cfg.frequency})",
                f"Attached: {cfg.data_type} export generated {cfg.last_run_at} UTC.",
                name,
                payload,
            )
            cfg.last_status, cfg.last_error = "sent", None
            ok = True
        except Exception as exc:
            logger.warning("Scheduled report %s delivery failed: %s", config_id, exc)
            cfg.last_status, cfg.last_error = "failed", str(exc)
            ok = False
        with self._lock:
            self._save()
        return ok

    def _trigger_for_frequency(self, frequency: str) -> CronTrigger:
        low = frequency.strip().lower()
        if low == "daily":
            return CronTrigger(hour=18, minute=0)
        if low == "weekly":
            return CronTrigger(day_of_week="fri", hour=18, minute=0)
        if low == "monthly":
            return CronTrigger(day="last", hour=18, minute=0)
        return CronTrigger(hour="*/12")

    def send_email(self, to_email: str, subject: str, body: str, attachment_name: str, attachment_bytes: bytes) -> None:
        host = os.getenv("SMTP_HOST")
        port = int(os.getenv("SMTP_PORT", "587"))
        user = os.getenv("SMTP_USER")
        password = os.getenv("SMTP_PASSWORD")
        if not host or not user or not password:
            raise RuntimeError("SMTP configuration missing")

        msg = EmailMessage()
        msg["From"] = user
        msg["To"] = to_email
        msg["Subject"] = subject
        msg.set_content(body)
        msg.add_attachment(attachment_bytes, maintype="application", subtype="octet-stream", filename=attachment_name)

        with smtplib.SMTP(host, port) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            smtp.login(user, password)
            smtp.send_message(msg)


scheduled_reports_service = ScheduledReportsService()
