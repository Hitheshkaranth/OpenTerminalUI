#!/usr/bin/env python3
"""Record Docker image downloads and draw the README chart.

GitHub's API does not expose container pull counts, but the public package page
shows the exact total and the last 30 days of daily downloads. This script reads
both, merges the days into assets/stats/downloads.csv (so history grows past 30
days), and writes a light and a dark SVG chart for the README.

Run daily by .github/workflows/download-stats.yml. Standard library only.

    python scripts/download_stats.py                 # fetch and update
    python scripts/download_stats.py --html page.html  # parse a saved page (tests)
"""
from __future__ import annotations

import argparse
import csv
import html
import re
import sys
import urllib.request
from datetime import date, timedelta
from pathlib import Path

PACKAGE_URL = "https://github.com/Hitheshkaranth/OpenTerminalUI/pkgs/container/openterminalui"
IMAGE = "ghcr.io/hitheshkaranth/openterminalui"
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "stats"

THEMES = {
    # GitHub page backgrounds; inks and the series blue from the validated chart palette.
    "light": {"bg": "#ffffff", "ink": "#191919", "muted": "#666666", "grid": "#e7e7e7",
              "axis": "#c2c2c2", "series": "#257de0"},
    "dark": {"bg": "#0d1117", "ink": "#efefef", "muted": "#9c9c9c", "grid": "#262c36",
             "axis": "#474747", "series": "#338ced"},
}


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "OpenTerminalUI-download-stats"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", "replace")


def parse_page(page: str) -> tuple[int, dict[str, int]]:
    """Return (exact total downloads, {date: downloads that day}) from the package page."""
    total = re.search(r"Total downloads</span>\s*<h3[^>]*\btitle=\"(\d+)\"", page)
    if not total:
        raise ValueError("total downloads not found on the package page")
    daily: dict[str, int] = {}
    for rect in re.findall(r"<rect\b[^>]*>", page):
        day = re.search(r'data-date="(\d{4}-\d{2}-\d{2})"', rect)
        count = re.search(r'data-merge-count="(\d+)"', rect)
        if day and count:
            daily[day.group(1)] = int(count.group(1))
    if not daily:
        raise ValueError("daily downloads not found on the package page")
    return int(total.group(1)), daily


def load_daily(path: Path) -> dict[str, int]:
    if not path.exists():
        return {}
    with path.open(newline="") as fh:
        return {row["date"]: int(row["daily"]) for row in csv.DictReader(fh)}


def build_series(daily: dict[str, int], total: int) -> list[tuple[str, int, int]]:
    """(date, daily, cumulative) for every recorded day, ending at today's exact total."""
    days = sorted(daily)
    first, last = date.fromisoformat(days[0]), date.fromisoformat(days[-1])
    filled = {}
    d = first
    while d <= last:  # days missing from every capture count as 0
        filled[d.isoformat()] = daily.get(d.isoformat(), 0)
        d += timedelta(days=1)
    rows, running = [], total
    for day in sorted(filled, reverse=True):
        rows.append((day, filled[day], running))
        running -= filled[day]
    return rows[::-1]


def write_csv(path: Path, rows: list[tuple[str, int, int]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(["date", "daily", "total"])
        writer.writerows(rows)


def nice_step(span: float, ticks: int = 4) -> float:
    raw = max(span, 1) / ticks
    mag = 10 ** (len(str(int(raw))) - 1)
    for m in (1, 2, 2.5, 5, 10):
        if raw <= m * mag:
            return m * mag
    return 10 * mag


def fmt(n: float) -> str:
    return f"{n / 1000:.1f}K".replace(".0K", "K") if n >= 10000 else f"{int(n):,}"


def render_svg(rows: list[tuple[str, int, int]], theme: dict[str, str]) -> str:
    W, H = 820, 352
    left, right = 64, 24
    pw = W - left - right
    top1, h1 = 116, 132         # cumulative chart (axis need not start at 0, so no area fill)
    top2, h2 = top1 + h1 + 34, 44  # daily bars chart, its own axis
    n = len(rows)
    x = (lambda i: left + pw * i / (n - 1)) if n > 1 else (lambda i: left + pw / 2)
    totals = [r[2] for r in rows]
    lo_raw, hi_raw = min(totals), max(totals)
    step = nice_step(hi_raw - lo_raw)
    lo = (lo_raw // step) * step
    hi = lo + step * max(1, -(-(hi_raw - lo) // step))
    y1 = lambda v: top1 + h1 - (v - lo) / (hi - lo) * h1
    dmax = max(1, max(r[1] for r in rows))
    dstep = nice_step(dmax, 2)
    dtop = dstep * -(-dmax // dstep)
    y2 = lambda v: top2 + h2 - v / dtop * h2
    t = theme
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
        f'font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif" role="img" '
        f'aria-label="Docker image downloads: {totals[-1]:,} in total as of {rows[-1][0]}">',
        f'<rect width="{W}" height="{H}" fill="{t["bg"]}" rx="6"/>',
        f'<text x="{left}" y="34" font-size="14" fill="{t["muted"]}">Docker image downloads · {IMAGE}</text>',
        f'<text x="{left}" y="68" font-size="30" font-weight="600" fill="{t["ink"]}">{totals[-1]:,}</text>',
        f'<text x="{left + 14 + 18 * len(f"{totals[-1]:,}")}" y="68" font-size="14" fill="{t["muted"]}">'
        f'total, updated {rows[-1][0]}</text>',
    ]
    # cumulative: gridlines + labels
    v = lo
    while v <= hi + 1e-9:
        yy = y1(v)
        out.append(f'<line x1="{left}" x2="{W - right}" y1="{yy:.1f}" y2="{yy:.1f}" stroke="{t["grid"]}" stroke-width="1"/>')
        out.append(f'<text x="{left - 8}" y="{yy + 4:.1f}" font-size="11" text-anchor="end" fill="{t["muted"]}">{fmt(v)}</text>')
        v += step
    pts = " ".join(f"{x(i):.1f},{y1(r[2]):.1f}" for i, r in enumerate(rows))
    out.append(f'<polyline points="{pts}" fill="none" stroke="{t["series"]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>')
    out.append(f'<circle cx="{x(n - 1):.1f}" cy="{y1(totals[-1]):.1f}" r="4" fill="{t["series"]}" stroke="{t["bg"]}" stroke-width="2"/>')
    out.append(f'<text x="{left}" y="{top1 - 10}" font-size="12" fill="{t["muted"]}">Total downloads</text>')
    # daily bars, separate small chart
    out.append(f'<text x="{left}" y="{top2 - 10}" font-size="12" fill="{t["muted"]}">Downloads per day</text>')
    out.append(f'<text x="{left - 8}" y="{top2 + 4}" font-size="11" text-anchor="end" fill="{t["muted"]}">{fmt(dtop)}</text>')
    out.append(f'<line x1="{left}" x2="{W - right}" y1="{top2 + h2}" y2="{top2 + h2}" stroke="{t["axis"]}" stroke-width="1"/>')
    slot = pw / max(n, 1)
    bw = max(1.0, min(10.0, slot - 2))
    for i, r in enumerate(rows):
        if r[1] <= 0:
            continue
        cx = left + slot * (i + 0.5) if n > 1 else left + pw / 2
        yy = y2(r[1])
        out.append(f'<rect x="{cx - bw / 2:.1f}" y="{yy:.1f}" width="{bw:.1f}" height="{top2 + h2 - yy:.1f}" rx="{min(2, bw / 2):.1f}" fill="{t["series"]}"/>')
    # x labels: about five dates
    marks = sorted({0, n - 1, *[round((n - 1) * k / 4) for k in range(1, 4)]})
    for i in marks:
        d = date.fromisoformat(rows[i][0])
        anchor = "start" if i == 0 else "end" if i == n - 1 else "middle"
        out.append(f'<text x="{x(i):.1f}" y="{H - 10}" font-size="11" text-anchor="{anchor}" fill="{t["muted"]}">'
                   f'{html.escape(d.strftime("%d %b %Y" if i in (0, n - 1) else "%d %b"))}</text>')
    out.append("</svg>")
    return "\n".join(out) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", type=Path, help="parse a saved package page instead of fetching")
    ap.add_argument("--out-dir", type=Path, default=OUT_DIR)
    args = ap.parse_args()
    page = args.html.read_text() if args.html else fetch(PACKAGE_URL)
    total, fresh = parse_page(page)
    csv_path = args.out_dir / "downloads.csv"
    daily = load_daily(csv_path)
    daily.update(fresh)  # the latest capture is the truth for the days it covers
    rows = build_series(daily, total)
    write_csv(csv_path, rows)
    for name, theme in THEMES.items():
        (args.out_dir / f"downloads-{name}.svg").write_text(render_svg(rows, theme))
    print(f"total={total} days={len(rows)} first={rows[0][0]} last={rows[-1][0]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
