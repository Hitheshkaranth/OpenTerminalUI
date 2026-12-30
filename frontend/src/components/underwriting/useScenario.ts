import { useEffect, useMemo, useState } from "react";

import { valueUnderwriting, type Assumptions, type UnderwritingOverview, type Valuation } from "../../api/underwriting";
import { extractApiErrorMessage } from "../../api/base";
import { useT } from "../../i18n";
import { parseDraft, toDraft, type ScenarioDraft } from "./scenarioDraft";

export const DEBOUNCE_MS = 400;

export type ScenarioStatus = "idle" | "incomplete" | "pending" | "error";
type Displayed = { assumptions: Assumptions; valuation: Valuation };

export type Scenario = {
  draft: ScenarioDraft;
  setDraft: (next: ScenarioDraft) => void;
  /** The last valuation the API returned, with the inputs that produced it. */
  displayed: Displayed | null;
  status: ScenarioStatus;
  error: string | null;
  edited: boolean;
  reset: () => void;
  retry: () => void;
};

/** Editable cases for one symbol. Mount with key={symbol} so a new symbol starts from its own defaults. */
export function useScenario(data: UnderwritingOverview, defaults: Assumptions): Scenario {
  const t = useT();
  const [draft, setDraft] = useState(() => toDraft(defaults));
  const [displayed, setDisplayed] = useState<Displayed | null>(
    data.valuation ? { assumptions: defaults, valuation: data.valuation } : null,
  );
  const [request, setRequest] = useState<{ status: "pending" | "error"; key: string; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const parsed = useMemo(() => parseDraft(draft, defaults), [draft, defaults]);
  const key = parsed ? JSON.stringify(parsed) : null;
  const defaultKey = useMemo(() => JSON.stringify(defaults), [defaults]);
  const shownKey = useMemo(() => (displayed ? JSON.stringify(displayed.assumptions) : null), [displayed]);
  const edited = key !== defaultKey;
  // Without a default valuation there is nothing to recalculate until the user edits something.
  const settled = key !== null && (key === shownKey || (!edited && !data.valuation));

  useEffect(() => {
    if (!parsed || !key || settled) {
      setRequest(null);
      // Back on defaults the API could not value: do not leave the edited result on screen.
      if (key === defaultKey && !data.valuation) setDisplayed(null);
      return undefined;
    }
    if (key === defaultKey && data.valuation) {
      setDisplayed({ assumptions: defaults, valuation: data.valuation });
      setRequest(null);
      return undefined;
    }
    const controller = new AbortController();
    setRequest({ status: "pending", key, error: null });
    const timer = setTimeout(() => {
      valueUnderwriting(data.symbol, parsed, controller.signal).then(
        (valuation) => {
          if (!controller.signal.aborted) setDisplayed({ assumptions: parsed, valuation });
        },
        (error) => {
          if (controller.signal.aborted) return;
          setRequest({ status: "error", key, error: extractApiErrorMessage(error, t("Valuation could not be recalculated.")) });
        },
      );
    }, DEBOUNCE_MS);
    // Any newer input cancels the timer and makes a response already in flight irrelevant.
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, settled, attempt, data.symbol]);

  let status: ScenarioStatus = "idle";
  if (key === null) status = "incomplete";
  else if (!settled) status = request?.status === "error" && request.key === key ? "error" : "pending";

  return {
    draft,
    setDraft,
    displayed,
    status,
    error: status === "error" ? request?.error ?? null : null,
    edited,
    reset: () => setDraft(toDraft(defaults)),
    retry: () => setAttempt((n) => n + 1),
  };
}
