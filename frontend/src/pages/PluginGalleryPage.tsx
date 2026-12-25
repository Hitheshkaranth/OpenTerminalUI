import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchPlugins, setPluginEnabled, reloadPlugin } from "../api/plugins";
import type { PluginManifestItem } from "../types";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { TerminalBadge } from "../components/terminal/TerminalBadge";
import { TerminalButton } from "../components/terminal/TerminalButton";
import { TerminalModal } from "../components/terminal/TerminalModal";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { useState } from "react";
import { useT } from "../i18n";

function truncate(str: string, maxLen = 100): string {
  if (!str) return "";
  return str.length > maxLen ? `${str.slice(0, maxLen)}...` : str;
}

export function PluginGalleryPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");

  const { data: plugins, isLoading, isFetching, error: loadError } = useQuery({
    queryKey: ["plugins"],
    queryFn: fetchPlugins,
    staleTime: 5_000,
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => setPluginEnabled(id, enabled),
    onMutate: () => setActionError(null),
    onError: () => setActionError(t("Failed to update plugin")),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["plugins"] }),
  });

  const reloadMutation = useMutation({
    mutationFn: (id: string) => reloadPlugin(id),
    onMutate: () => setActionError(null),
    onError: () => setActionError(t("Failed to reload plugin")),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["plugins"] }),
  });

  // Derive the open plugin from the live list so the modal reflects enable/disable at once.
  const selectedPlugin: PluginManifestItem | null = plugins?.find((p) => p.id === selectedId) ?? null;
  const toggling = (id: string) => toggleMutation.isPending && toggleMutation.variables?.id === id;
  const reloading = (id: string) => reloadMutation.isPending && reloadMutation.variables === id;

  let filtered = plugins || [];
  if (filterQuery.trim()) {
    const q = filterQuery.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.author.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q),
    );
  }

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold text-terminal-accent">{t("Plugin Gallery")}</div>
          <div className="text-[11px] text-terminal-muted">
            {t("{count} plugins", { count: plugins?.length || 0 })}{isFetching ? ` · ${t("Loading...")}` : ""}
          </div>
        </div>
        <TerminalInput
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder={t("Search plugins...")}
          className="max-w-xs"
        />
      </div>

      {loadError ? (
        <div role="alert" className="text-xs text-terminal-neg">
          {loadError instanceof Error ? loadError.message : t("Failed to load plugins")}
        </div>
      ) : null}
      {actionError ? (
        <div role="alert" className="text-xs text-terminal-neg">
          {actionError}
        </div>
      ) : null}

      {isLoading ? (
        <div className="py-8 text-center text-xs text-terminal-muted">{t("Loading...")}</div>
      ) : filtered.length === 0 ? (
        <TerminalPanel title={t("No Plugins")}>
          <div className="py-8 text-center text-xs text-terminal-muted">
            {!plugins?.length ? t("No plugins installed") : t("No plugins match your search")}
          </div>
        </TerminalPanel>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((plugin) => (
            <div
              key={plugin.id}
              className={`cursor-pointer rounded-sm border p-3 transition-colors ${
                selectedPlugin?.id === plugin.id
                  ? "border-terminal-accent bg-terminal-accent/5"
                  : "border-terminal-border hover:border-terminal-accent/50"
              }`}
              onClick={() => setSelectedId(plugin.id)}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-semibold text-sm text-terminal-text">{plugin.name}</div>
                  <div className="text-[11px] text-terminal-muted">v{plugin.version}</div>
                </div>
                <TerminalBadge
                  variant={plugin.enabled ? "success" : "neutral"}
                  dot
                >
                  {plugin.enabled ? t("ENABLED") : t("DISABLED")}
                </TerminalBadge>
              </div>
              <div className="mt-2 text-[11px] text-terminal-text">{truncate(t(plugin.description), 120)}</div>
              <div className="mt-1 text-[10px] text-terminal-muted">{t("by {author}", { author: plugin.author })}</div>
              <div className="mt-2 flex items-center gap-1.5">
                <TerminalButton
                  variant={plugin.enabled ? "default" : "accent"}
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleMutation.mutate({ id: plugin.id, enabled: !plugin.enabled });
                  }}
                  loading={toggling(plugin.id)}
                >
                  {plugin.enabled ? t("Disable") : t("Enable")}
                </TerminalButton>
                <TerminalButton
                  variant="default"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    void reloadMutation.mutate(plugin.id);
                  }}
                  loading={reloading(plugin.id)}
                >
                  {t("Reload")}
                </TerminalButton>
              </div>
            </div>
          ))}
        </div>
      )}

      <TerminalModal
        open={Boolean(selectedPlugin)}
        onClose={() => setSelectedId(null)}
        title={selectedPlugin?.name || ""}
        subtitle={`v${selectedPlugin?.version || ""}`}
      >
        {selectedPlugin && (
          <div className="space-y-4">
            <div>
              <div className="mb-1 text-xs font-semibold text-terminal-accent">{t("Description")}</div>
              <div className="text-xs text-terminal-text">{t(selectedPlugin.description)}</div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-terminal-muted">{t("Author")}</div>
                <div className="text-terminal-text">{selectedPlugin.author}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("Version")}</div>
                <div className="text-terminal-text">{selectedPlugin.version}</div>
              </div>
              <div>
                <div className="text-terminal-muted">ID</div>
                <div className="font-mono text-terminal-text">{selectedPlugin.id}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("Entry Point")}</div>
                <div className="break-all font-mono text-terminal-text">{selectedPlugin.entry_point}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("Status")}</div>
                <TerminalBadge variant={selectedPlugin.enabled ? "success" : "neutral"} dot>
                  {selectedPlugin.enabled ? t("ENABLED") : t("DISABLED")}
                </TerminalBadge>
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-terminal-accent">{t("Required Permissions")}</div>
              <div className="flex flex-wrap gap-1">
                {selectedPlugin.required_permissions.length > 0 ? (
                  selectedPlugin.required_permissions.map((perm) => (
                    <TerminalBadge key={perm} variant="accent">
                      {t(`${perm}@@permission`)}
                    </TerminalBadge>
                  ))
                ) : (
                  <span className="text-[11px] text-terminal-muted">{t("No permissions required")}</span>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <TerminalButton
                variant={selectedPlugin.enabled ? "default" : "accent"}
                onClick={() => {
                  void toggleMutation.mutate({ id: selectedPlugin.id, enabled: !selectedPlugin.enabled });
                }}
                loading={toggling(selectedPlugin.id)}
              >
                {selectedPlugin.enabled ? t("Disable") : t("Enable")}
              </TerminalButton>
              <TerminalButton
                variant="default"
                onClick={() => {
                  void reloadMutation.mutate(selectedPlugin.id);
                }}
                loading={reloading(selectedPlugin.id)}
              >
                {t("Reload")}
              </TerminalButton>
            </div>
          </div>
        )}
      </TerminalModal>
    </div>
  );
}