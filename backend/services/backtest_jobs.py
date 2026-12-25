from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from uuid import uuid4

import pandas as pd

from backend.api.deps import get_db
from backend.core.backtesting_models import BacktestConfig
from backend.core.historical_data_service import get_historical_data_service
from backend.core.single_asset_backtest import BacktestEngine
from backend.core.strategy_runner import StrategyRunner
from backend.db.models import BacktestRun
from backend.shared.ws_manager import ws_manager

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BacktestJobRequest:
    symbol: str
    asset: str | None = None
    market: str = "NSE"
    start: str | None = None
    end: str | None = None
    limit: int = 500
    timeframe: str = "1d"
    # Opt-in: when no real prices exist (unknown ticker, blocked provider),
    # run on a deterministic simulated series instead of failing. The result
    # is then labelled data_source="synthetic" so it is never mistaken for real.
    allow_synthetic: bool = False
    strategy: str = "example:sma_crossover"
    context: dict | None = None
    config: dict | None = None
    # Submitting user; progress is delivered only to that user's sockets and
    # status/result reads are scoped to them when a user id is supplied.
    user_id: str | None = None


class BacktestJobService:
    def __init__(self) -> None:
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._worker_task: asyncio.Task[None] | None = None
        self._runner = StrategyRunner(timeout_seconds=2.0)

    async def ensure_worker(self) -> None:
        if self._worker_task and not self._worker_task.done():
            return
        self._worker_task = asyncio.create_task(self._worker(), name="backtest-jobs-worker")

    async def submit(self, req: BacktestJobRequest, user_id: str | None = None) -> str:
        if user_id is not None:
            req = replace(req, user_id=str(user_id))
        run_id = f"bt_{uuid4().hex[:12]}"
        db = next(get_db())
        try:
            row = BacktestRun(
                run_id=run_id,
                status="queued",
                request_json=json.dumps(asdict(req)),
            )
            db.add(row)
            db.commit()
            await self._queue.put(run_id)
        finally:
            db.close()
        await self.ensure_worker()
        return run_id

    async def _worker(self) -> None:
        while True:
            run_id = await self._queue.get()
            try:
                await self._execute(run_id)
            finally:
                self._queue.task_done()

    @staticmethod
    async def _send_progress(user_id: str | None, message: dict) -> None:
        """Deliver progress only to the submitting user's sockets (contract C3).

        Never broadcasts to everyone: without a user id, or before the hub
        exposes send_to_user, the progress event is simply skipped.
        """
        send_to_user = getattr(ws_manager, "send_to_user", None)
        if not user_id or send_to_user is None:
            return
        try:
            await send_to_user(str(user_id), message)
        except Exception:  # progress is best-effort; never fail the job over it
            logger.debug("backtest progress delivery failed", exc_info=True)

    def _load_frame(self, req: BacktestJobRequest):
        """Blocking: provider fetch + DataFrame build. Runs in a worker thread."""
        service = get_historical_data_service()
        raw_symbol = (req.asset or req.symbol)
        timeframe = str(getattr(req, "timeframe", "1d") or "1d").strip().lower()
        if timeframe == "1d":
            symbol, bars, market_used = self._fetch_with_market_fallback(
                service=service,
                raw_symbol=raw_symbol,
                market=req.market,
                start=req.start,
                end=req.end,
                limit=req.limit,
            )
        else:
            symbol, bars = service.fetch_intraday_ohlcv(
                raw_symbol=raw_symbol,
                timeframe=timeframe,
                market=req.market,
                start=req.start,
                end=req.end,
                limit=req.limit,
                allow_synthetic=False,
            )
            market_used = req.market

        data_source = "real"
        if not bars and getattr(req, "allow_synthetic", False):
            if timeframe == "1d":
                symbol, bars = service.fetch_daily_ohlcv(
                    raw_symbol=raw_symbol, market=req.market, start=req.start, end=req.end,
                    limit=req.limit, allow_synthetic=True,
                )
            else:
                symbol, bars = service.fetch_intraday_ohlcv(
                    raw_symbol=raw_symbol, timeframe=timeframe, market=req.market, start=req.start,
                    end=req.end, limit=req.limit, allow_synthetic=True,
                )
            market_used = req.market
            data_source = "synthetic"

        if not bars:
            # Never backtest on fabricated prices unless the user opted in: an unknown ticker or a
            # provider outage must surface as a failed run, not as plausible
            # looking metrics computed from random numbers.
            interval = "daily" if timeframe == "1d" else timeframe
            raise ValueError(
                f"No {interval} price data available for {str(raw_symbol).strip().upper()} ({req.market}). "
                "Check the ticker, market and date range."
            )

        frame = pd.DataFrame(
            [
                {
                    "date": b.date,
                    "open": b.open,
                    "high": b.high,
                    "low": b.low,
                    "close": b.close,
                    "volume": b.volume,
                }
                for b in bars
            ]
        )
        return symbol, bars, market_used, frame, data_source

    @staticmethod
    def _run_engine(req: BacktestJobRequest, symbol, frame: pd.DataFrame, signals: pd.Series):
        """Blocking: backtest engine. Runs in a worker thread."""
        cfg = BacktestConfig(**(req.config or {}))
        traded_asset = (req.asset or req.symbol or symbol.canonical).strip().upper()
        return BacktestEngine(cfg).run(
            symbol=symbol.canonical,
            asset=traded_asset,
            frame=frame,
            signals=signals,
        )

    async def _execute(self, run_id: str) -> None:
        db = next(get_db())
        try:
            row = db.query(BacktestRun).filter(BacktestRun.run_id == run_id).first()
            if row is None:
                return
            row.status = "running"
            row.updated_at = datetime.now(timezone.utc).isoformat()
            db.commit()

            req = BacktestJobRequest(**json.loads(row.request_json))
            user_id = req.user_id
            await self._send_progress(user_id, {"type": "backtest_progress", "run_id": run_id, "progress": 10, "status": "fetching data"})

            # Provider I/O, pandas, the strategy sandbox and the engine are all
            # blocking; keep them off the event loop.
            symbol, bars, market_used, frame, data_source = await asyncio.to_thread(self._load_frame, req)

            await self._send_progress(user_id, {"type": "backtest_progress", "run_id": run_id, "progress": 50, "status": "generating signals"})

            strategy_out = await asyncio.to_thread(self._runner.run, req.strategy, frame, req.context or {})

            await self._send_progress(user_id, {"type": "backtest_progress", "run_id": run_id, "progress": 80, "status": "running backtest"})

            result = await asyncio.to_thread(self._run_engine, req, symbol, frame, strategy_out.signals)
            result_payload = json.loads(result.model_dump_json())
            result_payload["data_source"] = data_source
            row.result_json = json.dumps(result_payload)
            market_note = ""
            if data_source == "synthetic":
                market_note += (
                    "WARNING: no real price data was available; this run used SIMULATED prices. "
                    "Its metrics say nothing about the real instrument.\n"
                )
            if market_used != req.market:
                market_note += f"Market fallback used: requested={req.market} resolved={market_used}\n"
            row.logs = market_note + strategy_out.stdout + (f"\nSTDERR:\n{strategy_out.stderr}" if strategy_out.stderr else "")
            row.status = "done"
            row.error = ""
            row.updated_at = datetime.now(timezone.utc).isoformat()
            db.commit()

            await self._send_progress(user_id, {"type": "backtest_progress", "run_id": run_id, "progress": 100, "status": "done"})
        except Exception as exc:
            db.rollback()
            row = db.query(BacktestRun).filter(BacktestRun.run_id == run_id).first()
            if row is not None:
                row.status = "failed"
                row.error = str(exc)
                row.updated_at = datetime.now(timezone.utc).isoformat()
                db.commit()
        finally:
            db.close()

    def _fetch_with_market_fallback(
        self,
        service,
        raw_symbol: str,
        market: str,
        start: str | None,
        end: str | None,
        limit: int,
    ):
        symbol, bars = service.fetch_daily_ohlcv(
            raw_symbol=raw_symbol,
            market=market,
            start=start,
            end=end,
            limit=limit,
            allow_synthetic=False,
        )
        if bars:
            return symbol, bars, market

        normalized_market = str(market).strip().upper()
        fallback_markets: list[str]
        if normalized_market in {"NYSE", "NASDAQ", "AMEX"}:
            fallback_markets = ["NSE", "BSE"]
        elif normalized_market in {"NSE", "BSE"}:
            fallback_markets = ["NASDAQ", "NYSE", "AMEX"]
        else:
            fallback_markets = ["NSE", "BSE", "NASDAQ", "NYSE", "AMEX"]

        for alt_market in fallback_markets:
            if alt_market == normalized_market:
                continue
            alt_symbol, alt_bars = service.fetch_daily_ohlcv(
                raw_symbol=raw_symbol,
                market=alt_market,
                start=start,
                end=end,
                limit=limit,
                allow_synthetic=False,
            )
            if alt_bars:
                return alt_symbol, alt_bars, alt_market
        return symbol, bars, market

    @staticmethod
    def _row_owner(row: BacktestRun) -> str | None:
        try:
            owner = json.loads(row.request_json or "{}").get("user_id")
        except (TypeError, ValueError, AttributeError):
            return None
        return str(owner) if owner is not None else None

    def _visible(self, row: BacktestRun | None, user_id: str | None) -> bool:
        """A run is visible when no user scope is requested or it belongs to that user."""
        if row is None:
            return False
        return user_id is None or self._row_owner(row) == str(user_id)

    async def get_status(self, run_id: str, user_id: str | None = None) -> dict[str, str]:
        db = next(get_db())
        try:
            row = db.query(BacktestRun).filter(BacktestRun.run_id == run_id).first()
            if not self._visible(row, user_id):
                return {"run_id": run_id, "status": "not_found"}
            return {"run_id": run_id, "status": row.status}
        finally:
            db.close()

    async def get_result(self, run_id: str, user_id: str | None = None) -> dict:
        db = next(get_db())
        try:
            row = db.query(BacktestRun).filter(BacktestRun.run_id == run_id).first()
            if not self._visible(row, user_id):
                return {"run_id": run_id, "status": "not_found"}
            payload = json.loads(row.result_json) if row.result_json else None
            return {
                "run_id": run_id,
                "status": row.status,
                "result": payload,
                "logs": row.logs,
                "error": row.error,
            }
        finally:
            db.close()


_backtest_job_service = BacktestJobService()


def get_backtest_job_service() -> BacktestJobService:
    return _backtest_job_service
