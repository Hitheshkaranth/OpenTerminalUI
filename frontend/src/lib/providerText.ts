type Translate = (text: string, vars?: Record<string, string | number>) => string;

/**
 * Provider health errors come from a small fixed set of server messages.
 * Translate the known ones (and the "{name} probe …" patterns); anything else,
 * such as raw HTTP errors, is shown as sent.
 */
export function localizeProviderError(message: string | null | undefined, t: Translate): string {
  const text = String(message ?? "");
  const timedOut = /^(.+) probe timed out \((\w+)\)$/.exec(text);
  if (timedOut) return t("{name} probe timed out ({duration})", { name: timedOut[1], duration: timedOut[2] });
  const failed = /^(.+) probe failed \(([\w.]+)\)$/.exec(text);
  if (failed) return t("{name} probe failed ({error})", { name: failed[1], error: failed[2] });
  return t(text);
}

/** Capability names ("unlocks") come from the server's fixed provider catalog. */
export function localizeUnlocks(unlocks: readonly string[], t: Translate, separator: string): string {
  return unlocks.map((item) => t(item)).join(separator);
}
