import { useT } from "../../i18n";

export function PortfolioView() {
  const t = useT();
  return <div className='text-xs text-terminal-muted'>{t("PortfolioView scaffold")}</div>;
}
