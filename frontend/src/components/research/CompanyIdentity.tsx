import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../api/base";
import { useT } from "../../i18n";
import { companyIdentities } from "./companyIdentities";

type CompanyProfile = { company_name?: string; exchange?: string; sector?: string; industry?: string; logo_url?: string; website?: string; provenance?: { quality?: string } };
export function companyAssetUrl(value?: string): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("/company-logos/") && !value.includes("..")) return value;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined; } catch { return undefined; }
}

function CompanyMark({ symbol, name, src, compact }: { symbol: string; name: string; src?: string; compact: boolean }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  return <span className={`company-mark${compact ? " company-mark--small" : ""}${src && !failed ? " company-mark--image" : ""}`}>
    {src && !failed ? <img src={src} alt={t("{name} logo", { name })} width={compact ? 28 : 56} height={compact ? 28 : 56} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <span aria-label={t("{symbol} company initials", { symbol })}>{symbol.slice(0, 3)}</span>}
  </span>;
}

export function CompanyIdentity({ symbol, market, compact = false }: { symbol: string; market: string; compact?: boolean }) {
  const t = useT();
  const ticker = symbol.trim().toUpperCase();
  const country = ["US", "NASDAQ", "NYSE", "AMEX"].includes(market.toUpperCase()) ? "US" : ["IN", "NSE", "BSE"].includes(market.toUpperCase()) ? "IN" : market.toUpperCase();
  const local = companyIdentities[`${country}:${ticker}`];
  const profile = useQuery({
    queryKey: ["company-identity", country, ticker],
    queryFn: async () => (await api.get<CompanyProfile>(`/stocks/${encodeURIComponent(ticker)}`, { params: { market: country }, timeout: 12000 })).data,
    enabled: !compact && Boolean(ticker), staleTime: 30 * 60 * 1000, retry: false,
  });
  // Compact instances share cached metadata without creating one request per dossier.
  const data = profile.data?.provenance?.quality === "synthetic" ? undefined : profile.data;
  const name = local?.company_name || data?.company_name || ticker;
  const logo = companyAssetUrl(local?.logo_url) || companyAssetUrl(data?.logo_url);
  const exchange = local?.exchange || data?.exchange;
  const sector = data?.sector || data?.industry;
  const website = companyAssetUrl(local?.website || data?.website);
  return <span className={`company-identity${compact ? " company-identity--compact" : ""}`}>
    <CompanyMark key={`${country}:${ticker}:${logo}`} symbol={ticker} name={name} src={logo} compact={compact} />
    <span className="company-identity-copy">
      <span className="company-identity-name">{name}</span>
      <span className="company-identity-details"><span>{ticker}</span>{!compact && <><span>{exchange || (country === "US" ? t("United States") : country === "IN" ? t("India") : country)}</span>{sector && <span>{sector}</span>}</>}</span>
      {!compact && <span className="company-identity-links"><Link to={`/equity/security/${encodeURIComponent(ticker)}`}>{t("Company overview")} <span aria-hidden="true">↗</span></Link>{website && <a href={website} target="_blank" rel="noreferrer">{t("Company website")} <span aria-hidden="true">↗</span></a>}</span>}
    </span>
  </span>;
}
