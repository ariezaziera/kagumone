"use server";

import { safeAction } from "@/lib/safe-action";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { people, performanceNotes } from "@/lib/db/schema";
import { getAuthContext, requirePermission } from "@/lib/auth/context";
import { recordAudit } from "@/lib/services/records";
import { newId, now } from "@/lib/utils";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/**
 * A note is management's own words about a person, kept apart from the counts.
 * It is not written to the activity feed, which everyone can read, and the person it is about cannot open it.
 */
async function addPerformanceNoteImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "reports:view");
  const parsed = z
    .object({ personId: z.string().min(1), periodId: z.string().optional(), body: z.string().min(3, "Write a note.").max(2000) })
    .safeParse({ personId: text(form, "personId"), periodId: text(form, "periodId") || undefined, body: text(form, "body") });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  const input = parsed.data;
  if (input.personId === ctx.person.id) throw new Error("A note about yourself has to be written by someone else.");
  const [person] = await db.select({ id: people.id }).from(people).where(eq(people.id, input.personId));
  if (!person) throw new Error("Person not found.");
  const id = newId();
  await db.insert(performanceNotes).values({
    id,
    personId: input.personId,
    authorId: ctx.person.id,
    periodId: input.periodId && input.periodId !== "all" ? input.periodId : null,
    body: input.body,
    createdAt: now(),
  });
  await recordAudit({ actorId: ctx.person.id, action: "performance.note_added", entityType: "person", entityId: input.personId, newValue: { noteId: id, length: input.body.length } });
  revalidatePath(`/team/${input.personId}/performance`);
}

async function deletePerformanceNoteImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "reports:view");
  const noteId = text(form, "noteId");
  const [note] = await db.select().from(performanceNotes).where(eq(performanceNotes.id, noteId));
  if (!note) throw new Error("Note not found.");
  if (note.authorId !== ctx.person.id) throw new Error("Only the author can delete a note.");
  await db.delete(performanceNotes).where(eq(performanceNotes.id, noteId));
  await recordAudit({ actorId: ctx.person.id, action: "performance.note_deleted", entityType: "person", entityId: note.personId, previousValue: { noteId } });
  revalidatePath(`/team/${note.personId}/performance`);
}

// Forms get a failure they can show, not a masked exception.
export const addPerformanceNote = safeAction(addPerformanceNoteImpl);
export const deletePerformanceNote = safeAction(deletePerformanceNoteImpl);
