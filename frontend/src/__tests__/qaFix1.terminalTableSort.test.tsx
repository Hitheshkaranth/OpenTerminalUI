import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TerminalTable } from "../components/terminal/TerminalTable";

type Row = { symbol: string; weight: number };
const rows: Row[] = [{ symbol: "NVDA", weight: 7 }, { symbol: "AAPL", weight: 9 }, { symbol: "MSFT", weight: 8 }];

describe("TerminalTable sorting with JSX cells", () => {
  it("falls back to the row field when render returns JSX", () => {
    render(
      <TerminalTable<Row>
        rows={rows}
        rowKey={(r) => r.symbol}
        columns={[
          { key: "symbol", label: "Symbol", sortable: true, render: (r) => <span>{r.symbol}</span> },
          { key: "weight", label: "Weight", sortable: true, render: (r) => <span>{r.weight.toFixed(2)}%</span> },
        ]}
      />,
    );
    const order = () => screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0].textContent);
    fireEvent.click(screen.getByRole("columnheader", { name: /Symbol/ }).querySelector("button") ?? screen.getByRole("columnheader", { name: /Symbol/ }));
    expect(order()).toEqual(["AAPL", "MSFT", "NVDA"]);
    fireEvent.click(screen.getByRole("columnheader", { name: /Weight/ }).querySelector("button") ?? screen.getByRole("columnheader", { name: /Weight/ }));
    const first = order();
    expect([first[0], first[2]].sort()).toEqual(["AAPL", "NVDA"]);
    expect(first[1]).toBe("MSFT");
  });
});
