// Pure KPI rules. No database access, so they can be tested alone.

export const KPI_CATEGORIES_KEY = "kpi.categories";
export const KPI_THRESHOLDS_KEY = "kpi.thresholds";

export type KpiThresholds = { onTrack: number; close: number };
export const DEFAULT_KPI_THRESHOLDS: KpiThresholds = { onTrack: 100, close: 70 };

export type KpiStatus = "on_track" | "close" | "behind" | "none";

/** Actual ÷ target as a whole percent. Arithmetic only: no weighting and no judgment. */
export function kpiPercent(target: number, actual: number | null | undefined): number | null {
  if (actual === null || actual === undefined || target <= 0) return null;
  return Math.round((actual / target) * 100);
}

export function kpiStatus(percent: number | null, thresholds: KpiThresholds): KpiStatus {
  if (percent === null) return "none";
  if (percent >= thresholds.onTrack) return "on_track";
  if (percent >= thresholds.close) return "close";
  return "behind";
}

export function parseCategories(raw: string): string[] {
  const seen = new Set<string>();
  for (const part of raw.split(/[\n,]/)) {
    const value = part.trim().toLowerCase();
    if (value) seen.add(value.slice(0, 60));
  }
  return [...seen];
}

export function parseThresholds(value: string | undefined): KpiThresholds {
  try {
    const parsed = JSON.parse(value ?? "") as Partial<KpiThresholds>;
    const onTrack = Number(parsed.onTrack);
    const close = Number(parsed.close);
    if (Number.isFinite(onTrack) && Number.isFinite(close) && close > 0 && onTrack > close) return { onTrack, close };
  } catch {
    // fall through to the defaults
  }
  return DEFAULT_KPI_THRESHOLDS;
}


export const KPI_STATUS_LABEL: Record<KpiStatus, string> = { on_track: "On track", close: "Close", behind: "Behind", none: "No actual yet" };
export const KPI_STATUS_TONE: Record<KpiStatus, "success" | "warning" | "error" | "neutral"> = { on_track: "success", close: "warning", behind: "error", none: "neutral" };
