import { useState } from "react";

import { TerminalButton } from "../../../components/terminal/TerminalButton";
import { TerminalInput } from "../../../components/terminal/TerminalInput";
import { TerminalPanel } from "../../../components/terminal/TerminalPanel";
import { useT } from "../../../i18n";
import { useScreenerContext } from "./ScreenerContext";

export function AlternateDataFilter() {
  const t = useT();
  const { query, setQuery } = useScreenerContext();
  const [sector, setSector] = useState("Chemicals");

  return (
    <TerminalPanel title={t("Alternate Data")} subtitle={t("Tijori-style filters")}>
      <div className="grid grid-cols-2 gap-1">
        <TerminalInput as="select" value={sector} onChange={(event) => setSector(event.target.value)}>
          <option value="Chemicals">{t("Chemicals")}</option>
          <option value="Electronics">{t("Electronics")}</option>
          <option value="Textiles">{t("Textiles")}</option>
          <option value="Pharma API">{t("Pharma API")}</option>
          <option value="Auto Components">{t("Auto Components")}</option>
        </TerminalInput>
        <TerminalButton onClick={() => setQuery(`${query}${query ? " AND " : ""}Sector = '${sector}'`)}>{t("Add Sector")}</TerminalButton>
      </div>
    </TerminalPanel>
  );
}
