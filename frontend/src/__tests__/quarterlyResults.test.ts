import { expect, it } from "vitest";

import { quarterlyChartData } from "../components/analysis/QuarterlyResults";

it("leaves a gap for figures the provider did not report", () => {
  const rows = [
    { metric: "Revenue", "2026-09-30": 200, "2026-06-30": 100 },
    { metric: "Net Income", "2026-09-30": 0, "2026-06-30": null },
    { metric: "Operating Income", "2026-09-30": 50, "2026-06-30": null },
  ];
  expect(quarterlyChartData(rows, (value) => value / 10)).toEqual([
    { period: "2026-06-30", salesScaled: 10, netProfitScaled: null, opm: null },
    { period: "2026-09-30", salesScaled: 20, netProfitScaled: 0, opm: 25 },
  ]);
  expect(quarterlyChartData(rows.slice(0, 1), Number)[0].opm).toBeNull();
});
