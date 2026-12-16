import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, contentQc, contents, kpiPeriods, taskCompletions, taskExtensions, tasks } from "@/lib/db/schema";
import type { Range } from "@/lib/performance-rules";
import { recordAudit } from "@/lib/services/records";

/** One read of every table the performance facts use, so a list of people costs the same as one person. */
export async function loadPerformanceData() {
  const [taskRows, completions, contentRows, qc, extensions] = await Promise.all([
    db.select().from(tasks),
    db.select().from(taskCompletions),
    db.select().from(contents),
    db.select().from(contentQc),
    db.select().from(taskExtensions),
  ]);
  return { tasks: taskRows, completions, contents: contentRows, qc, extensions };
}

export async function listPeriods() {
  return db.select().from(kpiPeriods).orderBy(desc(kpiPeriods.startAt));
}

/** "all" means no date limit. With no choice, the period that contains today, else all time. */
export function resolvePeriod(requested: string | undefined, periods: { id: string; startAt: Date; endAt: Date }[], now = new Date()) {
  const chosen = requested === "all" ? null : periods.find((item) => item.id === requested) ?? (requested ? null : periods.find((item) => item.startAt <= now && item.endAt >= now)) ?? null;
  const range: Range = chosen ? { start: chosen.startAt, end: chosen.endAt } : { start: null, end: null };
  return { periodId: chosen?.id ?? "all", range };
}

/** Looking at someone else's performance leaves a trace. The same viewer is logged once per ten minutes. */
export async function recordPerformanceView(actorId: string, personId: string) {
  const recent = await db.select().from(auditLogs).where(eq(auditLogs.entityId, personId)).orderBy(desc(auditLogs.createdAt)).limit(50);
  const cutoff = Date.now() - 10 * 60 * 1000;
  if (recent.some((row) => row.action === "performance.viewed" && row.actorId === actorId && new Date(row.createdAt).getTime() > cutoff)) return;
  await recordAudit({ actorId, action: "performance.viewed", entityType: "person", entityId: personId });
}
