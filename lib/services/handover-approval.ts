import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { approvals, handovers } from "@/lib/db/schema";
import { peopleWith } from "@/lib/services/holders";
import { notify } from "@/lib/services/records";
import { newId, now } from "@/lib/utils";

export async function latestHandoverApproval(handoverId: string) {
  const [row] = await db
    .select()
    .from(approvals)
    .where(and(eq(approvals.type, "handover"), eq(approvals.relatedId, handoverId)))
    .orderBy(desc(approvals.createdAt))
    .limit(1);
  return row ?? null;
}

/** The person handing over, and whoever asked, cannot approve it themselves. */
export function canDecideHandover(input: {
  personId: string;
  holdsPermission: boolean;
  requesterId: string;
  outgoingPersonId: string;
  reviewerId: string | null;
}) {
  if (!input.holdsPermission) return false;
  if (input.personId === input.requesterId || input.personId === input.outgoingPersonId) return false;
  return !input.reviewerId || input.reviewerId === input.personId;
}

/** Opens the approval, or moves a waiting one to another approver. */
export async function requestHandoverApproval(input: {
  handoverId: string;
  requesterId: string;
  outgoingPersonId: string;
  approverId: string | null;
  demo: boolean;
}) {
  const current = await latestHandoverApproval(input.handoverId);
  if (current?.status === "approved") throw new Error("This handover is already approved.");
  const eligible = (await peopleWith("handover:approve", input.demo)).filter(
    (person) => person.id !== input.requesterId && person.id !== input.outgoingPersonId,
  );
  if (input.approverId && !eligible.some((person) => person.id === input.approverId)) {
    throw new Error("That person cannot approve this handover.");
  }
  if (current?.status === "pending") {
    await db.update(approvals).set({ reviewerId: input.approverId }).where(eq(approvals.id, current.id));
  } else {
    await db.insert(approvals).values({
      id: newId(),
      type: "handover",
      relatedType: "handover",
      relatedId: input.handoverId,
      requesterId: input.requesterId,
      reviewerId: input.approverId,
      status: "pending",
      createdAt: now(),
    });
  }
  await db.update(handovers).set({ status: "pending_approval", updatedAt: now() }).where(eq(handovers.id, input.handoverId));
  const targets = input.approverId ? [input.approverId] : eligible.map((person) => person.id);
  for (const personId of targets) {
    await notify({ personId, title: "Handover waiting for approval", body: "A handover needs your decision.", href: "/handover", kind: "handover" });
  }
}
