import { CryptoOverview } from "../components/crypto/CryptoOverview";
import { useT } from "../i18n";

export function CryptoPage() {
  const t = useT();
  return (
    <div className="p-3 space-y-3">
      <div>
        <div className="ot-type-heading-lg text-terminal-text">{t("Crypto")}</div>
        <div className="text-xs text-terminal-muted">{t("Overview board and core coin-detail workflow")}</div>
      </div>
      <CryptoOverview />
    </div>
  );
}
