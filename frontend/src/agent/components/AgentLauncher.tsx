import "../agentConsole.css";
import { useAgentStore } from "../agentStore";
import { useT } from "../../i18n";

export function AgentLauncher() {
  const t = useT();
  const open = useAgentStore((s) => s.open);
  const toggleOpen = useAgentStore((s) => s.toggleOpen);
  if (open) return null;
  return (
    <button type="button" className="ot-agent-launcher" onClick={toggleOpen} aria-label={t("Open agent console (Ctrl+J)")}>
      {t("Agent")} <kbd aria-hidden="true">⌃J</kbd>
    </button>
  );
}
