"use server";

import { safeAction } from "@/lib/safe-action";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { approvals, taskCompletions, tasks } from "@/lib/db/schema";
import { getAuthContext, requirePermission, type AuthContext } from "@/lib/auth/context";
import { notify, recordActivity, recordAudit } from "@/lib/services/records";
import { now } from "@/lib/utils";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/** A reviewer cannot review work they did or handed out to themselves. */
function assertNotOwnWork(ctx: AuthContext, task: { assigneeId: string | null }, completion: { completedById: string }) {
  if (ctx.person.id === task.assigneeId || ctx.person.id === completion.completedById) {
    throw new Error("Someone else has to review your own work.");
  }
}

async function decide(ctx: AuthContext, approvalId: string, decision: "accepted" | "returned", comment: string) {
  const [approval] = await db.select().from(approvals).where(eq(approvals.id, approvalId));
  if (!approval || approval.type !== "task_completion") throw new Error("Review not found.");
  if (approval.status !== "pending") throw new Error("This completion is already reviewed.");
  const [completion] = await db.select().from(taskCompletions).where(eq(taskCompletions.id, approval.relatedId));
  if (!completion) throw new Error("Completion record not found.");
  const [task] = await db.select().from(tasks).where(eq(tasks.id, completion.taskId));
  if (!task) throw new Error("Task not found.");
  assertNotOwnWork(ctx, task, completion);
  if (task.status !== "submitted") throw new Error("This task is no longer waiting for review.");

  await db
    .update(approvals)
    .set({ status: decision === "accepted" ? "approved" : "rejected", decision, comment: comment || null, reviewerId: ctx.person.id, decidedAt: now() })
    .where(eq(approvals.id, approval.id));
  if (decision === "accepted") {
    await db
      .update(tasks)
      .set({ status: "completed", completedAt: task.completedAt ?? completion.workCompletedAt ?? completion.submittedAt ?? now(), updatedAt: now() })
      .where(eq(tasks.id, task.id));
  } else {
    await db.update(tasks).set({ status: "in_progress", updatedAt: now() }).where(eq(tasks.id, task.id));
  }
  await recordAudit({
    actorId: ctx.person.id,
    action: `task.completion_${decision}`,
    entityType: "task",
    entityId: task.id,
    previousValue: "submitted",
    newValue: { status: decision === "accepted" ? "completed" : "in_progress", comment },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: `task.completion_${decision}`,
    entityType: "task",
    entityId: task.id,
    summary: `${ctx.person.fullName} ${decision} the completion of ${task.title}.`,
  });
  await notify({
    personId: completion.completedById,
    title: decision === "accepted" ? "Completion accepted" : "Completion returned",
    body: decision === "accepted" ? task.title : `${task.title}: ${comment}`,
    href: `/tasks/${task.id}`,
    kind: "approval",
  });
  return task.id;
}

function refresh(taskId?: string) {
  revalidatePath("/approvals");
  revalidatePath("/tasks");
  revalidatePath("/my-tasks");
  revalidatePath("/projects");
  revalidatePath("/reports");
  if (taskId) revalidatePath(`/tasks/${taskId}`);
}

async function reviewCompletionImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:review");
  const input = z
    .object({ approvalId: z.string().min(1), decision: z.enum(["accepted", "returned"]), comment: z.string().max(1000) })
    .refine((value) => value.decision === "accepted" || value.comment.length >= 3, { message: "Say what needs fixing when you return it.", path: ["comment"] })
    .safeParse({ approvalId: text(form, "approvalId"), decision: text(form, "decision"), comment: text(form, "comment") });
  if (!input.success) throw new Error(input.error.issues[0]?.message ?? "Check the form.");
  refresh(await decide(ctx, input.data.approvalId, input.data.decision, input.data.comment));
}

/** Completions that were already waiting when reviews began can be accepted in one go. Own work is skipped. */
export async function acceptBacklog() {
  const ctx = requirePermission(await getAuthContext(), "task:review");
  const pending = await db.select().from(approvals).where(and(eq(approvals.type, "task_completion"), eq(approvals.status, "pending"), eq(approvals.details, "backfilled")));
  let accepted = 0;
  for (const row of pending) {
    try {
      await decide(ctx, row.id, "accepted", "Accepted with the earlier backlog.");
      accepted += 1;
    } catch {
      // Skipped: it is the reviewer's own work, or it changed since.
    }
  }
  await recordAudit({ actorId: ctx.person.id, action: "task.backlog_accepted", entityType: "approval", entityId: "backlog", newValue: { accepted, skipped: pending.length - accepted } });
  refresh();
  return { accepted, skipped: pending.length - accepted };
}

// Forms get a failure they can show, not a masked exception.
export const reviewCompletion = safeAction(reviewCompletionImpl);
