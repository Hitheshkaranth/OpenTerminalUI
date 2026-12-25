/**
 * Turn an API error into a plain string that is safe to render.
 *
 * FastAPI returns `detail` either as a string or, for request validation
 * errors (422), as an array of `{ loc, msg, type }` objects. Rendering that
 * array directly as a React child throws, so always go through this helper.
 */
type ValidationItem = { loc?: unknown; msg?: unknown };

function formatValidationItem(item: unknown): string {
  if (typeof item === "string") return item;
  if (item && typeof item === "object") {
    const { loc, msg } = item as ValidationItem;
    const message = typeof msg === "string" ? msg : "";
    const field = Array.isArray(loc)
      ? loc.filter((part) => part !== "body" && part !== "query" && part !== "path").map(String).join(".")
      : "";
    if (message) return field ? `${field}: ${message}` : message;
  }
  try {
    return JSON.stringify(item);
  } catch {
    return String(item);
  }
}

export function apiErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const response = (error as { response?: { data?: unknown } }).response;
  const data = response?.data;
  if (data && typeof data === "object") {
    const detail = (data as { detail?: unknown; error?: unknown; message?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail.trim();
    if (Array.isArray(detail) && detail.length) return detail.map(formatValidationItem).join("; ");
    if (detail && typeof detail === "object") {
      const nested = (detail as { message?: unknown; error?: unknown }).message ?? (detail as { error?: unknown }).error;
      if (typeof nested === "string" && nested.trim()) return nested.trim();
    }
    const message = (data as { message?: unknown }).message ?? (data as { error?: unknown }).error;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return null;
}

/** Server detail if present, otherwise the given (already translated) fallback. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  return apiErrorDetail(error) ?? fallback;
}
