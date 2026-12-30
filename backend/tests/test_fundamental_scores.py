from __future__ import annotations

import unittest

from backend.core.fundamental_scores import (
    altman_z_score,
    cagr,
    cash_conversion_cycle,
    dupont_analysis,
    fcf_yield,
    graham_number,
    magic_formula_rank,
    peg_ratio,
    piotroski_f_score,
)


class FundamentalScoresTests(unittest.TestCase):
    def test_piotroski_full_score(self) -> None:
        financials = {
            "roa": 0.12,
            "roa_prev": 0.1,
            "operating_cash_flow": 120,
            "net_income": 100,
            "lt_debt_ratio": 0.16,
            "lt_debt_ratio_prev": 0.2,
            "current_ratio": 1.8,
            "current_ratio_prev": 1.5,
            "shares_outstanding": 100,
            "shares_outstanding_prev": 100,
            "gross_margin": 0.45,
            "gross_margin_prev": 0.4,
            "asset_turnover": 1.2,
            "asset_turnover_prev": 1.0,
        }
        self.assertEqual(piotroski_f_score(financials), {"value": 9, "evaluated": 9, "components": [1] * 9})

    def test_piotroski_skips_absent_inputs(self) -> None:
        out = piotroski_f_score({"net_income": 100, "operating_cash_flow": 90, "roa": 0.1})
        self.assertEqual(out, {"value": 2, "evaluated": 3, "components": [1, 1, None, 0] + [None] * 5})
        self.assertEqual(piotroski_f_score({})["value"], None)

    def test_altman(self) -> None:
        score = altman_z_score(
            {
                "working_capital": 100,
                "retained_earnings": 250,
                "ebit": 80,
                "market_value_equity": 600,
                "total_liabilities": 300,
                "sales": 700,
                "total_assets": 900,
            }
        )
        # 1.2*100/900 + 1.4*250/900 + 3.3*80/900 + 0.6*600/300 + 700/900
        self.assertAlmostEqual(score, 2.793333, places=6)
        self.assertIsNone(altman_z_score({"total_assets": 900}))

    def test_simple_metrics(self) -> None:
        self.assertAlmostEqual(graham_number(20, 100), 212.132034, places=6)
        self.assertAlmostEqual(peg_ratio(24, 12), 2.0, places=6)
        self.assertAlmostEqual(magic_formula_rank(0.06, 0.22), 0.28, places=6)
        self.assertAlmostEqual(cash_conversion_cycle(50, 40, 30), 60.0, places=6)
        self.assertAlmostEqual(fcf_yield(100, 1000), 10.0, places=6)
        self.assertAlmostEqual(cagr(100, 200, 5), 14.8698, places=3)

    def test_dupont(self) -> None:
        out = dupont_analysis(100, 1000, 500, 250)
        self.assertAlmostEqual(out["profit_margin"], 0.1, places=6)
        self.assertAlmostEqual(out["asset_turnover"], 2.0, places=6)
        self.assertAlmostEqual(out["equity_multiplier"], 2.0, places=6)
        self.assertAlmostEqual(out["roe"], 0.4, places=6)

    def test_missing_or_meaningless_inputs_give_none(self) -> None:
        self.assertIsNone(graham_number(None, 100))
        self.assertIsNone(graham_number(-1, 100))
        self.assertIsNone(peg_ratio(24, 0))
        self.assertIsNone(peg_ratio(24, -5))
        self.assertIsNone(peg_ratio(None, 12))
        self.assertIsNone(magic_formula_rank(0.06, None))
        self.assertIsNone(cash_conversion_cycle(50, None, 30))
        self.assertIsNone(fcf_yield(100, None))
        self.assertIsNone(cagr(-100, 200, 3))
        self.assertEqual(dupont_analysis(-5, None, 100, -20),
                         {"profit_margin": None, "asset_turnover": None, "equity_multiplier": None, "roe": None})


if __name__ == "__main__":
    unittest.main()
