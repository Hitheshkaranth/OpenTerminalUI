import { useContext, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Circle, Compass, RefreshCw } from "lucide-react";

import { AuthContextRef } from "../contexts/AuthContext";
import { fetchProvidersStatus } from "../api/providers";
import { createWatchlist, fetchWatchlists } from "../api/watchlist";
import { useSettingsStore } from "../store/settingsStore";
import { ONBOARDING_GOALS, providerReadiness, providersForMarket, readOnboardingPreferences, saveOnboardingPreferences, validateWatchlistName } from "../data/onboarding";
import { useT } from "../i18n";
import { localizeUnlocks } from "../lib/providerText";
import "./GettingStarted.css";
import { formatDateTime as fmtDateTime } from "../i18n/format";

const providerLabels = { ok: "Healthy", degraded: "Needs attention", down: "Unavailable", unconfigured: "Not configured" };

export function GettingStartedPage() {
  const auth = useContext(AuthContextRef);
  return <GettingStartedContent key={auth?.user?.id || "session"} accountId={auth?.user?.id} />;
}

function GettingStartedContent({ accountId }: { accountId?: string }) {
  const t = useT();
  const market = useSettingsStore((state) => state.selectedMarket);
  const [preferences, setPreferences] = useState(() => readOnboardingPreferences(accountId));
  const [storageError, setStorageError] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [createdName, setCreatedName] = useState("");
  const queryClient = useQueryClient();
  const providers = useQuery({ queryKey: ["providers", "status"], queryFn: fetchProvidersStatus, retry: 1, staleTime: 30_000 });
  const watchlists = useQuery({ queryKey: ["watchlists", accountId || "session"], queryFn: fetchWatchlists, retry: 1, staleTime: 30_000 });
  const create = useMutation({
    mutationFn: createWatchlist,
    onSuccess: async (watchlist) => {
      setCreatedName(watchlist.name);
      setName("");
      queryClient.setQueryData(["watchlists", accountId || "session"], (current: Awaited<ReturnType<typeof fetchWatchlists>> | undefined) => [...(current || []).filter((item) => item.id !== watchlist.id), watchlist]);
      await queryClient.invalidateQueries({ queryKey: ["watchlists"] });
    },
  });
  useEffect(() => { setStorageError(!saveOnboardingPreferences(accountId, preferences)); }, [accountId, preferences]);

  const relevant = providersForMarket(providers.data?.providers || [], market);
  const readiness = providerReadiness(relevant);
  const goal = ONBOARDING_GOALS.find((item) => item.id === preferences.goal)!;
  const watchlistCount = watchlists.data?.length || 0;
  const providerFailed = providers.isError || Boolean(providers.data?.error);
  const hasHealthyProvider = !providerFailed && !providers.isPending && readiness === "healthy";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const formatError = validateWatchlistName(name);
    // Catch an existing name before the request; the API also rejects it (409).
    const wanted = name.trim().toLocaleLowerCase();
    const duplicate = !formatError && (watchlists.data || []).some((item) => String(item.name || "").trim().toLocaleLowerCase() === wanted);
    const error = formatError ?? (duplicate ? "A watchlist with this name already exists." : null);
    setNameError(error ? t(error) : error);
    if (error || create.isPending) return;
    setCreatedName("");
    create.mutate(name.trim());
  };

  return (
    <main className="getting-started">
      <header className="getting-started-header">
        <div><p className="getting-started-eyebrow"><Compass size={15} aria-hidden="true" /> {t("Your terminal, ready for a first session")}</p><h1>{t("Start with a clear next step.")}</h1><p>{t("Check your data access, organize a watchlist and choose the work you want to do.")}</p></div>
        <Link className="gs-button" to="/equity/workflows">{t("Explore workflows")} <ArrowRight size={15} aria-hidden="true" /></Link>
      </header>

      <section aria-labelledby="gs-goal-title" className="gs-goals">
        <div className="gs-section-heading"><div><h2 id="gs-goal-title">{t("What brings you here?")}</h2><p>{t("Your choice changes the next action. You can switch at any time.")}</p></div><span>{accountId ? t("Saved in this browser for your account") : t("Saved in this browser for this visit")}</span></div>
        <div role="group" aria-label={t("Choose your goal")} className="gs-goal-options">{ONBOARDING_GOALS.map((item) => <button key={item.id} type="button" aria-pressed={preferences.goal === item.id} onClick={() => setPreferences((current) => ({ ...current, goal: item.id }))}>{t(item.label)}</button>)}</div>
        <div className="gs-next-action"><div><span>{t("Recommended next action")}</span><h3>{t(goal.label)}</h3><p>{t(goal.description)}</p></div><Link className="gs-primary" to={goal.path}>{t(goal.action)}<ArrowRight size={15} aria-hidden="true" /></Link></div>
      </section>

      <div className="gs-columns">
        <section className="gs-readiness" aria-labelledby="gs-readiness-title">
          <div className="gs-section-heading"><div><h2 id="gs-readiness-title">{t("Your setup checklist")}</h2><p>{t("Data and watchlist status come from your terminal. Research steps are yours to confirm.")}</p></div></div>
          <ol className="gs-checklist">
            <li><span className={`gs-step-icon ${hasHealthyProvider ? "is-complete" : ""}`}>{hasHealthyProvider ? <Check size={17} aria-label={t("Data access healthy")} /> : <Circle size={17} aria-hidden="true" />}</span><div><h3>{t("Check data access for {market}", { market })}</h3><p>{providers.isPending ? t("Checking provider availability…") : providerFailed ? t("Provider status could not be confirmed. Retry the check below.") : hasHealthyProvider ? t("At least one relevant provider reports healthy. Coverage and quote freshness vary by instrument.") : readiness === "attention" ? t("Configured sources need attention. Configuration alone does not confirm working data access.") : t("No relevant provider currently reports healthy. Review availability below before relying on market data.")}</p><Link to="/equity/data-quality">{t("Inspect data quality")} <ArrowRight size={13} aria-hidden="true" /></Link></div></li>
            <li><span className={`gs-step-icon ${watchlistCount ? "is-complete" : ""}`}>{watchlistCount ? <Check size={17} aria-label={t("Watchlists available")} /> : <Circle size={17} aria-hidden="true" />}</span><div><h3>{t("Organize a watchlist")}</h3>{watchlists.isPending ? <p role="status">{t("Loading your watchlists…")}</p> : watchlists.isError ? <div><p>{t("We could not load your watchlists.")}</p><button type="button" className="gs-text-button" onClick={() => void watchlists.refetch()}>{t("Retry watchlists")}</button></div> : watchlistCount ? <p>{watchlistCount === 1 ? t("{count} watchlist is available, including any default lists. Add symbols or create your own shortlist.", { count: watchlistCount }) : t("{count} watchlists are available, including any default lists. Add symbols or create your own shortlist.", { count: watchlistCount })}</p> : <p>{t("Keep a shortlist of companies or instruments you want to revisit.")}</p>}
              {!watchlists.isPending && !watchlists.isError && <form className="gs-watchlist-form" onSubmit={submit}><label htmlFor="gs-watchlist-name">{t("Watchlist name")}</label><div><input id="gs-watchlist-name" value={name} maxLength={80} onChange={(event) => { setName(event.target.value); setNameError(null); create.reset(); }} placeholder={t("e.g. Companies to research")} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? "gs-watchlist-error" : undefined} disabled={create.isPending} /><button className="gs-button" type="submit" disabled={create.isPending}>{create.isPending ? t("Creating…") : t("Create watchlist")}</button></div>{nameError && <p id="gs-watchlist-error" role="alert" className="gs-error">{nameError}</p>}{create.isError && <p role="alert" className="gs-error">{(create.error as { response?: { status?: number } } | null)?.response?.status === 409 ? t("A watchlist with this name already exists.") : t("The watchlist could not be created. Your name is retained; please try again.")}</p>}</form>}
              {watchlistCount > 0 && <Link to="/equity/watchlist">{t("Open watchlists")} <ArrowRight size={13} aria-hidden="true" /></Link>}
            </div></li>
            <li><span className={`gs-step-icon ${preferences.inspectedSecurity ? "is-complete" : ""}`}>{preferences.inspectedSecurity ? <Check size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}</span><div><h3>{t("Inspect a company")}</h3><p>{t("Open a security, check its financials and read the provenance of a quote.")}</p><Link to="/equity/security">{t("Open Security Hub")} <ArrowRight size={13} aria-hidden="true" /></Link><label className="gs-confirmation"><input type="checkbox" checked={preferences.inspectedSecurity} onChange={(event) => setPreferences((current) => ({ ...current, inspectedSecurity: event.target.checked }))} />{t("I reviewed a security")} <span>{t("(manual confirmation)")}</span></label></div></li>
            <li><span className={`gs-step-icon ${preferences.savedResearch ? "is-complete" : ""}`}>{preferences.savedResearch ? <Check size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}</span><div><h3>{t("Save a research question")}</h3><p>{t("Use a dossier to record your thesis and what evidence could change your view.")}</p><Link to="/equity/research-dossiers">{t("Open research dossiers")} <ArrowRight size={13} aria-hidden="true" /></Link><label className="gs-confirmation"><input type="checkbox" checked={preferences.savedResearch} onChange={(event) => setPreferences((current) => ({ ...current, savedResearch: event.target.checked }))} />{t("I saved a research note")} <span>{t("(manual confirmation)")}</span></label></div></li>
          </ol>
          {createdName && <p className="gs-success" role="status">{t("Created “{name}”. Open watchlists to add your symbols.", { name: createdName })}</p>}
        </section>

        <section className="gs-provider-section" aria-labelledby="gs-provider-title">
          <div className="gs-section-heading"><div><h2 id="gs-provider-title">{t("Data access · {market}", { market })}</h2><p>{t("Relevant market and global providers.")}</p></div><button className="gs-icon-button" type="button" aria-label={t("Refresh provider status")} disabled={providers.isFetching} onClick={() => void providers.refetch()}><RefreshCw size={15} aria-hidden="true" /></button></div>
          <p className="gs-free-path">{t("Start with public sources. API keys are optional; public data may be delayed or temporarily unavailable.")}</p>
          {providers.isPending ? <p role="status" className="gs-provider-message">{t("Checking providers…")}</p> : providerFailed ? <div className="gs-provider-message" role="alert"><p>{t("Provider status is unavailable. This check does not confirm a working connection.")}</p><button type="button" className="gs-button" onClick={() => void providers.refetch()}>{t("Retry provider check")}</button></div> : relevant.length ? <ul className="gs-providers">{relevant.map((provider) => <li key={provider.id}><div><strong>{provider.name}</strong><span className={`gs-provider-state state-${provider.status}`}>{t(providerLabels[provider.status])}</span></div><p>{localizeUnlocks(provider.unlocks, t, " · ") || t("See provider settings for supported data.")}</p><span className="gs-provider-kind">{provider.env_keys.length === 0 ? t("Public source · no API key required") : provider.configured ? t("Credentials configured · health shown above") : t("Optional integration · credentials not configured")}</span></li>)}</ul> : <p className="gs-provider-message">{t("No provider coverage is reported for {market}. Review settings to inspect available sources.", { market })}</p>}
          <div className="gs-provider-footer"><Link to="/equity/settings">{t("Review provider settings")} <ArrowRight size={13} aria-hidden="true" /></Link><p>{t("Provider administration may require an administrator. A healthy provider does not guarantee coverage for every symbol.")}</p>{providers.data?.checked_at && !providerFailed && <p>{t("Checked {time}@@at", { time: fmtDateTime(new Date(providers.data.checked_at)) })}</p>}</div>
        </section>
      </div>
      {storageError && <p role="status" className="gs-error">{t("Browser storage is unavailable. Your goal and manual confirmations will last for this visit.")}</p>}
    </main>
  );
}
