import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Bar } from "oakscriptjs";

import { terminalChartTheme } from "./chartTheme";
import { useIndicators } from "./useIndicators";
import { useRealtimeChart } from "./useRealtimeChart";
import type { ChartEngineProps } from "./types";
import { canApplyTailUpdate } from "./chartUtils";
import {
  ALT_CHART_PARAMS_EVENT,
  ALT_CHART_PARAMS_STORAGE_KEY,
  DEFAULT_ALT_CHART_PARAMS,
  sanitizeAlternativeChartParams,
  transformKagiBars,
  transformLineBreakBars,
  transformPointFigureBars,
  transformRenkoBars,
  type AlternativeChartParams,
} from "./alternativeChartTransforms";
import {
  buildFootprintFromBars,
  normalizeFootprintCandles,
  renderFootprintCanvas,
  type FootprintCandleLike,
} from "./footprintRenderer";
import { terminalColors } from "../../theme/terminal";
import { useT } from "../../i18n";
import { useChartSync } from "./ChartSyncContext";
import {
  COMPACT_SESSION_SHADE_PALETTE,
  buildCorePriceSeriesPayload,
  buildCorePriceSeriesUpdate,
  hasVisibleSessionShading,
} from "./rendererCore";
import { createRafBatcher } from "./rafBatcher";
import { chartLocalization } from "../../i18n/format";

type SeriesRef = {
  candles: ISeriesApi<"Candlestick", Time> | null;
  line: ISeriesApi<"Line", Time> | null;
  area: ISeriesApi<"Area", Time> | null;
  baseline: ISeriesApi<"Baseline", Time> | null;
  volume: ISeriesApi<"Histogram", Time> | null;
  oi: ISeriesApi<"Area", Time> | null;
  delivery: ISeriesApi<"Line", Time> | null;
  sessionShading: ISeriesApi<"Histogram", Time> | null;
};

function deriveFootprintGranularity(bars: readonly Bar[]): number {
  if (!bars.length) return 0.5;
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    minPrice = Math.min(minPrice, Number(bar.low));
    maxPrice = Math.max(maxPrice, Number(bar.high));
  }
  const range = maxPrice - minPrice;
  if (!Number.isFinite(range) || range <= 0) return 0.5;
  const granularity = range / Math.max(12, Math.min(40, bars.length * 2));
  return Math.max(0.01, Math.min(5, Math.round(granularity * 100) / 100));
}

export function ChartEngine({
  symbol,
  timeframe,
  historicalData,
  activeIndicators,
  chartType,
  showVolume,
  enableRealtime,
  height = 540,
  market = "NSE",
  symbolIsFnO = false,
  onCrosshairOHLC,
  onTick,
  onRealtimeMeta,
  canRequestBackfill = false,
  onRequestBackfill,
  showDeliveryOverlay = false,
  deliverySeries = [],
  panelId = "panel-default",
  extendedHours,
  showSessionShading = true,
  onAddToPortfolio,
}: ChartEngineProps) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<SeriesRef>({
    candles: null, line: null, area: null, baseline: null,
    volume: null, oi: null, delivery: null, sessionShading: null
  });
  const footprintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const footprintPinnedRef = useRef<boolean>(false);
  const footprintRenderRef = useRef<(() => void) | null>(null);
  const footprintCandlesRef = useRef<FootprintCandleLike[]>([]);
  const isFootprintModeRef = useRef<boolean>(false);
  const byTimeRef = useRef<Map<number, Bar>>(new Map());
  const crosshairCbRef = useRef<ChartEngineProps["onCrosshairOHLC"]>(onCrosshairOHLC);
  const backfillCbRef = useRef<ChartEngineProps["onRequestBackfill"]>(onRequestBackfill);
  const canBackfillRef = useRef<boolean>(canRequestBackfill);
  const barsRef = useRef<Bar[]>(historicalData);
  const backfillInFlightRef = useRef(false);
  const lastBackfillOldestRef = useRef<number | null>(null);
  const lastAutoViewportKeyRef = useRef<string | null>(null);
  const lastRenderConfigKeyRef = useRef<string>("");
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [altParams, setAltParams] = useState<AlternativeChartParams>(DEFAULT_ALT_CHART_PARAMS);
  const [footprintCandles, setFootprintCandles] = useState<FootprintCandleLike[]>([]);
  const { event: syncEvent, publish } = useChartSync();
  const { bars, liveTick, realtimeMeta } = useRealtimeChart(market, symbol, timeframe, historicalData, enableRealtime);
  const chartTypeId = String(chartType);
  const isFootprintMode = chartTypeId === "footprint";
  useEffect(() => {
    isFootprintModeRef.current = isFootprintMode;
  }, [isFootprintMode]);
  const safeBars = useMemo(
    () =>
      bars.filter(
        (b) =>
          Number.isFinite(Number(b.time)) &&
          Number.isFinite(Number(b.open)) &&
          Number.isFinite(Number(b.high)) &&
          Number.isFinite(Number(b.low)) &&
          Number.isFinite(Number(b.close)),
      ),
    [bars],
  );
  const showSessionLegend = useMemo(
    () => showSessionShading && !isFootprintMode && hasVisibleSessionShading(safeBars, extendedHours),
    [safeBars, extendedHours, showSessionShading, isFootprintMode],
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ALT_CHART_PARAMS_STORAGE_KEY);
      if (raw) {
        setAltParams(sanitizeAlternativeChartParams(JSON.parse(raw) as Partial<AlternativeChartParams>));
      }
    } catch {
      // ignore invalid local storage content
    }
    const onParams = (event: Event) => {
      const detail = (event as CustomEvent<Partial<AlternativeChartParams>>).detail;
      setAltParams(sanitizeAlternativeChartParams(detail));
    };
    window.addEventListener(ALT_CHART_PARAMS_EVENT, onParams as EventListener);
    return () => window.removeEventListener(ALT_CHART_PARAMS_EVENT, onParams as EventListener);
  }, []);

  const transformedBars = useMemo(() => {
    if (chartTypeId === "renko") return transformRenkoBars(safeBars, altParams.renkoBrickSize);
    if (chartTypeId === "kagi") return transformKagiBars(safeBars, altParams.kagiReversal);
    if (chartTypeId === "point_figure") {
      return transformPointFigureBars(safeBars, altParams.pointFigureBoxSize, altParams.pointFigureReversalBoxes);
    }
    if (chartTypeId === "line_break") return transformLineBreakBars(safeBars, altParams.lineBreakCount);
    return safeBars;
  }, [altParams.kagiReversal, altParams.lineBreakCount, altParams.pointFigureBoxSize, altParams.pointFigureReversalBoxes, altParams.renkoBrickSize, chartTypeId, safeBars]);

  const byTime = useMemo(() => {
    const map = new Map<number, Bar>();
    for (const b of safeBars) map.set(Number(b.time), b);
    return map;
  }, [safeBars]);

  useEffect(() => {
    byTimeRef.current = byTime;
  }, [byTime]);

  useEffect(() => {
    crosshairCbRef.current = onCrosshairOHLC;
  }, [onCrosshairOHLC]);
  useEffect(() => {
    backfillCbRef.current = onRequestBackfill;
  }, [onRequestBackfill]);
  useEffect(() => {
    canBackfillRef.current = canRequestBackfill;
  }, [canRequestBackfill]);
  useEffect(() => {
    barsRef.current = safeBars;
  }, [safeBars]);

  useEffect(() => {
    onTick?.(liveTick);
  }, [liveTick, onTick]);

  useEffect(() => {
    onRealtimeMeta?.(realtimeMeta);
  }, [onRealtimeMeta, realtimeMeta]);

  useEffect(() => {
    footprintCandlesRef.current = footprintCandles;
    // In footprint mode the (transparent) candle series drives the price/time scale that the
    // footprint canvas maps against. Feed it the footprint candles' own OHLC so cells always land
    // inside the visible range even when the chart's base bars differ from the footprint feed.
    if (isFootprintMode && footprintCandles.length) {
      const s = seriesRef.current;
      if (s.candles) {
        const fp = footprintCandles.map((candle) => ({
          time: candle.timestamp as UTCTimestamp,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
        }));
        s.candles.setData(fp as any);
        // Every visible/hidden series must share the footprint timeline; otherwise a series still
        // holding the wider base-bar history stretches the time scale and the footprint bars cluster
        // into a small slice instead of spanning the whole chart.
        const fpLine = fp.map((c) => ({ time: c.time, value: c.close }));
        s.line?.setData(fpLine as any);
        s.area?.setData(fpLine as any);
        s.baseline?.setData(fpLine as any);
        s.volume?.setData([]);
        s.sessionShading?.setData([]);
        footprintPinnedRef.current = false; // re-pin the view to the new footprint window on next render
      }
    }
    footprintRenderRef.current?.();
  }, [footprintCandles, isFootprintMode]);

  useEffect(() => {
    if (!isFootprintMode) {
      setFootprintCandles([]);
      return;
    }

    const controller = new AbortController();
    const granularity = deriveFootprintGranularity(safeBars);
    const barsParam = Math.max(25, Math.min(200, safeBars.length || 50));
    const url = new URL(`/api/charts/${encodeURIComponent(symbol)}/footprint`, window.location.origin);
    url.searchParams.set("timeframe", timeframe);
    url.searchParams.set("bars", String(barsParam));
    url.searchParams.set("market", market);
    url.searchParams.set("price_granularity", String(granularity));

    // The footprint endpoint is auth-guarded; a bare fetch 401s and silently falls back to a
    // synthetic (often empty) series. Attach the stored bearer token like the axios client does.
    const authToken = typeof localStorage !== "undefined" ? localStorage.getItem("ot-access-token") : null;
    const fetchHeaders: Record<string, string> = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    void fetch(url.toString(), { signal: controller.signal, headers: fetchHeaders })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as { candles?: unknown };
      })
      .then((payload) => {
        const normalized = normalizeFootprintCandles(payload?.candles);
        setFootprintCandles(normalized.length ? normalized : buildFootprintFromBars(safeBars, granularity));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFootprintCandles(buildFootprintFromBars(safeBars, granularity));
        }
      });

    return () => {
      controller.abort();
    };
  }, [isFootprintMode, market, safeBars.length, symbol, timeframe]);

  useEffect(() => {
    if (!hostRef.current || chartRef.current) return;
    const chart = createChart(hostRef.current, {
      ...terminalChartTheme,
      ...chartLocalization(),
      width: hostRef.current.clientWidth,
      height,
    });

    const candles = chart.addSeries(
      CandlestickSeries,
      {
        upColor: isFootprintMode ? "transparent" : terminalColors.candleUp,
        downColor: isFootprintMode ? "transparent" : terminalColors.candleDown,
        borderVisible: !isFootprintMode,
        wickUpColor: isFootprintMode ? "transparent" : terminalColors.candleUp,
        wickDownColor: isFootprintMode ? "transparent" : terminalColors.candleDown,
        visible:
          isFootprintMode ||
          chartTypeId === "candle" ||
          chartTypeId === "renko" ||
          chartTypeId === "kagi" ||
          chartTypeId === "point_figure" ||
          chartTypeId === "line_break",
      },
      0,
    );
    const line = chart.addSeries(LineSeries, { color: terminalColors.accent, lineWidth: 2, visible: chartTypeId === "line" }, 0);
    const area = chart.addSeries(
      AreaSeries,
      { lineColor: terminalColors.accent, topColor: terminalColors.accentAreaTop, bottomColor: terminalColors.accentAreaBottom, visible: chartTypeId === "area" },
      0,
    );
    const baseline = chart.addSeries(
      BaselineSeries,
      {
        visible: chartTypeId === "baseline",
        topLineColor: terminalColors.candleUp,
        bottomLineColor: terminalColors.candleDown,
        topFillColor1: terminalColors.candleUpFillStrong,
        topFillColor2: terminalColors.candleUpFillSoft,
        bottomFillColor1: terminalColors.candleDownFillStrong,
        bottomFillColor2: terminalColors.candleDownFillSoft,
      },
      0,
    );
    const volume = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        color: terminalColors.candleUpAlpha80,
        visible: showVolume && !isFootprintMode,
      },
      1,
    );
    const delivery = chart.addSeries(
      LineSeries,
      {
        color: terminalColors.info,
        lineWidth: 2,
        visible: showDeliveryOverlay && !isFootprintMode,
        priceScaleId: "delivery-scale",
      },
      0,
    );
    chart.priceScale("delivery-scale").applyOptions({
      borderVisible: false,
      scaleMargins: { top: 0.7, bottom: 0.12 },
    });

    const sessionShading = chart.addSeries(HistogramSeries, {
      priceScaleId: "",
      visible: !isFootprintMode,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("").applyOptions({
      scaleMargins: { top: 0, bottom: 0 },
    });

    // Keep price action dominant and volume compact.
    chart.panes()[0]?.setStretchFactor(8);
    chart.panes()[1]?.setStretchFactor(2);

    let oi: ISeriesApi<"Area", Time> | null = null;
    if (symbolIsFnO) {
      oi = chart.addSeries(
        AreaSeries,
        {
          topColor: "rgba(245,124,32,0.2)",
          bottomColor: "rgba(245,124,32,0.01)",
          lineColor: terminalColors.accentAlt,
          lineWidth: 1,
          priceScaleId: "oi-scale",
        },
        0,
      );
      chart.priceScale("oi-scale").applyOptions({
        scaleMargins: { top: 0.7, bottom: 0 },
        borderVisible: false,
      });
    }

      seriesRef.current = { candles, line, area, baseline, volume, oi, delivery, sessionShading };
    chartRef.current = chart;
    setChartApi(chart);

    const renderFootprintOverlay = () => {
      const canvas = footprintCanvasRef.current;
      const candleSeries = seriesRef.current.candles;
      const activeFootprint = footprintCandlesRef.current;
      // Keep the overlay canvas exactly the size of the chart host. Without this the canvas kept its
      // intrinsic 300px width while the chart mapped coordinates across its full (~1000px) pane, so
      // every footprint column was clamped to the canvas's right edge and stacked into one block.
      if (canvas && hostRef.current) {
        canvas.style.width = `${hostRef.current.clientWidth}px`;
        canvas.style.height = `${hostRef.current.clientHeight}px`;
      }
      if (!canvas || !candleSeries || !activeFootprint.length || !isFootprintModeRef.current) {
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const rect = canvas.getBoundingClientRect();
            const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, rect.width, rect.height);
          }
        }
        return;
      }
      // Pin the visible range to the footprint window exactly once per data load. Doing it here (in the
      // render path, which reliably runs with the populated ref) rather than in the state effect —
      // whose closure was firing before the footprint state settled — so the columns span the chart.
      if (!footprintPinnedRef.current && activeFootprint.length > 1) {
        const firstT = activeFootprint[0]!.timestamp;
        const lastT = activeFootprint[activeFootprint.length - 1]!.timestamp;
        if (firstT !== lastT) {
          try {
            chart.timeScale().setVisibleRange({ from: firstT as UTCTimestamp, to: lastT as UTCTimestamp });
            footprintPinnedRef.current = true;
          } catch {
            /* range not applicable yet; retry on next render */
          }
        }
      }
      renderFootprintCanvas(
        canvas,
        activeFootprint,
        {
          timeToX: (time) => chart.timeScale().timeToCoordinate(time as UTCTimestamp),
          priceToY: (price) => candleSeries.priceToCoordinate(price),
        },
        { candleWidth: 20 },
      );
    };
    footprintRenderRef.current = renderFootprintOverlay;

    const onCrosshairMove = (param: { time?: Time }) => {
      const t = typeof param.time === "number" ? Number(param.time) : null;
      if (!t) {
        onCrosshairOHLC?.(null);
        return;
      }
      const b = byTimeRef.current.get(t);
      if (!b) {
        crosshairCbRef.current?.(null);
        return;
      }
      publish({ sourceId: panelId, timestamp: t, price: Number(b.close) });
      crosshairCbRef.current?.({ open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close), time: t });
    };

    chart.subscribeCrosshairMove(onCrosshairMove as never);

    const onVisibleLogicalRangeChange = (logicalRange: { from: number; to: number } | null) => {
      if (!logicalRange || !canBackfillRef.current || backfillInFlightRef.current) return;
      if (logicalRange.from > 20) return;
      const localBars = barsRef.current;
      if (!localBars.length) return;
      const oldest = Number(localBars[0].time);
      if (!Number.isFinite(oldest) || oldest <= 0) return;
      if (lastBackfillOldestRef.current === oldest) return;
      const cb = backfillCbRef.current;
      if (!cb) return;

      backfillInFlightRef.current = true;
      lastBackfillOldestRef.current = oldest;
      Promise.resolve(cb(oldest)).finally(() => {
        backfillInFlightRef.current = false;
      });
    };
    const onVisibleLogicalRangeChangeWithFootprint = (logicalRange: { from: number; to: number } | null) => {
      onVisibleLogicalRangeChange(logicalRange);
      if (isFootprintMode) {
        footprintRenderRef.current?.();
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleLogicalRangeChangeWithFootprint as never);

    const resizeBatcher = createRafBatcher<{ width: number; height: number }>(({ width, height }) => {
      chart.applyOptions({ width, height });
    });
    const observer = new ResizeObserver(() => {
      if (!hostRef.current) return;
      resizeBatcher.schedule({
        width: hostRef.current.clientWidth,
        height: hostRef.current.clientHeight || height,
      });
      footprintRenderRef.current?.();
    });
    observer.observe(hostRef.current);

    renderFootprintOverlay();

    return () => {
      observer.disconnect();
      resizeBatcher.cancel();
      chart.unsubscribeCrosshairMove(onCrosshairMove as never);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleLogicalRangeChangeWithFootprint as never);
      chart.remove();
      chartRef.current = null;
      setChartApi(null);
      footprintRenderRef.current = null;
    };
    // NOTE: chartTypeId and isFootprintMode are intentionally NOT dependencies. Recreating the chart
    // on a type/footprint switch tore down the series without the data effect (keyed on transformedBars)
    // re-populating them, leaving line/area/baseline AND footprint blank. Type/footprint changes are
    // handled by the visibility + data effects instead; the chart is only rebuilt for height / F&O.
  }, [height, symbolIsFnO]);

  useEffect(() => {
    const s = seriesRef.current;
    if (!s.candles || !s.line || !s.area || !s.baseline) return;
    s.candles.applyOptions({
      visible:
        isFootprintMode ||
        chartTypeId === "candle" ||
        chartTypeId === "renko" ||
        chartTypeId === "kagi" ||
        chartTypeId === "point_figure" ||
        chartTypeId === "line_break",
      upColor: isFootprintMode ? "transparent" : terminalColors.candleUp,
      downColor: isFootprintMode ? "transparent" : terminalColors.candleDown,
      borderVisible: !isFootprintMode,
      wickUpColor: isFootprintMode ? "transparent" : terminalColors.candleUp,
      wickDownColor: isFootprintMode ? "transparent" : terminalColors.candleDown,
    });
    s.line.applyOptions({ visible: chartTypeId === "line" });
    s.area.applyOptions({ visible: chartTypeId === "area" });
    s.baseline.applyOptions({ visible: chartTypeId === "baseline" });
  }, [chartTypeId, isFootprintMode]);

  const lastBarsRef = useRef<Bar[]>([]);

  useEffect(() => {
    const s = seriesRef.current;
    if (!s.candles || !s.line || !s.area || !s.baseline || !s.volume || !s.delivery || !s.sessionShading) return;

    const renderSessionShading = showSessionShading && hasVisibleSessionShading(transformedBars, extendedHours);
    const renderConfigKey = [
      renderSessionShading ? "shade:1" : "shade:0",
      extendedHours?.enabled ? "eth:1" : "eth:0",
      extendedHours?.showPreMarket ? "pre:1" : "pre:0",
      extendedHours?.showAfterHours ? "post:1" : "post:0",
      // Toggling footprint changes which OHLC feeds the candle series; force a full
      // setData (not an incremental tail update) so the series repopulates correctly.
      isFootprintMode ? "fp:1" : "fp:0",
    ].join("|");
    const isIncremental =
      lastRenderConfigKeyRef.current === renderConfigKey &&
      canApplyTailUpdate(lastBarsRef.current, transformedBars);

    if (isIncremental) {
      const updatePayload = buildCorePriceSeriesUpdate(transformedBars, {
        extendedHours,
        showSessionShading: renderSessionShading,
        shadePalette: COMPACT_SESSION_SHADE_PALETTE,
      });
      if (updatePayload) {
        s.candles.update(updatePayload.candle as any);
        s.line.update(updatePayload.closePoint);
        s.area.update(updatePayload.closePoint);
        s.baseline.update(updatePayload.closePoint);
        s.volume.update(updatePayload.volumePoint);
        s.sessionShading.update(updatePayload.sessionShadingPoint);
      }
    } else {
      const payload = buildCorePriceSeriesPayload(transformedBars, {
        extendedHours,
        showSessionShading: renderSessionShading,
        shadePalette: COMPACT_SESSION_SHADE_PALETTE,
      });
      if (isFootprintMode && footprintCandlesRef.current.length) {
        const fpCandles = footprintCandlesRef.current.map((candle) => ({
          time: candle.timestamp as UTCTimestamp,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
        }));
        s.candles.setData(fpCandles as any);
        // In footprint mode the other (hidden) series must NOT carry the wider base-bar history,
        // otherwise the time scale spans that full range and the ~N footprint bars cluster into a
        // small slice. Feed them the footprint timeline so the whole chart width shows footprint.
        const fpLine = fpCandles.map((c) => ({ time: c.time, value: c.close }));
        s.line.setData(fpLine as any);
        s.area.setData(fpLine as any);
        s.baseline.setData(fpLine as any);
        s.volume.setData([]);
        s.sessionShading.setData([]);
      } else {
        s.candles.setData(payload.candles as any);
        s.line.setData(payload.closeLine);
        s.area.setData(payload.closeLine);
        s.baseline.setData(payload.closeLine);
        s.volume.setData(payload.volume);
        s.sessionShading.setData(payload.sessionShading);
      }
    }
    if (transformedBars.length > 0) {
      s.baseline.applyOptions({
        baseValue: { type: "price", price: Number(transformedBars[0].close) },
      });
    }

    const previousBarsLength = lastBarsRef.current.length;
    lastBarsRef.current = transformedBars;
    lastRenderConfigKeyRef.current = renderConfigKey;
    s.volume.applyOptions({ visible: showVolume && !isFootprintMode });
    // In footprint mode every non-footprint series must be emptied; otherwise their base-bar
    // timestamps widen the shared time scale and fitContent can't zoom to the footprint bars,
    // clustering them into a small slice of the chart.
    s.delivery.setData(
      isFootprintMode
        ? []
        : deliverySeries.map((row) => ({
            time: Number(row.time) as UTCTimestamp,
            value: Number(row.value),
          })),
    );
    s.delivery.applyOptions({ visible: showDeliveryOverlay && !isFootprintMode });
    s.sessionShading.applyOptions({ visible: showSessionShading && !isFootprintMode });
    s.oi?.setData(
      isFootprintMode
        ? []
        : transformedBars.map((b) => ({
            time: Number(b.time) as UTCTimestamp,
            value: Number(b.volume ?? 0),
          })),
    );

    const ts = chartRef.current?.timeScale();
    if (ts) {
      const viewportKey = `${market}:${symbol}|${timeframe}`;
      const shouldAutoViewport =
        (lastAutoViewportKeyRef.current !== viewportKey) ||
        (previousBarsLength === 0 && transformedBars.length > 0);
      const intradayWindowBars =
        timeframe === "1m"
          ? 390
          : timeframe === "2m"
            ? 390
          : timeframe === "5m"
            ? 390
          : timeframe === "15m"
            ? 260
            : timeframe === "30m"
              ? 200
            : timeframe === "1h"
                ? 180
                : timeframe === "4h"
                  ? 120
                  : null;
      if (shouldAutoViewport) {
        if (intradayWindowBars && transformedBars.length > intradayWindowBars) {
          ts.setVisibleLogicalRange({
            from: Math.max(0, transformedBars.length - intradayWindowBars - 1),
            to: transformedBars.length + 2,
          });
        } else {
          ts.fitContent();
        }
        lastAutoViewportKeyRef.current = viewportKey;
      }
    }
  }, [transformedBars, showVolume, deliverySeries, showDeliveryOverlay, extendedHours, timeframe, showSessionShading, isFootprintMode]);

  useIndicators(chartApi, transformedBars, activeIndicators);

  useEffect(() => {
    if (!chartApi || !syncEvent || syncEvent.sourceId === panelId) return;
    const from = Math.max(0, syncEvent.timestamp - 60);
    const to = syncEvent.timestamp + 60;
    chartApi.timeScale().setVisibleRange({
      from: from as UTCTimestamp,
      to: to as UTCTimestamp,
    });
  }, [chartApi, panelId, syncEvent]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu]);

  const latestClose = transformedBars.length ? Number(transformedBars[transformedBars.length - 1].close) : undefined;

  return (
    <div
      className="relative z-0 h-full w-full rounded border border-terminal-border"
      onContextMenu={(e) => {
        if (!onAddToPortfolio) return;
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div ref={hostRef} className="h-full w-full" />
      <canvas
        ref={footprintCanvasRef}
        className={`pointer-events-none absolute inset-0 z-[3] ${isFootprintMode ? "block" : "hidden"}`}
        aria-hidden="true"
      />
      {showSessionLegend && (
        <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded border border-terminal-border bg-terminal-panel/95 px-2 py-1 text-[10px] text-terminal-text">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: "rgba(59, 143, 249, 0.16)" }} />
            {t("PRE")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: "rgba(148, 163, 184, 0.045)" }} />
            {t("RTH")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: "rgba(155, 89, 182, 0.16)" }} />
            {t("POST")}
          </span>
        </div>
      )}
      {contextMenu ? (
        <div
          className="fixed z-[120] w-44 rounded-sm border border-terminal-border bg-[#0F141B] p-1 shadow-2xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            type="button"
            className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-terminal-panel"
            onClick={() => {
              onAddToPortfolio?.(symbol, latestClose);
              setContextMenu(null);
            }}
          >
            {t("Add to Portfolio")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
