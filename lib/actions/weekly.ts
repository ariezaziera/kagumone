"use server";

import { safeAction } from "@/lib/safe-action";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { weeklyReports } from "@/lib/db/schema";
import { getAuthContext, requirePermission, type AuthContext } from "@/lib/auth/context";
import { canReportWeek, parseWeekKey, reportReady } from "@/lib/weekly-rules";
import { notify, recordActivity, recordAudit } from "@/lib/services/records";
import { newId, now } from "@/lib/utils";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

async function signedIn(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  if (ctx.person.mustChangePassword) throw new Error("Set a new password before continuing.");
  if (ctx.person.organizationalStatus !== "active") throw new Error("Only active people can write a weekly report.");
  return ctx;
}

/** Saves the signed-in person's own report for a week, as a draft or as submitted. Edits stay open until it is reviewed. */
async function saveWeeklyReportImpl(form: FormData) {
  const ctx = await signedIn();
  const parsed = z
    .object({
      accomplishments: z.string().max(4000),
      nextPlans: z.string().max(4000),
      blockers: z.string().max(2000),
      notes: z.string().max(2000),
      intent: z.enum(["draft", "submit"]),
    })
    .safeParse({
      accomplishments: text(form, "accomplishments"),
      nextPlans: text(form, "nextPlans"),
      blockers: text(form, "blockers"),
      notes: text(form, "notes"),
      intent: text(form, "intent"),
    });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  const input = parsed.data;
  const weekStart = parseWeekKey(text(form, "week"));
  if (!weekStart) throw new Error("Choose a valid week.");
  if (!canReportWeek(weekStart)) throw new Error("That week has not started yet.");
  if (input.intent === "submit") {
    const missing = reportReady(input);
    if (missing.length > 0) throw new Error(`Before submitting: ${missing.join("; ")}.`);
  }

  const existing = await db.query.weeklyReports.findFirst({
    where: and(eq(weeklyReports.personId, ctx.person.id), eq(weeklyReports.weekStart, weekStart)),
  });
  if (existing?.status === "reviewed") throw new Error("This report was already reviewed, so it can no longer be changed.");

  const submitting = input.intent === "submit";
  const values = {
    accomplishments: input.accomplishments,
    nextPlans: input.nextPlans,
    blockers: input.blockers || null,
    notes: input.notes || null,
    status: submitting ? "submitted" : existing?.status === "submitted" ? "submitted" : "draft",
    submittedAt: submitting ? now() : existing?.submittedAt ?? null,
    updatedAt: now(),
  };
  if (existing) {
    await db.update(weeklyReports).set(values).where(eq(weeklyReports.id, existing.id));
  } else {
    await db.insert(weeklyReports).values({ id: newId(), personId: ctx.person.id, weekStart, createdAt: now(), ...values });
  }
  if (submitting && existing?.status !== "submitted") {
    // The feed says that a report was handed in, never what it says.
    await recordActivity({
      actorId: ctx.person.id,
      action: "weekly_report.submitted",
      entityType: "weekly_report",
      entityId: existing?.id ?? "new",
      summary: `${ctx.person.fullName} submitted a weekly report.`,
    });
  }
  revalidatePath("/weekly");
}

/** Management marks a submitted report as read, with an optional comment back to the author. */
async function reviewWeeklyReportImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "reports:view");
  const parsed = z.object({ reportId: z.string().min(1), comment: z.string().max(1000) }).safeParse({ reportId: text(form, "reportId"), comment: text(form, "comment") });
  if (!parsed.success) throw new Error("Check the form.");
  const [report] = await db.select().from(weeklyReports).where(eq(weeklyReports.id, parsed.data.reportId));
  if (!report) throw new Error("Report not found.");
  if (report.personId === ctx.person.id) throw new Error("Someone else has to review your own report.");
  if (report.status !== "submitted") throw new Error(report.status === "reviewed" ? "This report is already reviewed." : "Only a submitted report can be reviewed.");
  await db
    .update(weeklyReports)
    .set({ status: "reviewed", reviewedById: ctx.person.id, reviewedAt: now(), reviewComment: parsed.data.comment || null, updatedAt: now() })
    .where(eq(weeklyReports.id, report.id));
  await recordAudit({ actorId: ctx.person.id, action: "weekly_report.reviewed", entityType: "weekly_report", entityId: report.id, newValue: { personId: report.personId, hasComment: Boolean(parsed.data.comment) } });
  await notify({
    personId: report.personId,
    title: "Weekly report reviewed",
    body: parsed.data.comment || "Your weekly report was read.",
    href: "/weekly",
    kind: "weekly_report",
  });
  revalidatePath("/weekly");
}

// Forms get a failure they can show, not a masked exception.
export const reviewWeeklyReport = safeAction(reviewWeeklyReportImpl);
export const saveWeeklyReport = safeAction(saveWeeklyReportImpl);
