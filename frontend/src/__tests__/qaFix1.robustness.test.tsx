import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RobustnessPanel, type RobustnessData } from "../components/backtesting/panels/RobustnessPanel";

const data: RobustnessData = {
  permutation_test: {
    metric: "sharpe", observed: 1.2, p_value: 0.03, percentile: 97, n_permutations: 50,
    null_mean: 0, null_std: 0.5, distribution: [0.1, -0.2, 0.4, 0.8, -0.5], interpretation: "Significant",
  },
  multi_window: {
    n_windows: 1,
    windows: [{ index: 0, start: "2025-01-01", end: "2025-06-01", total_return: 0.1, cagr: 0.2, sharpe: 1, max_drawdown: -0.05 }],
    coverage: { profitable_pct: 100, positive_sharpe_pct: 100 },
    consistency_score: 0.9, interpretation: "Consistent",
  },
};

describe("RobustnessPanel", () => {
  it("does not change hook order when data arrives after loading", () => {
    const { rerender } = render(<RobustnessPanel data={null} loading />);
    rerender(<RobustnessPanel data={null} />);
    rerender(<RobustnessPanel data={data} />);
    expect(screen.getByText("Significant")).toBeTruthy();
  });
});
