"""scripts/download_stats.py: parse the package page and keep history past the 30-day window."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "download_stats", Path(__file__).resolve().parents[2] / "scripts" / "download_stats.py"
)
ds = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ds)

PAGE = """
<span class="d-block">Total downloads</span>
            <h3 title="3407">3.41K</h3>
<svg><rect x="120" y="22" data-merge-count="16" data-date="2026-12-25" width="2"></rect>
<rect x="116" y="21" data-merge-count="25" data-date="2026-12-24" width="2"></rect>
<rect x="108" y="20" data-merge-count="26" data-date="2026-12-22" width="2"></rect></svg>
"""


def test_parse_page_reads_exact_total_and_days():
    total, daily = ds.parse_page(PAGE)
    assert total == 3407
    assert daily == {"2026-12-25": 16, "2026-12-24": 25, "2026-12-22": 26}


def test_series_ends_at_total_and_fills_gaps(tmp_path):
    total, daily = ds.parse_page(PAGE)
    rows = ds.build_series(daily, total)
    assert rows[-1] == ("2026-12-25", 16, 3407)
    assert rows[-2] == ("2026-12-24", 25, 3391)
    assert ("2026-12-23", 0, 3366) in rows  # missing day counts as zero
    assert rows[0] == ("2026-12-22", 26, 3366)


def test_history_is_kept_and_svgs_render(tmp_path):
    (tmp_path / "downloads.csv").write_text("date,daily,total\n2026-11-01,5,100\n")
    page = tmp_path / "page.html"
    page.write_text(PAGE)
    import sys
    argv = sys.argv
    sys.argv = ["x", "--html", str(page), "--out-dir", str(tmp_path)]
    try:
        assert ds.main() == 0
    finally:
        sys.argv = argv
    csv_text = (tmp_path / "downloads.csv").read_text()
    assert csv_text.startswith("date,daily,total\n2026-11-01,5,")
    assert csv_text.strip().endswith("2026-12-25,16,3407")
    for name in ("light", "dark"):
        svg = (tmp_path / f"downloads-{name}.svg").read_text()
        assert svg.startswith("<svg") and "3,407" in svg
