import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { settings } from "@/lib/db/schema";
import { KPI_CATEGORIES_KEY, KPI_THRESHOLDS_KEY, parseThresholds } from "@/lib/kpi-rules";

/** Categories and colour thresholds are set by management in /kpi, stored in settings. */
export async function loadKpiConfig() {
  const rows = await db.select().from(settings);
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  let categories: string[] = [];
  try {
    const parsed = JSON.parse(byKey.get(KPI_CATEGORIES_KEY) ?? "[]");
    if (Array.isArray(parsed)) categories = parsed.filter((item): item is string => typeof item === "string");
  } catch {
    categories = [];
  }
  return { categories, thresholds: parseThresholds(byKey.get(KPI_THRESHOLDS_KEY)) };
}

export async function writeSetting(key: string, value: string, now: Date, newId: string) {
  const existing = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  if (existing) await db.update(settings).set({ value, updatedAt: now }).where(eq(settings.key, key));
  else await db.insert(settings).values({ id: newId, key, value, updatedAt: now });
}
