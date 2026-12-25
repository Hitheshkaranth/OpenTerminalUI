import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { createAlert, createScheduledReport, deleteAlert, deleteScheduledReport, downloadExport, fetchAlerts, fetchScheduledReportsState } from "../api/client";
import { TerminalButton } from "../components/terminal/TerminalButton";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { TerminalTable } from "../components/terminal/TerminalTable";
import { DataManager } from "../components/settings/DataManager";
import { APIKeyManager } from "../components/settings/APIKeyManager";
import { DataProvidersPanel } from "../components/settings/DataProvidersPanel";
import { ErrorBoundary } from "../components/common/ErrorBoundary";
import { useSettingsStore } from "../store/settingsStore";
import { LANGUAGE_OPTIONS, useLanguageStore, useT, type Language } from "../i18n";
import { COUNTRY_MARKETS } from "../types";
import type { AlertRule, CountryCode, MarketCode } from "../types";
import type { ThemeVariant } from "../store/settingsStore";
import type { ScheduledReport } from "../types";

type ScheduledReportRow = ScheduledReport & { last_status?: string | null; last_error?: string | null };

const ALERT_TYPE_OPTIONS = ["price", "technical", "fundamental", "composite"] as const;
const ALERT_CONDITION_OPTIONS = ["above", "below", "crosses"] as const;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;

export function SettingsPage() {
  const t = useT();
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);
  const selectedCountry = useSettingsStore((s) => s.selectedCountry);
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const displayCurrency = useSettingsStore((s) => s.displayCurrency);
  const realtimeMode = useSettingsStore((s) => s.realtimeMode);
  const newsAutoRefresh = useSettingsStore((s) => s.newsAutoRefresh);
  const newsRefreshSec = useSettingsStore((s) => s.newsRefreshSec);
  const density = useSettingsStore((s) => s.density);
  const textScale = useSettingsStore((s) => s.textScale);
  const terminalEffects = useSettingsStore((s) => s.terminalEffects);
  const setDensity = useSettingsStore((s) => s.setDensity);
  const setTextScale = useSettingsStore((s) => s.setTextScale);
  const setTerminalEffects = useSettingsStore((s) => s.setTerminalEffects);
  const themeVariant = useSettingsStore((s) => s.themeVariant);
  const customAccentColor = useSettingsStore((s) => s.customAccentColor);
  const setCustomAccentColor = useSettingsStore((s) => s.setCustomAccentColor);
  const hudOverlayEnabled = useSettingsStore((s) => s.hudOverlayEnabled);
  const setHudOverlayEnabled = useSettingsStore((s) => s.setHudOverlayEnabled);
  const tickerTapeVisible = useSettingsStore((s) => s.tickerTapeVisible);
  const setTickerTapeVisible = useSettingsStore((s) => s.setTickerTapeVisible);
  const setSelectedCountry = useSettingsStore((s) => s.setSelectedCountry);
  const setSelectedMarket = useSettingsStore((s) => s.setSelectedMarket);
  const setDisplayCurrency = useSettingsStore((s) => s.setDisplayCurrency);
  const setRealtimeMode = useSettingsStore((s) => s.setRealtimeMode);
  const setNewsAutoRefresh = useSettingsStore((s) => s.setNewsAutoRefresh);
  const setNewsRefreshSec = useSettingsStore((s) => s.setNewsRefreshSec);
  const setThemeVariant = useSettingsStore((s) => s.setThemeVariant);

  const [searchParams] = useSearchParams();
  const providersRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (searchParams.get("section") === "providers" && providersRef.current) {
      providersRef.current.scrollIntoView({ block: "start" });
    }
  }, [searchParams]);

  const [alerts, setAlerts] = useState<AlertRule[]>([]);
  const [ticker, setTicker] = useState("RELIANCE");
  const [alertType, setAlertType] = useState("price");
  const [condition, setCondition] = useState("above");
  const [threshold, setThreshold] = useState(3000);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledReportRow[]>([]);
  const [reportType, setReportType] = useState("portfolio_summary");
  const [frequency, setFrequency] = useState("daily");
  const [email, setEmail] = useState("");
  const [dataType, setDataType] = useState("positions");
  const [deliveryConfigured, setDeliveryConfigured] = useState<boolean | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const marketOptions = useMemo(() => COUNTRY_MARKETS[selectedCountry], [selectedCountry]);

  const load = async () => {
    try {
      setError(null);
      const [alertsRes, reportsRes] = await Promise.all([
        fetchAlerts(),
        fetchScheduledReportsState().catch(() => ({ items: [] as ScheduledReport[], deliveryConfigured: null })),
      ]);
      setAlerts(alertsRes || []);
      setScheduled(reportsRes.items || []);
      setDeliveryConfigured(reportsRes.deliveryConfigured);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to load alerts"));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-3 p-3">
      <div ref={providersRef}>
        <TerminalPanel title={t("Data Providers")} subtitle={t("What is live, what is missing, and what a key unlocks")}>
          <DataProvidersPanel />
        </TerminalPanel>
      </div>

      <TerminalPanel title={t("Language")} subtitle={t("Choose the interface language")}>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span>Language / 语言</span>
          <TerminalInput as="select" aria-label="Language / 语言" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
            {LANGUAGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </TerminalInput>
        </label>
      </TerminalPanel>

      <TerminalPanel title={t("UI Settings")} subtitle={t("Dense terminal defaults")}>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-6">
          <TerminalInput as="select" value={selectedCountry} onChange={(e) => setSelectedCountry(e.target.value as CountryCode)}>
            <option value="IN">{t("IN")}</option>
            <option value="US">{t("US")}</option>
          </TerminalInput>
          <TerminalInput as="select" value={selectedMarket} onChange={(e) => setSelectedMarket(e.target.value as MarketCode)}>
            {marketOptions.map((market) => (
              <option key={market} value={market}>
                {market}
              </option>
            ))}
          </TerminalInput>
          <TerminalInput as="select" value={displayCurrency} onChange={(e) => setDisplayCurrency(e.target.value as "INR" | "USD")} title={t("Display currency")}>
            <option value="INR">{t("INR")}</option>
            <option value="USD">{t("USD")}</option>
          </TerminalInput>
          <TerminalInput as="select" value={realtimeMode} onChange={(e) => setRealtimeMode(e.target.value as "polling" | "ws")}>
            <option value="polling">polling</option>
            <option value="ws">ws</option>
          </TerminalInput>
          <TerminalInput as="select" value={newsAutoRefresh ? "on" : "off"} onChange={(e) => setNewsAutoRefresh(e.target.value === "on")}>
            <option value="on">{t("news auto on")}</option>
            <option value="off">{t("news auto off")}</option>
          </TerminalInput>
          <TerminalInput
            type="number"
            min={5}
            value={newsRefreshSec}
            onChange={(e) => setNewsRefreshSec(Math.max(5, Number(e.target.value) || 60))}
            placeholder={t("news refresh sec")}
          />
        </div>
      </TerminalPanel>

      <TerminalPanel title={t("Appearance")}>
        <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
          <label>{t("Density")} <select aria-label={t("Density")} className="bg-terminal-bg p-2" value={density} onChange={(e) => setDensity(e.target.value as "compact" | "comfortable")}><option value="comfortable">{t("Comfortable")}</option><option value="compact">{t("Compact")}</option></select></label>
          <label>{t("Text size")} <select aria-label={t("Text size")} className="bg-terminal-bg p-2" value={textScale} onChange={(e) => setTextScale(Number(e.target.value))}>{[0.9, 1, 1.15, 1.25, 1.4].map((scale) => <option key={scale} value={scale}>{Math.round(scale * 100)}%</option>)}</select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={terminalEffects} onChange={(e) => setTerminalEffects(e.target.checked)} />{t("Decorative scanlines and vignette")}</label>
        </div>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          <TerminalInput as="select" value={themeVariant} onChange={(e) => setThemeVariant(e.target.value as ThemeVariant)}>
            <option value="terminal-noir">{t("Terminal Noir")}</option>
            <option value="classic-bloomberg">{t("Classic Bloomberg")}</option>
            <option value="light-desk">{t("Light Desk")}</option>
            <option value="custom">{t("Custom")}</option>
          </TerminalInput>
          {themeVariant === "custom" ? (
            <input
              type="color"
              className="h-8 w-12 cursor-pointer rounded border border-terminal-border bg-transparent p-0"
              aria-label={t("Custom accent color")}
              value={customAccentColor}
              onChange={(e) => setCustomAccentColor(e.target.value)}
            />
          ) : null}
          <div className="flex items-center gap-2 rounded border border-terminal-border bg-terminal-bg px-2 py-1.5">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={hudOverlayEnabled}
                onChange={(e) => setHudOverlayEnabled(e.target.checked)}
              />
              <span className="text-terminal-muted">{t("HUD overlay")}</span>
            </label>
          </div>
          <div className="flex items-center gap-2 rounded border border-terminal-border bg-terminal-bg px-2 py-1.5">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={tickerTapeVisible}
                onChange={(e) => setTickerTapeVisible(e.target.checked)}
              />
              <span className="text-terminal-muted">{t("Show ticker tape")}</span>
            </label>
          </div>
        </div>
      </TerminalPanel>

      <TerminalPanel title={t("Create Alert")}>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-6">
          <TerminalInput value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} />
          <TerminalInput as="select" value={alertType} onChange={(e) => setAlertType(e.target.value)}>
            {ALERT_TYPE_OPTIONS.map((value) => (
              <option key={value} value={value}>{t(`${value}@@alert`)}</option>
            ))}
          </TerminalInput>
          <TerminalInput as="select" value={condition} onChange={(e) => setCondition(e.target.value)}>
            {ALERT_CONDITION_OPTIONS.map((value) => (
              <option key={value} value={value}>{t(`${value}@@alert`)}</option>
            ))}
          </TerminalInput>
          <TerminalInput type="number" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          <TerminalInput value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("note")} />
          <TerminalButton
            variant="accent"
            onClick={async () => {
              try {
                await createAlert({ ticker, alert_type: alertType, condition, threshold, note });
                await load();
              } catch (e) {
                setError(e instanceof Error ? e.message : t("Failed to create alert"));
              }
            }}
          >
            {t("Add Alert")}
          </TerminalButton>
        </div>
      </TerminalPanel>

      {error && <div className="rounded-sm border border-terminal-neg bg-terminal-neg/10 p-2 text-xs text-terminal-neg">{error}</div>}

      <TerminalPanel title={t("Alert Rules ({count})", { count: (alerts || []).length })}>
        <TerminalTable
          rows={alerts || []}
          rowKey={(row) => String(row?.id || Math.random())}
          emptyText={t("No alert rules configured")}
          columns={[
            { key: "ticker", label: t("Ticker"), render: (row) => row.ticker },
            { key: "type", label: t("Type"), render: (row) => (row.alert_type ? t(`${row.alert_type}@@alert`) : "-") },
            { key: "condition", label: t("Condition"), render: (row) => (row.condition ? t(`${row.condition}@@alert`) : "-") },
            { key: "threshold", label: t("Threshold"), align: "right", render: (row) => row.threshold },
            { key: "note", label: t("Note"), render: (row) => row.note || "-" },
            {
              key: "action",
              label: t("Action"),
              align: "right",
              render: (row) => (
                <TerminalButton
                  variant="danger"
                  onClick={async () => {
                    try {
                      await deleteAlert(row.id);
                      await load();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : t("Failed to delete alert"));
                    }
                  }}
                >
                  {t("Delete")}
                </TerminalButton>
              ),
            },
          ]}
        />
      </TerminalPanel>

      <TerminalPanel title={t("Scheduled Reports")}>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-5">
          <TerminalInput value={reportType} onChange={(e) => setReportType(e.target.value)} placeholder={t("report type")} />
          <TerminalInput as="select" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="daily">{t("daily@@dataset")}</option>
            <option value="weekly">{t("weekly@@dataset")}</option>
          </TerminalInput>
          <TerminalInput value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("email")} />
          <TerminalInput as="select" value={dataType} onChange={(e) => setDataType(e.target.value)}>
            <option value="positions">{t("positions@@dataset")}</option>
            <option value="watchlist">{t("watchlist@@dataset")}</option>
            <option value="trades">{t("trades@@dataset")}</option>
            <option value="screening_results">{t("screening_results@@dataset")}</option>
            <option value="backtest_trades">{t("backtest_trades@@dataset")}</option>
          </TerminalInput>
          <TerminalButton
            variant="accent"
            onClick={async () => {
              setScheduleError(null);
              if (!EMAIL_PATTERN.test(email.trim())) {
                setScheduleError(t("Enter a valid email address"));
                return;
              }
              try {
                await createScheduledReport({ report_type: reportType, frequency, email: email.trim(), data_type: dataType });
                await load();
              } catch (e) {
                setScheduleError(e instanceof Error ? e.message : t("Failed to save schedule"));
              }
            }}
          >
            {t("Save")}
          </TerminalButton>
        </div>
        {scheduleError ? (
          <div role="alert" className="mt-2 rounded-sm border border-terminal-neg bg-terminal-neg/10 p-2 text-xs text-terminal-neg">{scheduleError}</div>
        ) : null}
        {deliveryConfigured === false ? (
          <div className="mt-2 rounded-sm border border-terminal-warn/60 bg-terminal-warn/10 p-2 text-xs text-terminal-warn">
            {t("Email delivery is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD on the server; until then schedules are saved but no email is sent.")}
          </div>
        ) : null}
        <div className="mt-3 space-y-2 text-xs">
          {scheduled.map((row) => (
            <div key={row.id} className="flex items-center justify-between rounded border border-terminal-border bg-terminal-bg px-2 py-1">
              <span className="text-terminal-muted">
                {row.report_type} | {t(`${row.frequency}@@dataset`)} | {row.email} | {t(`${row.data_type}@@dataset`)}
                {row.last_status === "failed" && row.last_error ? (
                  <span className="ml-2 text-terminal-neg">{t("Last delivery failed: {error}", { error: row.last_error })}</span>
                ) : null}
              </span>
              <TerminalButton
                variant="danger"
                onClick={async () => {
                  setScheduleError(null);
                  try {
                    await deleteScheduledReport(row.id);
                  } catch (e) {
                    setScheduleError(e instanceof Error ? e.message : t("Failed to delete schedule"));
                  }
                  await load();
                }}
              >
                {t("Delete")}
              </TerminalButton>
            </div>
          ))}
          {!scheduled.length ? <div className="text-terminal-muted">{t("No schedules configured.")}</div> : null}
        </div>
      </TerminalPanel>

      <TerminalPanel title={t("Data Export")}>
        <div className="flex flex-wrap gap-2">
          {["watchlist", "positions", "trades", "screening_results", "backtest_trades"].map((kind) => (
            <div key={kind} className="flex items-center gap-1 rounded border border-terminal-border bg-terminal-bg px-2 py-1">
              <span className="text-xs text-terminal-muted">{t(`${kind}@@dataset`)}</span>
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <TerminalButton
                  key={`${kind}-${fmt}`}
                  disabled={exportingKey !== null}
                  onClick={async () => {
                    setExportError(null);
                    setExportingKey(`${kind}-${fmt}`);
                    try {
                      const blob = await downloadExport(kind, fmt);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${kind}.${fmt}`;
                      a.click();
                      URL.revokeObjectURL(url);
                    } catch (e) {
                      setExportError(e instanceof Error && e.message ? e.message : t("Export failed."));
                    } finally {
                      setExportingKey(null);
                    }
                  }}
                >
                  {fmt}
                </TerminalButton>
              ))}
            </div>
          ))}
        </div>
        {exportError ? (
          <div role="alert" className="mt-2 rounded-sm border border-terminal-neg bg-terminal-neg/10 p-2 text-xs text-terminal-neg">
            {t("Export failed: {error}", { error: exportError })}
          </div>
        ) : null}
      </TerminalPanel>

      <TerminalPanel title={t("Backtest Data")}>
        <ErrorBoundary>
          <DataManager />
        </ErrorBoundary>
      </TerminalPanel>

      <ErrorBoundary>
        <APIKeyManager />
      </ErrorBoundary>
    </div>
  );
}
