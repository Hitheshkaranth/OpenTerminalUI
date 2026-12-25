import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { TerminalTable } from "../components/terminal/TerminalTable";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { TerminalBadge } from "../components/terminal/TerminalBadge";
import { api } from "../api/client";
import { useT } from "../i18n";

export function DividendDashboardPage() {
  const t = useT();
  const [activeTab, setTab] = useState<"calendar" | "income" | "analysis" | "aristocrats">("calendar");
  const [calendar, setCalendar] = useState<any[]>([]);
  const [income, setIncome] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [aristocrats, setAristocrats] = useState<any[]>([]);
  const [symbol, setSymbol] = useState("RELIANCE");
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      if (activeTab === "calendar") {
        const res = await api.get("/dividends/calendar");
        setCalendar(res.data);
      } else if (activeTab === "income") {
        const res = await api.get("/dividends/portfolio-income");
        setIncome(res.data);
      } else if (activeTab === "analysis") {
        const res = await api.get(`/dividends/history/${symbol}`);
        setHistory(res.data);
      } else if (activeTab === "aristocrats") {
        const res = await api.get("/dividends/aristocrats");
        setAristocrats(res.data);
      }
    } catch (e) {
      console.error("Failed to load dividend data", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [activeTab]);

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center gap-2 mb-2">
        <button
          onClick={() => setTab("calendar")}
          className={`px-3 py-1 text-xs rounded border ${activeTab === "calendar" ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
        >
          {t("Upcoming Calendar")}
        </button>
        <button
          onClick={() => setTab("income")}
          className={`px-3 py-1 text-xs rounded border ${activeTab === "income" ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
        >
          {t("Portfolio Income")}
        </button>
        <button
          onClick={() => setTab("analysis")}
          className={`px-3 py-1 text-xs rounded border ${activeTab === "analysis" ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
        >
          {t("Stock Analysis")}
        </button>
        <button
          onClick={() => setTab("aristocrats")}
          className={`px-3 py-1 text-xs rounded border ${activeTab === "aristocrats" ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
        >
          {t("Aristocrats")}
        </button>
      </div>

      {activeTab === "calendar" && (
        <TerminalPanel title={t("Upcoming Dividends")} subtitle={t("Ex-dates in the next 30 days (NSE corporate-action filings)")}>
          {!loading && calendar.length === 0 ? (
            <div className="py-3 text-xs text-terminal-muted">{t("No dividend ex-dates announced in the next 30 days, or the filings source is unavailable.")}</div>
          ) : null}
          <TerminalTable
            rows={calendar}
            rowKey={(r) => r.symbol + r.ex_date}
            columns={[
              { key: "symbol", label: t("Symbol"), render: (r) => r.symbol },
              { key: "ex_date", label: t("Ex-Date"), render: (r) => r.ex_date },
              { key: "amount", label: t("Amount"), align: "right", render: (r) => (typeof r.amount === "number" ? r.amount.toFixed(2) : "—") },
              { key: "type", label: t("Type"), render: (r) => r.type },
            ]}
          />
        </TerminalPanel>
      )}

      {activeTab === "income" && income && income.annual_income == null && (
        <TerminalPanel title={t("Portfolio Income")}>
          <div className="py-3 text-xs text-terminal-muted">{t("No portfolio holdings found — add holdings to project dividend income.")}</div>
        </TerminalPanel>
      )}

      {activeTab === "income" && income && income.annual_income != null && (
        <div className="grid gap-3 lg:grid-cols-3">
          <TerminalPanel title={t("Annual Projection")} className="lg:col-span-1">
            <div className="text-3xl font-bold text-terminal-pos mt-4">
              ₹{income.annual_income.toLocaleString()}
            </div>
            <p className="text-xs text-terminal-muted mt-2">{t("Projected income based on current holdings")}</p>
          </TerminalPanel>
          <TerminalPanel title={t("Monthly Breakdown")} className="lg:col-span-2">
            <div className="h-48 w-full mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={income.monthly_breakdown}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#2a2f3a" />
                  <XAxis dataKey="month" tick={{ fill: "#8e98a8", fontSize: 10 }} />
                  <YAxis tick={{ fill: "#8e98a8", fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="amount" name={t("amount")} fill="#00c176" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </TerminalPanel>
        </div>
      )}

      {activeTab === "analysis" && (
        <TerminalPanel title={t("Dividend History")} actions={
          <div className="flex gap-2">
            <TerminalInput size="sm" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} />
            <button onClick={loadData} className="px-2 py-1 bg-terminal-accent text-terminal-bg text-[10px] rounded">{t("Go")}</button>
          </div>
        }>
          {!loading && history.length === 0 ? (
            <div className="py-3 text-xs text-terminal-muted">{t("No dividend history found for {symbol}.", { symbol })}</div>
          ) : null}
          <div className="h-64 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#2a2f3a" />
                <XAxis dataKey="date" tick={{ fill: "#8e98a8", fontSize: 10 }} />
                <YAxis tick={{ fill: "#8e98a8", fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="amount" name={t("amount")} fill="#5aa9ff" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </TerminalPanel>
      )}

      {activeTab === "aristocrats" && (
        <TerminalPanel title={t("Dividend Aristocrats")} subtitle={t("Consecutive years of dividend growth (from filing history)")}>
          {!loading && aristocrats.length === 0 ? (
            <div className="py-3 text-xs text-terminal-muted">{t("No stocks with 3+ consecutive years of dividend growth found, or the filings source is unavailable.")}</div>
          ) : null}
          <TerminalTable
            rows={aristocrats}
            rowKey={(r) => r.symbol}
            columns={[
              { key: "symbol", label: t("Symbol"), render: (r) => r.symbol },
              { key: "years_growth", label: t("Years of Growth"), align: "right", render: (r) => r.years_growth },
              { key: "yield", label: t("Yield %"), align: "right", render: (r) => (typeof r.yield === "number" ? `${r.yield}%` : "—") },
            ]}
          />
        </TerminalPanel>
      )}
    </div>
  );
}
