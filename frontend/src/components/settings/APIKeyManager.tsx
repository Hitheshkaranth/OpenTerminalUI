import { useEffect, useState } from "react";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalInput } from "../terminal/TerminalInput";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { TerminalTable } from "../terminal/TerminalTable";
import { api } from "../../api/client";
import { useT } from "../../i18n";
import { formatDate as fmtDate, formatDateTime as fmtDateTime } from "../../i18n/format";

interface APIKey {
  id: number;
  name: string;
  prefix: string;
  permissions: string;
  is_active: number;
  last_used_at: string | null;
  created_at: string;
}

export function APIKeyManager() {
  const t = useT();
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);

  const loadKeys = async () => {
    try {
      const res = await api.get("/settings/api-keys");
      setKeys(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.error("Failed to load API keys", e);
      setKeys([]);
    } finally {
      setInitialLoaded(true);
    }
  };

  const createKey = async () => {
    if (!newKeyName) return;
    setLoading(true);
    try {
      const res = await api.post("/settings/api-keys", { name: newKeyName });
      setGeneratedKey(res.data.key);
      setShowModal(true);
      setNewKeyName("");
      void loadKeys();
    } catch (e) {
      console.error("Failed to create API key", e);
    } finally {
      setLoading(false);
    }
  };

  const revokeKey = async (id: number) => {
    if (!confirm(t("Are you sure you want to revoke this API key?"))) return;
    try {
      await api.delete(`/settings/api-keys/${id}`);
      void loadKeys();
    } catch (e) {
      console.error("Failed to revoke API key", e);
    }
  };

  useEffect(() => {
    void loadKeys();
  }, []);

  return (
    <div className="space-y-3">
      <TerminalPanel title={t("Public API Keys")} subtitle={t("Manage access for external applications")}>
        <div className="flex items-center gap-2 mb-4">
          <TerminalInput
            placeholder={t("Key Name (e.g. My Python Script)")}
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
          />
          <TerminalButton variant="accent" onClick={createKey} disabled={loading || !newKeyName}>
            {loading ? t("Generating...") : t("Generate New Key")}
          </TerminalButton>
        </div>

        <TerminalTable
          rows={keys || []}
          rowKey={(row) => String(row?.id || Math.random())}
          emptyText={t("No API keys generated")}
          columns={[
            { key: "name", label: t("Name"), render: (row) => row.name },
            { key: "prefix", label: t("Prefix"), render: (row) => <code className="text-terminal-accent">{row.prefix}...</code> },
            { key: "permissions", label: t("Permissions"), render: (row) => row.permissions },
            { key: "created_at", label: t("Created"), render: (row) => fmtDate(new Date(row.created_at)) },
            { key: "last_used", label: t("Last Used"), render: (row) => row.last_used_at ? fmtDateTime(new Date(row.last_used_at)) : t("Never") },
            {
              key: "action",
              label: t("Action"),
              align: "right",
              render: (row) => (
                <TerminalButton variant="danger" onClick={() => revokeKey(row.id)}>
                  {t("Revoke")}
                </TerminalButton>
              ),
            },
          ]}
        />
      </TerminalPanel>

      {showModal && generatedKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md border border-terminal-accent bg-terminal-panel p-6 shadow-2xl">
            <h3 className="mb-4 text-lg font-bold text-terminal-accent">{t("New API Key Generated")}</h3>
            <p className="mb-4 text-sm text-terminal-text">
              {t("Save this key now. It will")} <span className="font-bold text-terminal-pos underline">{t("not be shown again")}</span> {t("for security reasons.")}
            </p>
            <div className="mb-6 flex items-center gap-2 rounded border border-terminal-border bg-terminal-bg p-3 font-mono text-sm text-terminal-text">
              <span className="break-all">{generatedKey}</span>
              <TerminalButton
                onClick={() => {
                  void navigator.clipboard.writeText(generatedKey);
                  alert(t("Copied to clipboard"));
                }}
              >
                {t("Copy")}
              </TerminalButton>
            </div>
            <div className="flex justify-end">
              <TerminalButton variant="accent" onClick={() => setShowModal(false)}>
                {t("I have saved it")}
              </TerminalButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
