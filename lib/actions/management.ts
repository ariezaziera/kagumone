"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { approvals, calendarEventPeople, calendarEvents, handovers, issues, people } from "@/lib/db/schema";
import { getAuthContext, hasPermission, requirePermission, type AuthContext } from "@/lib/auth/context";
import { canDecideHandover, latestHandoverApproval, requestHandoverApproval } from "@/lib/services/handover-approval";
import { peopleWith } from "@/lib/services/holders";
import { notify, recordActivity, recordAudit } from "@/lib/services/records";
import { newId, now, readableLabel } from "@/lib/utils";

async function signedIn(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  if (ctx.person.mustChangePassword) throw new Error("Set a new password before continuing.");
  return ctx;
}

function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  return parsed.data;
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function setHandoverApprover(form: FormData) {
  const ctx = await signedIn();
  const input = check(z.object({ handoverId: z.string().min(1), approverId: z.string() }), {
    handoverId: text(form, "handoverId"),
    approverId: text(form, "approverId"),
  });
  const [handover] = await db.select().from(handovers).where(eq(handovers.id, input.handoverId));
  if (!handover) throw new Error("Handover not found.");
  const current = await latestHandoverApproval(handover.id);
  const requesterId = current?.requesterId ?? ctx.person.id;
  const involved = ctx.person.id === requesterId || ctx.person.id === handover.outgoingPersonId;
  if (!involved && !hasPermission(ctx, "handover:approve")) throw new Error("You are not authorized to perform this action.");
  await requestHandoverApproval({
    handoverId: handover.id,
    requesterId,
    outgoingPersonId: handover.outgoingPersonId,
    approverId: input.approverId || null,
    demo: ctx.person.isDemo,
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "handover.approval_requested",
    entityType: "handover",
    entityId: handover.id,
    summary: `${ctx.person.fullName} sent a handover for approval.`,
  });
  revalidatePath("/handover");
  revalidatePath("/approvals");
}

export async function decideHandover(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "handover:approve");
  const input = check(
    z.object({ handoverId: z.string().min(1), decision: z.enum(["approved", "rejected"]), comment: z.string().max(1000) }),
    { handoverId: text(form, "handoverId"), decision: text(form, "decision"), comment: text(form, "comment") },
  );
  const [handover] = await db.select().from(handovers).where(eq(handovers.id, input.handoverId));
  const approval = handover ? await latestHandoverApproval(handover.id) : null;
  if (!handover || !approval) throw new Error("Handover approval not found.");
  if (approval.status !== "pending") throw new Error("This handover is already decided.");
  const allowed = canDecideHandover({
    personId: ctx.person.id,
    holdsPermission: true,
    requesterId: approval.requesterId,
    outgoingPersonId: handover.outgoingPersonId,
    reviewerId: approval.reviewerId,
  });
  if (!allowed) throw new Error("Someone else has to decide this handover.");
  await db
    .update(approvals)
    .set({ status: input.decision, decision: input.decision, comment: input.comment, reviewerId: ctx.person.id, decidedAt: now() })
    .where(eq(approvals.id, approval.id));
  await db.update(handovers).set({ status: input.decision, updatedAt: now() }).where(eq(handovers.id, handover.id));
  await recordAudit({
    actorId: ctx.person.id,
    action: `handover.${input.decision}`,
    entityType: "handover",
    entityId: handover.id,
    previousValue: handover.status,
    newValue: { status: input.decision, comment: input.comment },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: `handover.${input.decision}`,
    entityType: "handover",
    entityId: handover.id,
    summary: `${ctx.person.fullName} ${input.decision} a handover.`,
  });
  await notify({
    personId: approval.requesterId,
    title: `Handover ${input.decision}`,
    body: input.comment || `Your handover was ${input.decision}.`,
    href: "/handover",
    kind: "handover",
  });
  revalidatePath("/handover");
  revalidatePath("/approvals");
}

/**
 * An anonymous issue keeps no name anywhere the app can read: not on the row,
 * not in activity, not in the audit trace, and not in the notification.
 */
export async function submitIssue(form: FormData) {
  const ctx = await signedIn();
  const input = check(
    z.object({
      title: z.string().min(3, "Give the issue a short title.").max(140),
      body: z.string().min(5, "Describe what happened.").max(4000),
      identity: z.enum(["anonymous", "named"]),
    }),
    { title: text(form, "title"), body: text(form, "body"), identity: text(form, "identity") },
  );
  const anonymous = input.identity === "anonymous";
  const id = newId();
  await db.insert(issues).values({
    id,
    reporterId: anonymous ? null : ctx.person.id,
    title: input.title,
    body: input.body,
    status: "new",
    isDemo: ctx.person.isDemo,
    createdAt: now(),
    updatedAt: now(),
  });
  await recordActivity({
    actorId: anonymous ? null : ctx.person.id,
    action: "issue.submitted",
    entityType: "issue",
    entityId: id,
    summary: anonymous ? "An anonymous issue was submitted." : `${ctx.person.fullName} submitted an issue.`,
  });
  for (const person of await peopleWith("issue:manage", ctx.person.isDemo)) {
    if (person.id === ctx.person.id) continue;
    await notify({ personId: person.id, title: "New issue", body: input.title, href: "/issues", kind: "issue" });
  }
  revalidatePath("/issues");
}

export async function updateIssue(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "issue:manage");
  const input = check(
    z.object({ id: z.string().min(1), status: z.enum(["new", "in_progress", "resolved"]), response: z.string().max(2000) }),
    { id: text(form, "id"), status: text(form, "status"), response: text(form, "response") },
  );
  const [issue] = await db.select().from(issues).where(eq(issues.id, input.id));
  if (!issue || issue.isDemo !== ctx.person.isDemo) throw new Error("Issue not found.");
  await db
    .update(issues)
    .set({ status: input.status, response: input.response || null, handledById: ctx.person.id, updatedAt: now() })
    .where(eq(issues.id, issue.id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "issue.updated",
    entityType: "issue",
    entityId: issue.id,
    previousValue: { status: issue.status, response: issue.response },
    newValue: { status: input.status, response: input.response },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "issue.updated",
    entityType: "issue",
    entityId: issue.id,
    summary: `${ctx.person.fullName} marked an issue ${readableLabel(input.status)}.`,
  });
  if (issue.reporterId && issue.reporterId !== ctx.person.id) {
    await notify({
      personId: issue.reporterId,
      title: "Your issue was updated",
      body: input.response || `Status: ${readableLabel(input.status)}.`,
      href: "/issues",
      kind: "issue",
    });
  }
  revalidatePath("/issues");
}

export async function createEvent(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "event:manage");
  const input = check(
    z.object({
      title: z.string().min(2, "Give it a title.").max(140),
      kind: z.enum(["meeting", "event"]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
      startTime: z.string().regex(/^\d{2}:\d{2}$/, "Choose a start time."),
      endTime: z.string().regex(/^\d{2}:\d{2}$/, "Choose an end time."),
      notes: z.string().max(2000),
      invitees: z.array(z.string().min(1)),
    }),
    {
      title: text(form, "title"),
      kind: text(form, "kind"),
      date: text(form, "date"),
      startTime: text(form, "startTime"),
      endTime: text(form, "endTime"),
      notes: text(form, "notes"),
      invitees: form.getAll("invitees").map(String),
    },
  );
  const startAt = new Date(`${input.date}T${input.startTime}:00+08:00`);
  const endAt = new Date(`${input.date}T${input.endTime}:00+08:00`);
  if (endAt <= startAt) throw new Error("The end must be after the start.");
  const invited = input.invitees.length
    ? await db
        .select({ id: people.id })
        .from(people)
        .where(and(inArray(people.id, input.invitees), eq(people.organizationalStatus, "active"), eq(people.isDemo, ctx.person.isDemo)))
    : [];
  if (invited.length !== new Set(input.invitees).size) throw new Error("One of the people chosen is no longer active.");
  const id = newId();
  await db.insert(calendarEvents).values({
    id,
    title: input.title,
    kind: input.kind,
    startAt,
    endAt,
    notes: input.notes || null,
    ownerId: ctx.person.id,
    createdAt: now(),
  });
  if (invited.length) {
    await db.insert(calendarEventPeople).values(invited.map((person) => ({ id: newId(), eventId: id, personId: person.id })));
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "event.created",
    entityType: "calendar_event",
    entityId: id,
    summary: `${ctx.person.fullName} scheduled ${input.kind === "meeting" ? "a meeting" : "an event"}.`,
  });
  const targets = invited.length
    ? invited.map((person) => person.id)
    : (await db.select({ id: people.id }).from(people).where(and(eq(people.organizationalStatus, "active"), eq(people.isDemo, ctx.person.isDemo)))).map((person) => person.id);
  for (const personId of targets) {
    if (personId === ctx.person.id) continue;
    await notify({
      personId,
      title: input.kind === "meeting" ? "Meeting invitation" : "New event",
      body: `${input.title} · ${input.date} ${input.startTime}`,
      href: `/calendar?view=day&date=${input.date}`,
      kind: "event",
    });
  }
  revalidatePath("/calendar");
}

export async function deleteEvent(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "event:manage");
  const id = text(form, "id");
  const [event] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, id));
  if (!event) throw new Error("That event is no longer there.");
  await db.delete(calendarEventPeople).where(eq(calendarEventPeople.eventId, id));
  await db.delete(calendarEvents).where(eq(calendarEvents.id, id));
  await recordAudit({ actorId: ctx.person.id, action: "event.deleted", entityType: "calendar_event", entityId: id, previousValue: { title: event.title, startAt: event.startAt } });
  await recordActivity({ actorId: ctx.person.id, action: "event.deleted", entityType: "calendar_event", entityId: id, summary: `${ctx.person.fullName} removed an event from the calendar.` });
  revalidatePath("/calendar");
}
