"use server";

import { safeAction } from "@/lib/safe-action";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { kpiActuals, kpiPeriods, kpiTargets } from "@/lib/db/schema";
import { getAuthContext, requirePermission } from "@/lib/auth/context";
import { KPI_CATEGORIES_KEY, KPI_THRESHOLDS_KEY, parseCategories } from "@/lib/kpi-rules";
import { writeSetting } from "@/lib/services/kpi";
import { notify, recordActivity, recordAudit } from "@/lib/services/records";
import { newId, now } from "@/lib/utils";

function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  return parsed.data;
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/** Management records what was actually achieved. It is never calculated from task status. */
async function recordKpiActualImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "kpi:edit");
  const input = check(
    z.object({ targetId: z.string().min(1), actualValue: z.coerce.number().int("Use a whole number.").min(0, "Use zero or more."), evidence: z.string().max(500) }),
    { targetId: text(form, "targetId"), actualValue: text(form, "actualValue"), evidence: text(form, "evidence") },
  );
  const [target] = await db.select().from(kpiTargets).where(eq(kpiTargets.id, input.targetId));
  if (!target) throw new Error("Target not found.");
  const id = newId();
  await db.insert(kpiActuals).values({
    id,
    targetId: target.id,
    actualValue: input.actualValue,
    evidence: input.evidence || null,
    recordedById: ctx.person.id,
    createdAt: now(),
  });
  await recordAudit({
    actorId: ctx.person.id,
    action: "kpi.actual_recorded",
    entityType: "kpi_target",
    entityId: target.id,
    newValue: { actualValue: input.actualValue, evidence: input.evidence },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "kpi.actual_recorded",
    entityType: "kpi_target",
    entityId: target.id,
    summary: `${ctx.person.fullName} recorded a KPI actual.`,
  });
  if (target.personId !== ctx.person.id) {
    await notify({ personId: target.personId, title: "KPI actual recorded", body: "A result was recorded on your KPI.", href: "/kpi", kind: "kpi_changed" });
  }
  revalidatePath("/kpi");
}

async function createKpiPeriodImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "kpi:edit");
  const input = check(
    z.object({ name: z.string().min(2, "Name the period.").max(80), startAt: z.string().min(1, "Choose a start date."), endAt: z.string().min(1, "Choose an end date.") }),
    { name: text(form, "name"), startAt: text(form, "startAt"), endAt: text(form, "endAt") },
  );
  const startAt = new Date(`${input.startAt}T00:00:00`);
  const endAt = new Date(`${input.endAt}T23:59:59`);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) throw new Error("Check the dates.");
  if (endAt <= startAt) throw new Error("The end date must be after the start date.");
  const id = newId();
  await db.insert(kpiPeriods).values({ id, name: input.name, startAt, endAt, createdAt: now() });
  await recordAudit({ actorId: ctx.person.id, action: "kpi.period_created", entityType: "kpi_period", entityId: id, newValue: input });
  revalidatePath("/kpi");
}

async function saveKpiConfigImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "kpi:edit");
  const input = check(
    z
      .object({ onTrack: z.coerce.number().int().min(1).max(1000), close: z.coerce.number().int().min(1).max(1000) })
      .refine((value) => value.onTrack > value.close, "The on-track line must be higher than the close line."),
    { onTrack: text(form, "onTrack"), close: text(form, "close") },
  );
  const categories = parseCategories(String(form.get("categories") ?? ""));
  await writeSetting(KPI_CATEGORIES_KEY, JSON.stringify(categories), now(), newId());
  await writeSetting(KPI_THRESHOLDS_KEY, JSON.stringify(input), now(), newId());
  await recordAudit({
    actorId: ctx.person.id,
    action: "kpi.config_changed",
    entityType: "setting",
    entityId: "kpi",
    newValue: { categories, thresholds: input },
  });
  revalidatePath("/kpi");
}

// Forms get a failure they can show, not a masked exception.
export const createKpiPeriod = safeAction(createKpiPeriodImpl);
export const recordKpiActual = safeAction(recordKpiActualImpl);
export const saveKpiConfig = safeAction(saveKpiConfigImpl);
