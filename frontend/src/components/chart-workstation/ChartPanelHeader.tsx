import { useMemo } from "react";
import { TickerDropdown } from "./TickerDropdown";
import ExtendedHoursToggle from "./ExtendedHoursToggle";
import { GapBadge, type GapInfo } from "../chart/GapAnalysis";
import type { ChartSlot, ChartSlotTimeframe, ChartSlotType, SlotMarket, ExtendedHoursConfig } from "../../store/chartWorkstationStore";
import { TerminalBadge } from "../terminal/TerminalBadge";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalDropdown } from "../terminal/TerminalDropdown";
import { TerminalTooltip } from "../terminal/TerminalTooltip";
import type { WorkspaceLinkGroup } from "../../pages/ChartWorkstationPage";
import "./ChartWorkstation.css";
import { useT } from "../../i18n";

const TIMEFRAMES: ChartSlotTimeframe[] = ["1m", "5m", "15m", "1h", "1D", "1W", "1M"];
const CHART_TYPES: ChartSlotType[] = ["candle", "line", "area"];

interface Props {
  slot: ChartSlot;
  isActive: boolean;
  isFullscreen: boolean;
  panelIndex?: number;
  visiblePanelCount?: number;
  dense?: boolean;
  linkGroup: WorkspaceLinkGroup;
  onLinkGroupChange: (group: WorkspaceLinkGroup) => void;
  onTickerChange: (ticker: string, market: SlotMarket, companyName?: string | null) => void;
  onTimeframeChange: (tf: ChartSlotTimeframe) => void;
  onChartTypeChange: (type: ChartSlotType) => void;
  onETHChange: (eth: Partial<ExtendedHoursConfig>) => void;
  onRemove: () => void;
  onToggleFullscreen: () => void;
  chartData?: any[];
}

export function ChartPanelHeader({
  slot,
  isActive,
  isFullscreen,
  panelIndex = 1,
  visiblePanelCount = 1,
  dense = false,
  linkGroup,
  onLinkGroupChange,
  onTickerChange,
  onTimeframeChange,
  onChartTypeChange,
  onETHChange,
  onRemove,
  onToggleFullscreen,
  chartData = [],
}: Props) {
  const t = useT();
  const isDailyPlus = ["1D", "1W", "1M"].includes(slot.timeframe);

  const gap: GapInfo | null = useMemo(() => {
    if (!chartData || chartData.length < 2) return null;

    // Find the first RTH candle of the most recent day
    const lastDayStr = new Date(chartData[chartData.length - 1].t * 1000).toDateString();
    const lastDayBars = chartData.filter(b => new Date(b.t * 1000).toDateString() === lastDayStr);
    const firstRth = lastDayBars.find(b => b.s === "rth");

    // Find the last candle of the previous day
    const prevDayBars = chartData.filter(b => new Date(b.t * 1000).toDateString() !== lastDayStr);
    const lastPrevDay = prevDayBars.length > 0 ? prevDayBars[prevDayBars.length - 1] : null;

    if (!firstRth || !lastPrevDay) return null;

    const diff = firstRth.o - lastPrevDay.c;
    const pct = (diff / lastPrevDay.c) * 100;

    return {
      previousClose: lastPrevDay.c,
      preMarketHigh: Math.max(...lastDayBars.filter(b => b.s !== "rth").map(b => b.h), firstRth.h),
      preMarketLow: Math.min(...lastDayBars.filter(b => b.s !== "rth").map(b => b.l), firstRth.l),
      openPrice: firstRth.o,
      gapAmount: diff,
      gapPercent: pct,
      gapType: pct > 0.1 ? "gap_up" : pct < -0.1 ? "gap_down" : "flat",
      gapFilled: pct > 0 ? lastDayBars.some(b => b.l <= lastPrevDay.c) : lastDayBars.some(b => b.h >= lastPrevDay.c)
    };
  }, [chartData]);

  return (
    <div
      className="chart-panel-header flex flex-col gap-1.5 border-b border-terminal-border bg-terminal-panel px-2 py-1 md:flex-row md:items-center"
      data-testid={`cw-panel-header-${slot.id}`}
      data-density={dense ? "dense" : "comfortable"}
    >
      <div className="flex min-w-0 items-center gap-2">
        <TerminalBadge variant={isActive ? "accent" : "neutral"} size="sm" className="font-bold">
          {`P${panelIndex}/${visiblePanelCount}`}
        </TerminalBadge>

        <TickerDropdown
          value={slot.ticker}
          market={slot.market}
          onChange={onTickerChange}
          inputClassName={dense ? "w-24" : "w-28"}
        />

        {!dense && slot.companyName ? (
          <span className="hidden max-w-40 truncate text-[10px] text-terminal-muted lg:inline" title={slot.companyName}>
            {slot.companyName}
          </span>
        ) : null}

        <TerminalBadge variant="neutral" size="sm" className="font-bold">
          {slot.market}
        </TerminalBadge>

        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <TerminalBadge variant={isActive ? "accent" : "neutral"} size="sm">
            {isActive ? t("ACTIVE") : t("READY")}
          </TerminalBadge>
        </div>
      </div>

      <div className="flex min-w-0 items-center gap-1 overflow-x-auto md:flex-1 md:justify-between">
        <div className="flex min-w-0 items-center gap-1">
          <TerminalDropdown
            label={`L-${linkGroup === "off" ? t("OFF") : linkGroup}`}
            aria-label={t("Change link group")}
            size="sm"
            variant="ghost"
            items={[
              { id: "off", label: t("OFF"), badge: linkGroup === "off" ? t("ACTIVE") : undefined },
              { id: "A", label: "A", badge: linkGroup === "A" ? t("ACTIVE") : undefined },
              { id: "B", label: "B", badge: linkGroup === "B" ? t("ACTIVE") : undefined },
              { id: "C", label: "C", badge: linkGroup === "C" ? t("ACTIVE") : undefined },
            ]}
            onSelect={(id) => {
              if (id === "off" || id === "A" || id === "B" || id === "C") {
                onLinkGroupChange(id);
              }
            }}
          />

          <TerminalDropdown
            label={slot.timeframe}
            aria-label={t("Change timeframe")}
            size="sm"
            variant="ghost"
            items={TIMEFRAMES.map((tf) => ({
              id: tf,
              label: tf,
              badge: tf === slot.timeframe ? t("ACTIVE") : undefined,
            }))}
            onSelect={(id) => {
              if (TIMEFRAMES.includes(id as ChartSlotTimeframe)) {
                onTimeframeChange(id as ChartSlotTimeframe);
              }
            }}
          />

          <TerminalDropdown
            label={t(slot.chartType.toUpperCase())}
            aria-label={t("Change chart type")}
            size="sm"
            variant="ghost"
            items={CHART_TYPES.map((type) => ({
              id: type,
              label: t(type.toUpperCase()),
              badge: type === slot.chartType ? t("ACTIVE") : undefined,
            }))}
            onSelect={(id) => {
              if (CHART_TYPES.includes(id as ChartSlotType)) {
                onChartTypeChange(id as ChartSlotType);
              }
            }}
          />

          {!dense ? (
            <ExtendedHoursToggle
              value={slot.extendedHours}
              onChange={onETHChange}
              market={slot.market}
              disabled={isDailyPlus}
            />
          ) : null}

          {!dense && gap ? <GapBadge gap={gap} /> : null}
        </div>

        <div className="ml-auto flex items-center gap-1">
        <TerminalTooltip content={isFullscreen ? t("Exit fullscreen") : t("Fullscreen")}>
          <span>
            <TerminalButton
              type="button"
              size="sm"
              variant={isFullscreen ? "accent" : "ghost"}
              className="min-w-8 px-1.5"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? t("Exit fullscreen") : t("Fullscreen chart")}
            >
              {isFullscreen ? t("Exit") : t("FS")}
            </TerminalButton>
          </span>
        </TerminalTooltip>

        <TerminalTooltip content={t("Remove chart")}>
          <span>
            <TerminalButton
              type="button"
              size="sm"
              variant="danger"
              className="min-w-8 px-1.5"
              onClick={onRemove}
              aria-label={t("Remove chart")}
              data-testid={`remove-chart-${slot.id}`}
            >
              X
            </TerminalButton>
          </span>
        </TerminalTooltip>
        </div>
      </div>
    </div>
  );
}
