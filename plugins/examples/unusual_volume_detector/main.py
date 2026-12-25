from __future__ import annotations

from collections import defaultdict, deque

from backend.plugins.base import Plugin, PluginContext

LOOKBACK_BARS = 20
SPIKE_MULTIPLE = 2.0


class PluginImpl(Plugin):
    """Flags a closed bar whose volume is above 2x the average of the previous 20 bars.

    Bars arrive per symbol and interval from the live candle aggregator (1m, 5m, ...). Each
    (symbol, interval) keeps its own rolling window, so 1m and 5m bars never mix.
    """

    name = "unusual_volume_detector"
    version = "0.3.0"

    async def on_init(self, context: PluginContext):
        self.context = context
        self.history: dict[tuple[str, str], deque[float]] = defaultdict(lambda: deque(maxlen=LOOKBACK_BARS))
        self.flags: deque[dict] = deque(maxlen=200)
        context.log("Unusual volume detector initialized")

    async def on_bar_close(self, symbol: str, bar: dict):
        volume = float(bar.get("v") or 0.0)
        key = (symbol, str(bar.get("interval") or ""))
        window = self.history[key]
        flag = None
        if len(window) == LOOKBACK_BARS:
            average = sum(window) / LOOKBACK_BARS
            if average > 0 and volume > SPIKE_MULTIPLE * average:
                flag = {
                    "symbol": symbol,
                    "interval": key[1],
                    "time": bar.get("t"),
                    "volume": volume,
                    "average": average,
                    "multiple": volume / average,
                }
                self.flags.append(flag)
                self.context.log(
                    f"{symbol} {key[1]} volume {volume:,.0f} is {flag['multiple']:.1f}x its {LOOKBACK_BARS}-bar average"
                )
        window.append(volume)
        return flag
