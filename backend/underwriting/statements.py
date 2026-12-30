"""One canonical annual statement per fiscal year, built from the raw provider payload.

Every fundamental calculation reads these objects, so each number has a single definition.
A field the provider did not supply is ``None``; it is never replaced with zero.
Outflows (capex, dividends, buybacks, acquisitions) are stored as positive amounts.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Any


@dataclass(frozen=True)
class AnnualStatement:
    fiscal_end: str
    source: str
    currency: str | None = None
    revenue: float | None = None
    cost_of_revenue: float | None = None
    gross_profit: float | None = None
    sga: float | None = None
    depreciation: float | None = None
    ebitda: float | None = None
    ebit: float | None = None
    interest_expense: float | None = None
    pretax_income: float | None = None
    tax_provision: float | None = None
    tax_rate: float | None = None
    net_income: float | None = None
    shares: float | None = None
    total_assets: float | None = None
    current_assets: float | None = None
    current_liabilities: float | None = None
    cash: float | None = None
    receivables: float | None = None
    inventory: float | None = None
    payables: float | None = None
    net_ppe: float | None = None
    total_liabilities: float | None = None
    equity: float | None = None
    minority_interest: float | None = None
    preferred: float | None = None
    retained_earnings: float | None = None
    total_debt: float | None = None
    long_term_debt: float | None = None
    invested_capital: float | None = None
    operating_cash_flow: float | None = None
    capex: float | None = None
    free_cash_flow: float | None = None
    dividends: float | None = None
    buybacks: float | None = None
    issuance: float | None = None
    stock_comp: float | None = None
    acquisitions: float | None = None
    # field name -> provider series actually used, when it is not the first choice
    substitutions: dict[str, str] = field(default_factory=dict)


# First available series wins, per fiscal year.
_YAHOO: dict[str, tuple[str, ...]] = {
    "revenue": ("TotalRevenue", "OperatingRevenue"),
    "cost_of_revenue": ("CostOfRevenue",),
    "gross_profit": ("GrossProfit",),
    "sga": ("SellingGeneralAndAdministration",),
    "depreciation": ("ReconciledDepreciation",),
    "ebitda": ("Ebitda", "NormalizedEBITDA"),
    "ebit": ("OperatingIncome", "EBIT"),
    "interest_expense": ("InterestExpense",),
    "pretax_income": ("PretaxIncome",),
    "tax_provision": ("TaxProvision",),
    "tax_rate": ("TaxRateForCalcs",),
    "net_income": ("NetIncomeCommonStockholders", "NetIncome"),
    # ShareIssued includes treasury shares (JPM: 4.1bn issued, 2.7bn outstanding), so it is not a fallback.
    "shares": ("OrdinarySharesNumber", "DilutedAverageShares", "BasicAverageShares"),
    "total_assets": ("TotalAssets",),
    "current_assets": ("CurrentAssets",),
    "current_liabilities": ("CurrentLiabilities",),
    "cash": ("CashCashEquivalentsAndShortTermInvestments", "CashAndCashEquivalents"),
    "receivables": ("AccountsReceivable",),
    "inventory": ("Inventory",),
    "payables": ("AccountsPayable",),
    "net_ppe": ("NetPPE",),
    "total_liabilities": ("TotalLiabilitiesNetMinorityInterest",),
    "equity": ("CommonStockEquity", "StockholdersEquity"),
    "minority_interest": ("MinorityInterest",),
    "preferred": ("PreferredStock",),
    "retained_earnings": ("RetainedEarnings",),
    "total_debt": ("TotalDebt",),
    "long_term_debt": ("LongTermDebt",),
    "invested_capital": ("InvestedCapital",),
    "operating_cash_flow": ("OperatingCashFlow",),
    "capex": ("CapitalExpenditure",),
    "free_cash_flow": ("FreeCashFlow",),
    "dividends": ("CashDividendsPaid",),
    "buybacks": ("RepurchaseOfCapitalStock",),
    "issuance": ("IssuanceOfCapitalStock",),
    "stock_comp": ("StockBasedCompensation",),
    "acquisitions": ("PurchaseOfBusiness",),
}

_FMP: dict[str, tuple[str, ...]] = {
    "revenue": ("revenue", "totalRevenue"),
    "cost_of_revenue": ("costOfRevenue",),
    "gross_profit": ("grossProfit",),
    "sga": ("sellingGeneralAndAdministrativeExpenses",),
    "depreciation": ("depreciationAndAmortization",),
    "ebitda": ("ebitda",),
    "ebit": ("operatingIncome", "ebit"),
    "interest_expense": ("interestExpense",),
    "pretax_income": ("incomeBeforeTax",),
    "tax_provision": ("incomeTaxExpense",),
    "net_income": ("netIncome",),
    "shares": ("weightedAverageShsOutDil", "weightedAverageShsOut"),
    "total_assets": ("totalAssets",),
    "current_assets": ("totalCurrentAssets",),
    "current_liabilities": ("totalCurrentLiabilities",),
    "cash": ("cashAndShortTermInvestments", "cashAndCashEquivalents"),
    "receivables": ("netReceivables", "accountsReceivables"),
    "inventory": ("inventory",),
    "payables": ("accountPayables",),
    "net_ppe": ("propertyPlantEquipmentNet",),
    "total_liabilities": ("totalLiabilities",),
    "equity": ("totalStockholdersEquity",),
    "minority_interest": ("minorityInterest",),
    "preferred": ("preferredStock",),
    "retained_earnings": ("retainedEarnings",),
    "total_debt": ("totalDebt",),
    "long_term_debt": ("longTermDebt",),
    "operating_cash_flow": ("operatingCashFlow", "netCashProvidedByOperatingActivities"),
    "capex": ("capitalExpenditure",),
    "free_cash_flow": ("freeCashFlow",),
    "dividends": ("dividendsPaid", "commonDividendsPaid"),
    "buybacks": ("commonStockRepurchased",),
    "issuance": ("commonStockIssued",),
    "stock_comp": ("stockBasedCompensation",),
    "acquisitions": ("acquisitionsNet",),
}

_OUTFLOWS = ("capex", "dividends", "buybacks", "acquisitions")


def _num(value: Any) -> float | None:
    if value is None or value == "" or isinstance(value, bool):
        return None
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


def _finish(values: dict[str, Any], subs: dict[str, str]) -> AnnualStatement:
    for name in _OUTFLOWS:
        if values.get(name) is not None:
            # Providers report outflows as negatives; a positive acquisitions figure is a net disposal.
            values[name] = -values[name] if name == "acquisitions" else abs(values[name])

    def fill(name: str, value: float | None, how: str) -> None:
        if values.get(name) is None and value is not None:
            values[name] = value
            subs[name] = how

    v = values.get
    if v("revenue") is not None and v("cost_of_revenue") is not None:
        fill("gross_profit", v("revenue") - v("cost_of_revenue"), "revenue - cost of revenue")
    if v("operating_cash_flow") is not None and v("capex") is not None:
        fill("free_cash_flow", v("operating_cash_flow") - v("capex"), "operating cash flow - capex")
    if v("tax_provision") is not None and v("pretax_income"):
        if v("pretax_income") > 0:
            fill("tax_rate", v("tax_provision") / v("pretax_income"), "tax provision / pretax income")
    if v("equity") is not None and v("total_debt") is not None:
        # Always this definition: Yahoo's own InvestedCapital leaves out leases (for TCS, all of its debt).
        # EBIT includes the minority shareholders' part of subsidiaries, so their capital counts too.
        values["invested_capital"] = v("equity") + (v("minority_interest") or 0.0) + v("total_debt")
    if v("ebit") is not None and v("depreciation") is not None:
        fill("ebitda", v("ebit") + v("depreciation"), "EBIT + depreciation")
    return AnnualStatement(**values, substitutions=subs)


def _by_date(payload: dict[str, Any], key: str) -> dict[str, float | None]:
    series = payload.get(f"annual{key}")
    return {
        str(item["asOfDate"])[:10]: _num((item.get("reportedValue") or {}).get("raw"))
        for item in (series.get("value") or [] if isinstance(series, dict) else [])
        if isinstance(item, dict) and item.get("asOfDate")
    }


def _from_yahoo(payload: dict[str, Any]) -> list[AnnualStatement]:
    years: dict[str, dict[str, Any]] = {}
    subs: dict[str, dict[str, str]] = {}
    for name, keys in _YAHOO.items():
        for index, key in enumerate(keys):
            series = payload.get(f"annual{key}")
            if not isinstance(series, dict):
                continue
            used = series.get("derived_from") or (key if index else None)
            for item in series.get("value") or []:
                if not isinstance(item, dict) or not item.get("asOfDate"):
                    continue
                reported = item.get("reportedValue")
                value = _num(reported.get("raw") if isinstance(reported, dict) else reported)
                if value is None:
                    continue
                end = str(item["asOfDate"])[:10]
                year = years.setdefault(end, {"fiscal_end": end, "source": "yahoo"})
                if item.get("currencyCode"):
                    year.setdefault("currency", str(item["currencyCode"]).upper())
                if year.get(name) is None:
                    year[name] = value
                    if used:
                        subs.setdefault(end, {})[name] = used
    filed, unusual = _by_date(payload, "TotalOperatingIncomeAsReported"), _by_date(payload, "SpecialIncomeCharges")
    for end, year in years.items():
        ebit = year.get("ebit")
        # Without a filed figure, Yahoo's operating income hides these; say so when they are more than 5% of it.
        if ebit is not None and filed.get(end) != ebit and abs(unusual.get(end) or 0.0) > 0.05 * abs(ebit):
            subs.setdefault(end, {}).setdefault("ebit", "operating income before unusual items")
    return [_finish(years[end], subs.get(end, {})) for end in sorted(years)]


def _from_fmp(financials: dict[str, Any]) -> list[AnnualStatement]:
    years: dict[str, dict[str, Any]] = {}
    for block in ("fmp_income", "fmp_balance", "fmp_cashflow"):
        for row in financials.get(block) or []:
            if not isinstance(row, dict) or not row.get("date"):
                continue
            end = str(row["date"])[:10]
            year = years.setdefault(end, {"fiscal_end": end, "source": "fmp"})
            if row.get("reportedCurrency"):
                year.setdefault("currency", str(row["reportedCurrency"]).upper())
            for name, keys in _FMP.items():
                if year.get(name) is None:
                    value = next((n for n in (_num(row.get(k)) for k in keys) if n is not None), None)
                    if value is not None:
                        year[name] = value
    return [_finish(years[end], {}) for end in sorted(years)]


def load_statements(financials: Any) -> list[AnnualStatement]:
    """Oldest first. One provider supplies every year, so ratios never mix sources."""
    if not isinstance(financials, dict):
        return []
    yahoo = financials.get("yahoo_fundamentals")
    rows = _from_yahoo(yahoo) if isinstance(yahoo, dict) else []
    if not rows:
        rows = _from_fmp(financials)
    # A stray date carrying one or two lines is not a fiscal year.
    return [r for r in rows if r.net_income is not None or r.revenue is not None]


def is_financial(statements: list[AnnualStatement], sector: str | None = None, industry: str | None = None) -> bool:
    """Banks and insurers, whose debt is raw material and for which ROIC and FCFF have no meaning.

    Decided mainly on statement shape: Visa is in the financial sector but reports like an operating
    company, and the sector is often missing from the snapshot.
    """
    text = f"{industry or ''}".lower()
    if any(word in text for word in ("bank", "insurance", "credit services", "mortgage")):
        latest = statements[-1] if statements else None
        return latest is None or latest.current_assets is None or "bank" in text or "insurance" in text
    if not statements:
        return "financial" in (sector or "").lower()
    latest = statements[-1]
    return latest.total_assets is not None and latest.current_assets is None and latest.ebit is None
