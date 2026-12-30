"""Business quality, cash quality, balance sheet and capital use, from annual statements.

Pure functions. A figure that cannot be computed is ``None`` with the missing inputs named or the
reason it does not apply; it is never zero and never estimated.
"""
from __future__ import annotations

from collections.abc import Callable
from datetime import date
import math
from typing import Any, NamedTuple

from backend.underwriting.statements import AnnualStatement

_LABELS = {
    "ebit": "EBIT",
    "ebitda": "EBITDA",
    "sga": "selling, general and administrative expense",
    "depreciation": "depreciation and amortisation",
    "net_ppe": "net property, plant and equipment",
    "equity": "common equity",
    "shares": "share count",
    "capex": "capital expenditure",
    "cash": "cash and short-term investments",
    "buybacks": "share buybacks",
}
_FINANCIAL_KEYS = {"roe", "revenue_cagr_3y", "asset_growth", "share_change_3y"}
_FINANCIAL_NOTE = (
    "Not meaningful for banks and insurers, whose borrowing and cash flows are part of their operating business.")
_BENEISH_THRESHOLD = -1.78
_DATE_TOLERANCE_DAYS = 45


def _label(name: str) -> str:
    return _LABELS.get(name, name.replace("_", " "))


def _history_label(years: int) -> str:
    return f"comparable statement {'one year' if years == 1 else 'three years'} earlier"


class _Missing(Exception):
    def __init__(self, names: list[str], *, no_history: bool = False):
        self.names = names
        self.no_history = no_history


class _NotApplicable(Exception):
    pass


def _over(numerator: float, denominator: float, name: str) -> float:
    if denominator <= 0:
        raise _NotApplicable(f"Not meaningful because {name} is zero or negative.")
    return numerator / denominator


def _tax(rate: float) -> float:
    return min(max(rate, 0.0), 0.35)


def _nopat(ebit: float, tax_rate: float) -> float:
    return ebit * (1 - _tax(tax_rate))


def _years_apart(earlier: str, later: str, years: int) -> bool:
    try:
        days = (date.fromisoformat(later) - date.fromisoformat(earlier)).days
    except ValueError:
        return False
    return abs(days - years * 365.25) <= _DATE_TOLERANCE_DAYS


class _Year:
    """Reads inputs for one fiscal year's calculation and remembers which were substituted."""

    def __init__(self, rows: list[AnnualStatement], row: AnnualStatement, market_cap: float | None):
        self.rows = rows
        self.row = row
        self.market_cap = market_cap
        self.substituted: dict[str, None] = {}
        self.incomplete = False
        self.notes: list[str] = []

    def back(self, years: int) -> AnnualStatement | None:
        """The statement that many fiscal years earlier, matched on dates and currency, not position."""
        for r in self.rows:
            same_currency = not (r.currency and self.row.currency) or r.currency == self.row.currency
            if same_currency and _years_apart(r.fiscal_end, self.row.fiscal_end, years):
                return r
        return None

    def _read(self, row: AnnualStatement, name: str) -> float | None:
        value = getattr(row, name)
        if value is None or not math.isfinite(value):
            return None
        how = row.substitutions.get(name)
        if how:
            self.substituted[f"{_label(name)} from {how}"] = None
        return value

    def _names(self, row: AnnualStatement, names: list[str]) -> list[str]:
        suffix = "" if row is self.row else f" ({row.fiscal_end})"
        return [_label(n) + suffix for n in names]

    def need(self, *names: str, earlier: tuple[str, ...] = (), years: int = 1) -> list[float]:
        """This year's `names`, then the `earlier` ones from `years` before. Reports every gap at once."""
        values: list[float] = []
        gaps: list[str] = []
        past = self.back(years) if earlier else None
        for row, wanted in ((self.row, names), (past, earlier)):
            if row is None:
                continue
            for name in wanted:
                value = self._read(row, name)
                if value is None and name == "invested_capital":
                    equity, debt = self._read(row, "equity"), self._read(row, "total_debt")
                    if equity is not None and debt is not None:
                        value = equity + debt
                        self.substituted["invested capital from equity + debt"] = None
                    else:
                        gaps += self._names(row, [n for n, v in (("equity", equity), ("total_debt", debt)) if v is None])
                        continue
                if value is None:
                    gaps += self._names(row, [name])
                else:
                    values.append(value)
        no_history = bool(earlier) and past is None
        if no_history:
            gaps.append(_history_label(years))
        if gaps:
            raise _Missing(list(dict.fromkeys(gaps)), no_history=no_history)
        return values

    def note_tax(self, *rates: float) -> None:
        if any(_tax(r) != r for r in rates):
            self.notes.append("A reported tax rate fell outside 0-35% and was limited to that range.")

    def need_market_cap(self, *names: str) -> list[float]:
        gaps = []
        values: list[float] = []
        try:
            values = self.need(*names)
        except _Missing as exc:
            gaps = exc.names
        if self.market_cap is None:
            gaps = [*gaps, "market cap"]
        if gaps:
            raise _Missing(gaps)
        self.notes.append("Uses the current market cap with the latest fiscal year's statements.")
        return values


# --- returns -----------------------------------------------------------------

def _roic(y: _Year) -> float:
    ebit, tax, closing, opening = y.need("ebit", "tax_rate", "invested_capital", earlier=("invested_capital",))
    y.note_tax(tax)
    return _over(_nopat(ebit, tax), (opening + closing) / 2, "average invested capital")


def _roic_ex_cash(y: _Year) -> float:
    capital_inputs = ("invested_capital", "cash", "revenue")
    ebit, tax, *capital = y.need("ebit", "tax_rate", *capital_inputs, earlier=capital_inputs)
    y.note_tax(tax)
    closing, opening = (ic - max(0.0, cash - 0.02 * revenue) for ic, cash, revenue in (capital[:3], capital[3:]))
    if min(closing, opening) <= 0:
        raise _NotApplicable("Not meaningful because invested capital less excess cash is zero or negative.")
    return _nopat(ebit, tax) / ((opening + closing) / 2)


def _incremental_roic(y: _Year) -> float:
    names = ("ebit", "tax_rate", "invested_capital")
    ebit, tax, closing, ebit0, tax0, opening = y.need(*names, earlier=names, years=3)
    change = closing - opening
    if opening <= 0:
        raise _NotApplicable("Not meaningful because opening invested capital is zero or negative.")
    if change < 0:
        raise _NotApplicable("Not meaningful because invested capital fell over the three years.")
    if change < 0.05 * opening:
        raise _NotApplicable("Not meaningful because invested capital changed by less than 5% over the three years.")
    y.note_tax(tax, tax0)
    return (_nopat(ebit, tax) - _nopat(ebit0, tax0)) / change


def _gross_profit_to_assets(y: _Year) -> float:
    gross_profit, assets = y.need("gross_profit", "total_assets")
    return _over(gross_profit, assets, "total assets")


def _operating_margin(y: _Year) -> float:
    ebit, revenue = y.need("ebit", "revenue")
    return _over(ebit, revenue, "revenue")


def _capital_turnover(y: _Year) -> float:
    revenue, closing, opening = y.need("revenue", "invested_capital", earlier=("invested_capital",))
    return _over(revenue, (opening + closing) / 2, "average invested capital")


def _roe(y: _Year) -> float:
    net_income, closing, opening = y.need("net_income", "equity", earlier=("equity",))
    return _over(net_income, (opening + closing) / 2, "average common equity")


# --- earnings quality --------------------------------------------------------

def _fcf_conversion(y: _Year) -> float:
    fcf, net_income = y.need("free_cash_flow", "net_income")
    return _over(fcf, net_income, "net income")


def _accruals(y: _Year) -> float:
    net_income, cash_flow, closing, opening = y.need(
        "net_income", "operating_cash_flow", "total_assets", earlier=("total_assets",))
    return _over(net_income - cash_flow, (opening + closing) / 2, "average total assets")


def _owner_earnings_low(y: _Year) -> float:
    net_income, depreciation, capex = y.need("net_income", "depreciation", "capex")
    return net_income + depreciation - capex


def _owner_earnings_high(y: _Year) -> float:
    net_income, depreciation, capex = y.need("net_income", "depreciation", "capex")
    return net_income + depreciation - min(depreciation, capex)


def _capex_to_depreciation(y: _Year) -> float:
    capex, depreciation = y.need("capex", "depreciation")
    return _over(capex, depreciation, "depreciation")


def _beneish(y: _Year) -> float:
    both = ("revenue", "gross_profit", "receivables", "current_assets", "net_ppe", "total_assets", "depreciation",
            "sga", "long_term_debt", "current_liabilities")
    values = y.need(*both, "net_income", "operating_cash_flow", earlier=both)
    now = dict(zip(both, values))
    past = dict(zip(both, values[len(both) + 2:]))
    net_income, cash_flow = values[len(both):len(both) + 2]

    def ratios(v: dict[str, float], when: str) -> dict[str, float]:
        revenue, assets = v["revenue"], v["total_assets"]
        return {
            "receivables": _over(v["receivables"], revenue, f"{when} revenue"),
            "margin": _over(v["gross_profit"], revenue, f"{when} revenue"),
            "soft_assets": 1 - _over(v["current_assets"] + v["net_ppe"], assets, f"{when} total assets"),
            "depreciation": _over(v["depreciation"], v["depreciation"] + v["net_ppe"], f"{when} depreciable assets"),
            "sga": v["sga"] / revenue,
            "leverage": (v["long_term_debt"] + v["current_liabilities"]) / assets,
        }

    a, b = ratios(now, "current-year"), ratios(past, "prior-year")
    dsri = _over(a["receivables"], b["receivables"], "prior-year receivables")
    gmi = _over(b["margin"], a["margin"], "current-year gross margin")
    aqi = _over(a["soft_assets"], b["soft_assets"], "the prior-year share of assets outside current assets and property")
    sgi = now["revenue"] / past["revenue"]
    depi = _over(b["depreciation"], a["depreciation"], "current-year depreciation")
    sgai = _over(a["sga"], b["sga"], "prior-year selling, general and administrative expense")
    lvgi = _over(a["leverage"], b["leverage"], "prior-year debt and current liabilities")
    tata = (net_income - cash_flow) / now["total_assets"]
    return (-4.84 + 0.920 * dsri + 0.528 * gmi + 0.404 * aqi + 0.892 * sgi
            + 0.115 * depi - 0.172 * sgai + 4.679 * tata - 0.327 * lvgi)


# --- balance sheet -----------------------------------------------------------

def _net_debt_to_ebitda(y: _Year) -> float:
    debt, cash, ebitda = y.need("total_debt", "cash", "ebitda")
    ratio = _over(debt - cash, ebitda, "EBITDA")
    if ratio < 0:
        y.notes.append("Negative because cash exceeds debt (net cash).")
    return ratio


def _interest_cover(y: _Year) -> float:
    ebit, interest = y.need("ebit", "interest_expense")
    if interest <= 0:
        raise _NotApplicable("No positive interest expense was reported, so there is nothing to cover.")
    return ebit / interest


def _altman(y: _Year) -> float:
    current_assets, current_liabilities, retained, ebit, liabilities, revenue, assets = y.need_market_cap(
        "current_assets", "current_liabilities", "retained_earnings", "ebit", "total_liabilities", "revenue", "total_assets")
    return (_over(1.2 * (current_assets - current_liabilities) + 1.4 * retained + 3.3 * ebit + revenue,
                  assets, "total assets")
            + 0.6 * _over(y.market_cap, liabilities, "total liabilities"))


def _current_ratio(y: _Year) -> float:
    assets, liabilities = y.need("current_assets", "current_liabilities")
    return _over(assets, liabilities, "current liabilities")


# --- capital allocation ------------------------------------------------------

def _revenue_cagr(y: _Year) -> float:
    revenue, opening = y.need("revenue", earlier=("revenue",), years=3)
    if min(revenue, opening) <= 0:
        raise _NotApplicable("Not meaningful because revenue is zero or negative in one of the two years.")
    return (revenue / opening) ** (1 / 3) - 1


def _asset_growth(y: _Year) -> float:
    assets, opening = y.need("total_assets", earlier=("total_assets",))
    return _over(assets, opening, "prior-year total assets") - 1


def _share_change(y: _Year) -> float:
    shares, opening = y.need("shares", earlier=("shares",), years=3)
    change = _over(shares, opening, "the opening share count") - 1
    if abs(change) > 0.40:
        y.notes.append("A change this large may reflect a share split, consolidation or merger.")
    return change


def _payout(y: _Year) -> float:
    paid = {name: y._read(y.row, name) for name in ("dividends", "buybacks")}
    absent = [name for name, value in paid.items() if value is None]
    if len(absent) == 2:
        y.need("free_cash_flow", *absent)
    (fcf,) = y.need("free_cash_flow")
    ratio = _over(sum(v for v in paid.values() if v is not None), fcf, "free cash flow")
    if absent:
        y.incomplete = True
        y.notes.append(f"Excludes {_label(absent[0])}, which was not reported.")
    return ratio


def _fcf_yield(y: _Year) -> float:
    (fcf,) = y.need_market_cap("free_cash_flow")
    return fcf / y.market_cap


class _Spec(NamedTuple):
    key: str
    label: str
    unit: str
    formula: str
    compute: Callable[[_Year], float]
    latest_only: bool = False


_SECTIONS: tuple[tuple[str, str, tuple[_Spec, ...]], ...] = (
    ("returns", "Returns on capital", (
        _Spec("roic", "Return on invested capital", "fraction",
              "EBIT x (1 - tax rate) / average invested capital (equity, minority interest and debt)", _roic),
        _Spec("roic_ex_cash", "Return on invested capital, excluding excess cash", "fraction",
              "EBIT x (1 - tax rate) / average of (invested capital - cash above 2% of revenue)", _roic_ex_cash),
        _Spec("incremental_roic_3y", "Return on capital added over 3 years", "fraction",
              "3-year change in after-tax EBIT / 3-year change in invested capital", _incremental_roic),
        _Spec("gross_profit_to_assets", "Gross profit to assets", "fraction",
              "Gross profit / year-end total assets", _gross_profit_to_assets),
        _Spec("operating_margin", "Operating margin", "fraction", "EBIT / revenue", _operating_margin),
        _Spec("capital_turnover", "Capital turnover", "multiple",
              "Revenue / average invested capital", _capital_turnover),
        _Spec("roe", "Return on equity", "fraction", "Net income / average common equity", _roe),
    )),
    ("earnings_quality", "Cash and earnings quality", (
        _Spec("fcf_conversion", "Free cash flow to net income", "multiple",
              "Free cash flow / net income", _fcf_conversion),
        _Spec("accruals_to_assets", "Accruals to assets", "fraction",
              "(Net income - operating cash flow) / average total assets", _accruals),
        _Spec("owner_earnings_low", "Owner earnings, low estimate", "currency",
              "Net income + depreciation - all capital expenditure", _owner_earnings_low),
        _Spec("owner_earnings_high", "Owner earnings, high estimate", "currency",
              "Net income + depreciation - the smaller of depreciation and capital expenditure", _owner_earnings_high),
        _Spec("capex_to_depreciation", "Capital expenditure to depreciation", "multiple",
              "Capital expenditure / depreciation and amortisation", _capex_to_depreciation),
        _Spec("beneish_m", "Beneish M-score", "score",
              "-4.84 + 0.920 receivables index + 0.528 gross margin index + 0.404 asset quality index "
              "+ 0.892 sales growth index + 0.115 depreciation index - 0.172 overhead index "
              "+ 4.679 accruals to assets - 0.327 leverage index", _beneish),
    )),
    ("balance_sheet", "Balance sheet", (
        _Spec("net_debt_to_ebitda", "Net debt to EBITDA", "multiple",
              "(Total debt - cash and short-term investments) / EBITDA", _net_debt_to_ebitda),
        _Spec("interest_cover", "Interest cover", "multiple", "EBIT / interest expense", _interest_cover),
        _Spec("altman_z", "Altman Z-score (1968)", "score",
              "1.2 working capital / assets + 1.4 retained earnings / assets + 3.3 EBIT / assets "
              "+ 0.6 market cap / total liabilities + 1.0 revenue / assets", _altman, True),
        _Spec("current_ratio", "Current ratio", "multiple", "Current assets / current liabilities", _current_ratio),
    )),
    ("capital_allocation", "Capital allocation", (
        _Spec("revenue_cagr_3y", "Revenue growth, 3 years annualised", "fraction",
              "(Revenue / revenue three years earlier) ^ (1/3) - 1", _revenue_cagr),
        _Spec("asset_growth", "Asset growth", "fraction",
              "Total assets / prior-year total assets - 1", _asset_growth),
        _Spec("share_change_3y", "Change in share count, 3 years total", "fraction",
              "Shares / shares three years earlier - 1", _share_change),
        _Spec("payout_to_fcf", "Dividends and buybacks to free cash flow", "multiple",
              "(Dividends + buybacks) / free cash flow", _payout),
        _Spec("fcf_yield", "Free cash flow yield", "fraction",
              "Free cash flow / market cap", _fcf_yield, True),
    )),
)


def _metric(spec: _Spec, rows: list[AnnualStatement], market_cap: float | None, financial: bool) -> dict[str, Any]:
    latest = rows[-1] if rows else None
    out: dict[str, Any] = {
        "key": spec.key, "label": spec.label, "value": None, "unit": spec.unit, "series": [], "status": "missing",
        "missing": [], "formula": spec.formula, "source": latest.source if latest else None,
        "period": latest.fiscal_end if latest else None, "note": None,
    }
    if financial and spec.key not in _FINANCIAL_KEYS:
        out.update(status="not_applicable", note=_FINANCIAL_NOTE)
        return out
    if latest is None:
        out["missing"] = ["annual statements"]
        return out
    for row in rows[-1:] if spec.latest_only else rows:
        year = _Year(rows, row, market_cap)
        value, status, missing, note, has_history = None, "ok", [], None, True
        try:
            value = spec.compute(year)
            if year.substituted or year.incomplete:
                status = "partial"
            if year.substituted:
                year.notes.append(f"Closest available inputs used: {'; '.join(year.substituted)}.")
            note = " ".join(year.notes) or None
        except _Missing as exc:
            status, missing, has_history = "missing", exc.names, not exc.no_history
        except _NotApplicable as exc:
            status, note = "not_applicable", str(exc)
        if has_history:
            out["series"].append({"period": row.fiscal_end, "value": value})
        if row is latest:
            out.update(value=value, status=status, missing=missing, note=note)
    return out


# --- Piotroski ---------------------------------------------------------------

def _pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def _rising(names: tuple[str, str], fmt: Callable[[float], str], what: str) -> Callable[[_Year], tuple[bool, str]]:
    def check(y: _Year) -> tuple[bool, str]:
        top, bottom, top0, bottom0 = y.need(*names, earlier=names)
        now, before = _over(top, bottom, _label(names[1])), _over(top0, bottom0, f"prior-year {_label(names[1])}")
        return now > before, f"{what} {fmt(now)}, against {fmt(before)} a year earlier"
    return check


def _positive_roa(y: _Year) -> tuple[bool, str]:
    net_income, assets = y.need("net_income", "total_assets")
    roa = _over(net_income, assets, "total assets")
    return roa > 0, f"Net income was {_pct(roa)} of total assets"


def _positive_cash_flow(y: _Year) -> tuple[bool, str]:
    (cash_flow,) = y.need("operating_cash_flow")
    return cash_flow > 0, f"Operating cash flow was {cash_flow:,.0f}"


def _cash_above_income(y: _Year) -> tuple[bool, str]:
    cash_flow, net_income = y.need("operating_cash_flow", "net_income")
    return cash_flow > net_income, f"Operating cash flow {cash_flow:,.0f}, net income {net_income:,.0f}"


def _leverage_falling(y: _Year) -> tuple[bool, str]:
    names = ("long_term_debt", "total_assets")
    debt, assets, debt0, assets0 = y.need(*names, earlier=names)
    now, before = _over(debt, assets, "total assets"), _over(debt0, assets0, "prior-year total assets")
    return now < before or now == before == 0, f"Long-term debt {_pct(now)} of assets, against {_pct(before)} a year earlier"


def _no_issuance(y: _Year) -> tuple[bool, str]:
    shares, before = y.need("shares", earlier=("shares",))
    return shares <= before, f"{shares:,.0f} shares, against {before:,.0f} a year earlier"


def _times(value: float) -> str:
    return f"{value:.2f}x"


_CHECKS: tuple[tuple[str, str, Callable[[_Year], tuple[bool, str]]], ...] = (
    ("roa_positive", "Return on assets is positive", _positive_roa),
    ("cash_flow_positive", "Operating cash flow is positive", _positive_cash_flow),
    ("roa_rising", "Return on assets improved", _rising(("net_income", "total_assets"), _pct, "Return on assets")),
    ("cash_flow_above_income", "Operating cash flow exceeds net income", _cash_above_income),
    ("leverage_falling", "Long-term debt fell relative to assets", _leverage_falling),
    ("current_ratio_rising", "Current ratio improved",
     _rising(("current_assets", "current_liabilities"), _times, "Current ratio")),
    ("no_share_issuance", "Share count did not increase", _no_issuance),
    ("gross_margin_rising", "Gross margin improved", _rising(("gross_profit", "revenue"), _pct, "Gross margin")),
    ("asset_turnover_rising", "Asset turnover improved", _rising(("revenue", "total_assets"), _times, "Asset turnover")),
)


def _piotroski(rows: list[AnnualStatement]) -> dict[str, Any]:
    items = []
    for key, label, check in _CHECKS:
        status, missing = "not_evaluated", []
        if not rows:
            missing = ["annual statements"]
        else:
            try:
                passed, detail = check(_Year(rows, rows[-1], None))
                status = "pass" if passed else "fail"
            except _Missing as exc:
                missing = exc.names
            except _NotApplicable as exc:
                detail = str(exc)
        if missing:
            detail = f"Not evaluated: {', '.join(missing)} not available"
        items.append({"key": key, "label": label, "status": status, "detail": detail, "missing": missing})
    passed_count = sum(i["status"] == "pass" for i in items)
    return {"passed": passed_count, "evaluated": passed_count + sum(i["status"] == "fail" for i in items),
            "total": len(items), "items": items}


# --- flags -------------------------------------------------------------------

def _roic_decline(series: list[dict[str, Any]]) -> str | None:
    points = [(p["period"], p["value"]) for p in series if p["value"] is not None]
    last_four = points[-4:]
    if (len(last_four) == 4 and _years_apart(last_four[0][0], last_four[-1][0], 3)
            and all(b[1] < a[1] for a, b in zip(last_four, last_four[1:]))):
        return (f"Return on invested capital fell three years in a row, "
                f"from {_pct(last_four[0][1])} to {_pct(last_four[-1][1])}.")
    if len(points) >= 2 and points[0][1] - points[-1][1] > 0.05:
        return (f"Return on invested capital fell from {_pct(points[0][1])} ({points[0][0]}) "
                f"to {_pct(points[-1][1])} ({points[-1][0]}).")
    return None


def _flags(sections: list[dict[str, Any]]) -> list[dict[str, str]]:
    metrics = {m["key"]: (section["key"], m) for section in sections for m in section["metrics"]}
    flags: list[dict[str, str]] = []

    def add(key: str, severity: str, applies: Callable[[float], bool], text: Callable[[float], str | None]) -> None:
        section, metric = metrics[key]
        value = metric["value"]
        if value is not None and applies(value) and (message := text(value)):
            flags.append({"key": key, "section": section, "severity": severity, "text": message})

    add("roic", "info", lambda v: True, lambda v: _roic_decline(metrics["roic"][1]["series"]))
    add("accruals_to_assets", "warn", lambda v: v > 0.05,
        lambda v: f"Net income exceeded operating cash flow by {_pct(v)} of average assets.")
    add("fcf_conversion", "warn", lambda v: v < 0.6, lambda v: f"Free cash flow was {_pct(v)} of net income.")
    add("beneish_m", "warn", lambda v: v > _BENEISH_THRESHOLD,
        lambda v: f"Beneish M-score is {v:.2f}, above the {_BENEISH_THRESHOLD} screening threshold. "
                  "This is a prompt to read the accounts, not evidence of manipulation.")
    add("capex_to_depreciation", "info", lambda v: v > 2,
        lambda v: f"Capital expenditure was {v:.1f}x depreciation.")
    add("net_debt_to_ebitda", "warn", lambda v: v > 4, lambda v: f"Net debt is {v:.1f}x EBITDA.")
    add("interest_cover", "warn", lambda v: v < 3,
        lambda v: f"EBIT was {v:.1f}x interest expense." if v >= 0
        else f"EBIT was negative, at {v:.1f}x interest expense.")
    add("altman_z", "warn", lambda v: v < 1.81,
        lambda v: f"Altman Z-score is {v:.2f}, below the 1.81 level the model associates with financial distress.")
    add("asset_growth", "warn", lambda v: v > 0.25, lambda v: f"Total assets grew {_pct(v)} in the latest year.")
    add("share_change_3y", "warn", lambda v: v > 0.05,
        lambda v: f"Share count rose {_pct(v)} over three years."
                  + (" A split or merger may explain a change this large." if v > 0.40 else ""))
    return flags


_CASH_USE_FIELDS = ("operating_cash_flow", "capex", "acquisitions", "dividends", "buybacks")


def build_metrics(statements: list[AnnualStatement], *, market_cap: float | None, financial: bool) -> dict[str, Any]:
    """Sections, Piotroski checks, cash use and flags in the shape the API returns."""
    if market_cap is not None and not (math.isfinite(market_cap) and market_cap > 0):
        market_cap = None
    sections = [
        {"key": key, "title": title, "metrics": [_metric(spec, statements, market_cap, financial) for spec in specs]}
        for key, title, specs in _SECTIONS
    ]
    return {
        "sections": sections,
        "checks": None if financial else _piotroski(statements),
        "cash_use": [{"period": s.fiscal_end, **{f: getattr(s, f) for f in _CASH_USE_FIELDS}} for s in statements[-3:]],
        "flags": _flags(sections),
    }
