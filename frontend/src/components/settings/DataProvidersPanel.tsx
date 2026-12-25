import { useState, useMemo, useContext, useEffect, useRef } from "react";

import { useProvidersStatus } from "../../api/providers";
import { testProvider, useProviderKeys } from "../../api/providerKeys";
import { AuthContextRef } from "../../contexts/AuthContext";
import { TerminalBadge } from "../terminal/TerminalBadge";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalTable } from "../terminal/TerminalTable";
import { formatDistanceToNow } from "date-fns";
import { ProviderKeyForm } from "./ProviderKeyForm";
import { useT } from "../../i18n";
import { dateFnsLocale } from "../../i18n/format";
import { localizeProviderError, localizeUnlocks } from "../../lib/providerText";

// English keeps the bare distance ("2 minutes"); Chinese adds the suffix ("2 分钟前").
function relativeOptions() {
  const locale = dateFnsLocale();
  return locale ? { locale, addSuffix: true } : undefined;
}

export function DataProvidersPanel() {
  const t = useT();
  const { data, isLoading, error, refetch } = useProvidersStatus();
  const authCtx = useContext(AuthContextRef);
  const isAdmin = String(authCtx?.user?.role ?? "").toLowerCase() === "admin";
  const keysQuery = useProviderKeys(isAdmin);
  const [testResults, setTestResults] = useState<Record<string, { status: string; last_error: string | null; loading: boolean }>>({});
  const [openProvider, setOpenProvider] = useState<string | null>(null);
  // The key form renders below the provider table, usually off-screen: bring it into view.
  const keyFormRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openProvider) return;
    const node = keyFormRef.current;
    if (!node) return;
    node.scrollIntoView?.({ behavior: "smooth", block: "start" });
    node.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true });
  }, [openProvider]);

  if (isLoading) {
    return <div className="text-xs text-terminal-muted">{t("Checking providers…")}</div>;
  }

  if (error) {
    return <div className="text-xs text-terminal-neg">{t("Could not reach /api/providers/status")}</div>;
  }

  if (!data) {
    return null;
  }

  const overallBadge = data.overall === "ok" ? (
    <TerminalBadge variant="live" dot>{t("OK")}</TerminalBadge>
  ) : data.overall === "degraded" ? (
    <TerminalBadge variant="warn" dot>{t("DEGRADED")}</TerminalBadge>
  ) : (
    <TerminalBadge variant="danger" dot>{t("DOWN")}</TerminalBadge>
  );

  const checkedAtDate = data.checked_at ? new Date(data.checked_at) : null;
  const checkedRelative = checkedAtDate && !isNaN(checkedAtDate.getTime())
    ? formatDistanceToNow(checkedAtDate, relativeOptions())
    : "";

  const columns: Array<import("../../components/terminal/TerminalTable").TerminalTableColumn<import("../../api/providers").ProviderStatus>> = [
    {
      key: "provider",
      label: t("Provider"),
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="text-terminal-text">{row.name}</span>
          {row.markets.length > 0 && (
            <div className="flex flex-wrap gap-0.5">
              {row.markets.map((m) => (
                <span key={m} className="rounded-sm border border-terminal-border px-1 py-0.5 text-[9px] text-terminal-muted">
                  {m}
                </span>
              ))}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      label: t("Status"),
      render: (row) => {
        const badge = row.status === "ok" ? (
          <TerminalBadge variant="live" dot>{t("OK")}</TerminalBadge>
        ) : row.status === "degraded" ? (
          <TerminalBadge variant="warn" dot>{t("DEGRADED")}</TerminalBadge>
        ) : row.status === "down" ? (
          <TerminalBadge variant="danger" dot>{t("DOWN")}</TerminalBadge>
        ) : (
          <TerminalBadge variant="neutral" dot>{t("NOT CONFIGURED")}</TerminalBadge>
        );
        return badge;
      },
    },
    {
      key: "last_success",
      label: t("Last success"),
      align: "right",
      render: (row) => {
        if (!row.last_success_at) return <span className="text-terminal-muted">—</span>;
        const date = new Date(row.last_success_at);
        if (isNaN(date.getTime())) return <span className="text-terminal-muted">—</span>;
        return <span className="text-terminal-text">{formatDistanceToNow(date, relativeOptions())}</span>;
      },
    },
    {
      key: "unlocks",
      label: t("Unlocks"),
      render: (row) => {
        if (!row.unlocks.length) return <span className="text-terminal-muted">—</span>;
        return <span className="text-terminal-text">{localizeUnlocks(row.unlocks, t, t(", @@list"))}</span>;
      },
    },
    {
      key: "setup",
      label: t("Setup"),
      render: (row) => {
        if (row.configured && row.last_error) {
          const lastError = localizeProviderError(row.last_error, t);
          const truncated = lastError.length > 80
            ? lastError.slice(0, 80)
            : lastError;
          return (
            <span className="font-mono text-xs text-terminal-muted" title={lastError}>
              {truncated}
            </span>
          );
        }
        if (!row.configured && row.env_keys.length > 0) {
          return (
            <span className="font-mono text-[11px] text-terminal-muted">
              {t("Set {keys} in .env, then restart", { keys: row.env_keys.join(", ") })}
            </span>
          );
        }
        return <span className="text-terminal-muted">—</span>;
      },
    },
    {
      key: "keys",
      label: t("Keys"),
      align: "right",
      render: (row) => {
        if (!isAdmin) {
          return <span className="text-[10px] text-terminal-muted">{t("Sign in as admin to manage keys")}</span>;
        }
        if (row.env_keys.length === 0) {
          return <span className="text-terminal-muted">—</span>;
        }
        return (
          <TerminalButton
            size="sm"
            variant="default"
            onClick={() => setOpenProvider(openProvider === row.id ? null : row.id)}
          >
            {t("Set keys")}
          </TerminalButton>
        );
      },
    },
    {
      key: "test",
      label: t("Test"),
      align: "right",
      render: (row) => {
        if (!isAdmin) {
          return <span className="text-[10px] text-terminal-muted">—</span>;
        }
        const result = testResults[row.id];
        const isLoadingTest = result?.loading ?? false;

        const handleTest = async () => {
          setTestResults((prev) => ({
            ...prev,
            [row.id]: { ...prev[row.id], loading: true },
          }));
          try {
            const res = await testProvider(row.id);
            setTestResults((prev) => ({
              ...prev,
              [row.id]: { status: res.status, last_error: res.last_error, loading: false },
            }));
          } catch {
            setTestResults((prev) => ({
              ...prev,
              [row.id]: { status: "down", last_error: t("Test failed"), loading: false },
            }));
          }
        };

        const statusBadge = result ? (
          result.status === "ok" ? (
            <TerminalBadge variant="live" dot>{t("OK")}</TerminalBadge>
          ) : result.status === "degraded" ? (
            <TerminalBadge variant="warn" dot>{t("DEGRADED")}</TerminalBadge>
          ) : result.status === "unconfigured" ? (
            <TerminalBadge variant="neutral" dot>{t("NOT CONFIGURED")}</TerminalBadge>
          ) : (
            <TerminalBadge variant="danger" dot>{t("DOWN")}</TerminalBadge>
          )
        ) : null;

        return (
          <div className="flex items-center justify-end gap-1">
            {statusBadge}
            {result?.last_error && (
              <span className="text-[10px] text-terminal-neg">{localizeProviderError(result.last_error, t)}</span>
            )}
            <TerminalButton
              size="sm"
              variant="default"
              loading={isLoadingTest}
              onClick={handleTest}
            >
              {t("Test")}
            </TerminalButton>
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <section aria-label={t("Provider setup checklist")} className="mb-4 border-b border-terminal-border pb-4">
        <h3 className="mb-2 text-sm font-semibold">{t("Set up your research desk")}</h3>
        <p className="mb-3 text-sm text-terminal-muted">{t("Choose the capabilities you need, configure a provider, then test the connection. A configured key does not guarantee coverage for every instrument.")}</p>
        <ul className="space-y-2 text-sm">
          {data.providers.filter((provider) => provider.unlocks.length > 0).map((provider) => <li key={provider.id} className="flex flex-wrap items-center justify-between gap-2">
            <span><strong>{provider.name}</strong>: {localizeUnlocks(provider.unlocks, t, t(", @@list"))}</span>
            <span>{provider.status === "ok" ? t("Connection healthy") : provider.status === "degraded" ? t("Limited availability") : provider.configured ? t("Connection needs attention") : t("Setup required")}{isAdmin && provider.env_keys.length > 0 && <button type="button" className="ml-2 underline" onClick={() => setOpenProvider(provider.id)}>{t("Configure {name}", { name: provider.name })}</button>}</span>
          </li>)}
        </ul>
      </section>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-terminal-muted">{t("Overall:")}</span>
          {overallBadge}
          {checkedRelative && (
            <span className="text-[11px] text-terminal-muted">{t("Checked {time}@@relative", { time: checkedRelative })}</span>
          )}
        </div>
        <TerminalButton size="sm" variant="default" onClick={() => void refetch()}>
          {t("Refresh")}
        </TerminalButton>
      </div>
      <TerminalTable<import("../../api/providers").ProviderStatus>
        columns={columns}
        rows={data.providers}
        rowKey={(row) => row.id}
        emptyText={t("No providers configured")}
        density="compact"
      />
      {isAdmin && openProvider && (
        <div className="mt-2 scroll-mt-4" ref={keyFormRef} data-testid="provider-key-form-region">
          {(() => {
            const providerData = data.providers.find((p) => p.id === openProvider);
            if (!providerData) return null;
            // All key rows for this provider (Kite has three); the form matches by name.
            const rows = (keysQuery.data?.keys ?? []).filter((k) => k.provider === providerData.id);
            return (
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-terminal-muted">{providerData.name}</span>
                  <TerminalButton size="sm" variant="ghost" onClick={() => setOpenProvider(null)}>
                    {t("Close")}
                  </TerminalButton>
                </div>
                <ProviderKeyForm
                  providerId={providerData.id}
                  envKeys={providerData.env_keys}
                  rows={rows}
                  onSaved={() => {
                    // Keep the form open so the "applied live / restart required" line is readable.
                    void keysQuery.refetch();
                    void refetch();
                  }}
                />
              </div>
            );
          })()}
        </div>
      )}
      {!isAdmin && (
        <div className="mt-2 text-[11px] text-terminal-muted">
          {t("Sign in as admin to manage keys")}
        </div>
      )}
    </div>
  );
}