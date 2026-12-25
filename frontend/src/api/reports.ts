import { api } from "./base";
import { apiErrorDetail } from "../utils/apiErrorDetail";
import type {
  ScheduledReport,
} from "../types";

/**
 * With responseType "blob", axios also hands error bodies back as a Blob. Read the
 * JSON detail out of it so callers can show the server's message.
 */
export async function blobErrorDetail(error: unknown): Promise<string | null> {
  const data = (error as { response?: { data?: unknown } } | null)?.response?.data;
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      const text = await data.text();
      const parsed = JSON.parse(text) as { detail?: unknown; error?: unknown };
      const detail = parsed.detail ?? parsed.error;
      if (typeof detail === "string" && detail.trim()) return detail.trim();
    } catch {
      return null;
    }
  }
  return apiErrorDetail(error);
}

async function rethrowBlobError(error: unknown, fallback: string): Promise<never> {
  throw new Error((await blobErrorDetail(error)) ?? fallback);
}

const EXPORT_MIME: Record<"csv" | "xlsx" | "pdf", string[]> = {
  csv: ["text/csv", "text/plain"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  pdf: ["application/pdf"],
};

export async function downloadExport(dataType: string, format: "csv" | "xlsx" | "pdf"): Promise<Blob> {
  let data: Blob;
  try {
    ({ data } = await api.get<Blob>(`/export/${encodeURIComponent(dataType)}`, {
      params: { format },
      responseType: "blob",
    }));
  } catch (error) {
    return rethrowBlobError(error, "Export failed");
  }
  // Never save a JSON error body under a .xlsx/.pdf name.
  const type = (data?.type || "").split(";")[0].trim().toLowerCase();
  if (type && !EXPORT_MIME[format].includes(type)) {
    let detail: string | null = null;
    if (type === "application/json") {
      try {
        const parsed = JSON.parse(await data.text()) as { detail?: unknown; error?: unknown };
        const raw = parsed.detail ?? parsed.error;
        detail = typeof raw === "string" ? raw : null;
      } catch {
        detail = null;
      }
    }
    throw new Error(detail ?? `Unexpected ${type} response for ${format} export`);
  }
  return data;
}

export type ScheduledReportsState = { items: ScheduledReport[]; deliveryConfigured: boolean | null };

export async function fetchScheduledReportsState(): Promise<ScheduledReportsState> {
  const { data } = await api.get<{ items: ScheduledReport[]; delivery_configured?: boolean }>("/reports/scheduled");
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    deliveryConfigured: typeof data?.delivery_configured === "boolean" ? data.delivery_configured : null,
  };
}

export async function fetchScheduledReports(): Promise<ScheduledReport[]> {
  try {
    const { data } = await api.get<{ items: ScheduledReport[] }>("/reports/scheduled");
    return Array.isArray(data?.items) ? data.items : [];
  } catch (e) {
    console.error("fetchScheduledReports failed", e);
    return [];
  }
}

export async function createScheduledReport(payload: { report_type: string; frequency: string; email: string; data_type: string }): Promise<ScheduledReport> {
  try {
    const { data } = await api.post<ScheduledReport>("/reports/scheduled", payload);
    return data;
  } catch (error) {
    throw new Error(apiErrorDetail(error) ?? "Failed to save schedule");
  }
}

export async function deleteScheduledReport(configId: string): Promise<void> {
  try {
    await api.delete(`/reports/scheduled/${encodeURIComponent(configId)}`);
  } catch (error) {
    throw new Error(apiErrorDetail(error) ?? "Failed to delete schedule");
  }
}

export async function generateAdvancedReport(type: "stock" | "portfolio" | "backtest", params: Record<string, any> = {}): Promise<Blob> {
  try {
    const { data } = await api.post<Blob>("/reports/generate", { type, params }, { responseType: "blob" });
    return data;
  } catch (error) {
    return rethrowBlobError(error, "Report generation failed");
  }
}

export async function fetchBulkDeals(): Promise<{ data?: Array<Record<string, unknown>>; error?: string }> {
  const { data } = await api.get<{ data?: Array<Record<string, unknown>>; error?: string }>("/reports/bulk-deals");
  return data;
}

export async function fetchEvents(): Promise<Array<{ date: string; ticker: string; event: string }>> {
  const { data } = await api.get<Array<{ date: string; ticker: string; event: string }>>("/reports/events");
  return data;
}

export async function fetchMarketStatus(): Promise<Record<string, unknown>> {
  const { data } = await api.get<Record<string, unknown>>("/reports/market-status");
  return data;
}
