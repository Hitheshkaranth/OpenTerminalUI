import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SeriesMock = { options: Record<string, unknown>; setData: ReturnType<typeof vi.fn> };

const { chartState } = vi.hoisted(() => ({
  chartState: { click: null as ((param: unknown) => void) | null, series: [] as SeriesMock[] },
}));

vi.mock("lightweight-charts", async (importOriginal) => {
  const { vi } = await import("vitest");
  const timeScale = {
    fitContent: vi.fn(),
    applyOptions: vi.fn(),
    setVisibleRange: vi.fn(),
    setVisibleLogicalRange: vi.fn(),
    getVisibleRange: vi.fn(() => null),
    getVisibleLogicalRange: vi.fn(() => null),
    subscribeVisibleTimeRangeChange: vi.fn(),
    unsubscribeVisibleTimeRangeChange: vi.fn(),
    subscribeVisibleLogicalRangeChange: vi.fn(),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
    timeToCoordinate: vi.fn(() => 50),
    coordinateToTime: vi.fn(() => null),
    scrollToRealTime: vi.fn(),
    scrollToPosition: vi.fn(),
    scrollPosition: vi.fn(() => 0),
  };
  const createChart = () => ({
    addSeries: (_type: unknown, options: Record<string, unknown> = {}) => {
      const series = {
        options,
        setData: vi.fn(),
        update: vi.fn(),
        applyOptions: vi.fn(),
        createPriceLine: vi.fn(() => ({ applyOptions: vi.fn() })),
        removePriceLine: vi.fn(),
        priceToCoordinate: vi.fn((price: number) => price),
        coordinateToPrice: vi.fn((y: number) => y),
        priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
        attachPrimitive: vi.fn(),
        detachPrimitive: vi.fn(),
      };
      chartState.series.push(series);
      return series;
    },
    removeSeries: (series: SeriesMock) => {
      chartState.series = chartState.series.filter((item) => item !== series);
    },
    subscribeClick: (handler: (param: unknown) => void) => {
      chartState.click = handler;
    },
    unsubscribeClick: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    unsubscribeCrosshairMove: vi.fn(),
    setCrosshairPosition: vi.fn(),
    clearCrosshairPosition: vi.fn(),
    applyOptions: vi.fn(),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
    timeScale: () => timeScale,
    panes: () => [],
    remove: vi.fn(),
  });
  return { ...(await importOriginal<typeof import("lightweight-charts")>()), createChart };
});

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  listChartDrawings: vi.fn(async () => []),
  createChartDrawing: vi.fn(async () => ({ id: "remote-1" })),
  updateChartDrawing: vi.fn(async () => ({})),
  deleteChartDrawing: vi.fn(async () => ({})),
}));

import { TradingChart } from "../components/chart/TradingChart";

const START = 1_700_000_000;
const DAY = 86_400;
const BARS = [
  { t: START, o: 90, h: 91, l: 89, c: 90, v: 500 },
  { t: START + DAY, o: 100, h: 102, l: 98, c: 100, v: 100 },
  { t: START + 2 * DAY, o: 110, h: 112, l: 108, c: 110, v: 300 },
];

// Stable identity: an omitted contextEvents defaults to a new array on every render.
const NO_EVENTS: never[] = [];

const drawnCurves = () =>
  chartState.series
    .filter((series) => series.options.color === "#7ea6e0")
    .map((series) => ({ lineWidth: series.options.lineWidth, points: series.setData.mock.calls[0]?.[0] }));

async function placeDrawing(drawMode: "anchored_vwap" | "hline") {
  render(
    <TradingChart
      ticker="AAPL"
      data={BARS}
      mode="candles"
      timeframe="1D"
      drawMode={drawMode}
      contextEvents={NO_EVENTS}
    />,
  );
  await waitFor(() => expect(chartState.click).not.toBeNull());
  act(() => chartState.click?.({ time: START + DAY, point: { x: 50, y: 100 }, seriesData: new Map() }));
}

describe("TradingChart single-click drawing tools", () => {
  beforeEach(() => {
    localStorage.clear();
    chartState.click = null;
    chartState.series = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  it("draws the VWAP and its bands from the clicked bar onwards", async () => {
    await placeDrawing("anchored_vwap");

    await waitFor(() => expect(drawnCurves()).toHaveLength(5));
    const [vwap, ...bands] = drawnCurves();
    // (100 * 100 + 110 * 300) / 400 = 107.5; the bar before the anchor is left out.
    expect(vwap).toEqual({
      lineWidth: 2,
      points: [
        { time: START + DAY, value: 100 },
        { time: START + 2 * DAY, value: 107.5 },
      ],
    });
    expect(bands.every((band) => band.lineWidth === 1 && band.points.length === 2)).toBe(true);
  });

  it("settles on the drawing's own style after placing it", async () => {
    const setItem = vi.spyOn(localStorage, "setItem");
    await placeDrawing("hline");

    await waitFor(() => {
      const saved = setItem.mock.calls.map(([, value]) => value).filter((value) => value.includes("hline"));
      expect(saved.at(-1)).toContain('"lineStyle":"dashed"');
    });
  });
});
