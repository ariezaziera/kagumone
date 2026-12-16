import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { people, reportingRelationships } from "@/lib/db/schema";
import { wouldCreateCycle } from "@/lib/org-rules";

export async function assertMaxThreeSuperiors(personId: string, addingSuperiorId: string) {
  const active = await db.query.reportingRelationships.findMany({
    where: and(eq(reportingRelationships.personId, personId), eq(reportingRelationships.status, "active")),
  });
  const already = active.some((r) => r.superiorId === addingSuperiorId);
  if (!already && active.length >= 3) {
    throw new Error("A person may have a maximum of three reporting superiors.");
  }
}

/** Everything that must hold before a reporting link is added. Throws a readable message when it does not. */
export async function assertCanAddReporting(actorId: string, personId: string, superiorId: string) {
  if (personId === superiorId) throw new Error("A person cannot report to themselves.");
  if (actorId === personId) throw new Error("You cannot change who you report to. Someone else has to do it.");
  const both = await db.select({ id: people.id, status: people.organizationalStatus }).from(people);
  const byId = new Map(both.map((row) => [row.id, row.status]));
  for (const id of [personId, superiorId]) {
    if (!byId.has(id) || byId.get(id) === "deleted") throw new Error("That person is not in the directory.");
  }
  const active = await db.select().from(reportingRelationships).where(eq(reportingRelationships.status, "active"));
  if (active.some((row) => row.personId === personId && row.superiorId === superiorId)) {
    throw new Error("This person already reports to them.");
  }
  if (wouldCreateCycle(active, personId, superiorId)) {
    throw new Error("That would make a loop: they already report up to this person.");
  }
  await assertMaxThreeSuperiors(personId, superiorId);
}

export function cannotDeleteSelf(actorPersonId: string, targetPersonId: string) {
  if (actorPersonId === targetPersonId) {
    throw new Error("Users cannot delete themselves from the organization.");
  }
}

export function deriveEquipmentStatus(input: {
  openLoan: boolean;
  expectedReturnAt?: Date | null;
  maintenanceOpen: boolean;
  condition: string;
  now?: Date;
}) {
  if (input.maintenanceOpen) return "maintenance";
  if (input.condition === "missing") return "missing";
  if (input.condition === "damaged") return "damaged";
  if (input.openLoan) {
    const current = input.now ?? new Date();
    if (input.expectedReturnAt && input.expectedReturnAt.getTime() < current.getTime()) return "late";
    return "borrowed";
  }
  return "available";
}
