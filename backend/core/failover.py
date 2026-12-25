from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class FailoverSlot:
    name: str
    target: Any
    priority: int = 0
    failures: int = 0
    last_error: str | None = None
    last_success_at: datetime | None = None
    suspended_until: datetime | None = None

    def available(self) -> bool:
        return self.suspended_until is None or now_utc() >= self.suspended_until

    def mark_success(self) -> None:
        self.failures = 0
        self.last_error = None
        self.last_success_at = now_utc()
        self.suspended_until = None

    def mark_failure(self, exc: Exception, *, threshold: int, cooldown_seconds: int) -> None:
        self.failures += 1
        self.last_error = str(exc)
        if self.failures >= threshold:
            self.suspended_until = now_utc() + timedelta(seconds=max(1, cooldown_seconds))

    def snapshot(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "priority": self.priority,
            "failures": self.failures,
            "last_error": self.last_error,
            "last_success_at": self.last_success_at.isoformat() if self.last_success_at else None,
            "suspended_until": self.suspended_until.isoformat() if self.suspended_until else None,
            "available": self.available(),
        }


def has_data(result: Any) -> bool:
    """A provider that answers with nothing (None, empty list/dict/frame) has not served data.

    Unconfigured or rejected adapters often return an empty value instead of raising; counting
    that as a success stamped ``last_success_at`` on providers that never delivered anything.
    """
    if result is None:
        return False
    empty = getattr(result, "empty", None)
    if isinstance(empty, bool):
        return not empty
    if isinstance(result, (list, tuple, dict, set, str, bytes)):
        return len(result) > 0
    return True


async def call_with_failover(
    chain: list[FailoverSlot],
    method: str,
    *args: Any,
    failure_threshold: int,
    cooldown_seconds: int,
    on_success: Callable[[FailoverSlot], None] | None = None,
    **kwargs: Any,
) -> Any:
    if not chain:
        raise RuntimeError("No providers registered")

    last_exc: Exception | None = None
    empty_hit: tuple[FailoverSlot, Any] | None = None
    for slot in chain:
        if not slot.available():
            continue
        fn = getattr(slot.target, method, None)
        if fn is None:
            continue
        try:
            result = await fn(*args, **kwargs)
        except Exception as exc:
            slot.mark_failure(exc, threshold=failure_threshold, cooldown_seconds=cooldown_seconds)
            last_exc = exc
            continue
        if not has_data(result):
            # Not a failure (no cooldown), but not a success either: try the next provider.
            if empty_hit is None:
                empty_hit = (slot, result)
            continue
        slot.mark_success()
        if on_success is not None:
            on_success(slot)
        return result

    if empty_hit is not None:
        # Every reachable provider answered with nothing: keep the old contract and return the
        # first empty answer instead of raising, without recording it as a success.
        if on_success is not None:
            on_success(empty_hit[0])
        return empty_hit[1]
    if last_exc is not None:
        raise RuntimeError(f"All providers failed for method '{method}': {last_exc}") from last_exc
    raise RuntimeError(f"No provider could service method '{method}'")
