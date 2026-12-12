import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { people, permissions, personRoles, rolePermissions } from "@/lib/db/schema";
import type { Permission } from "@/lib/permissions";

/** Active people who hold a capability, kept inside the demo or the real workspace. */
export async function peopleWith(permission: Permission, demo: boolean) {
  const holders = await db
    .select({ personId: personRoles.personId })
    .from(personRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, personRoles.roleId))
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(eq(permissions.key, permission));
  const ids = [...new Set(holders.map((row) => row.personId))];
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: people.id, fullName: people.fullName })
    .from(people)
    .where(and(inArray(people.id, ids), eq(people.organizationalStatus, "active"), eq(people.isDemo, demo)));
  return rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
}
