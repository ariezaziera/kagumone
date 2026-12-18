"use server";

import { safeAction } from "@/lib/safe-action";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { people, projectHistory, projectMembers, projectPhases, projects, tasks } from "@/lib/db/schema";
import { getAuthContext, hasPermission, type AuthContext } from "@/lib/auth/context";
import { PHASE_STATUSES, PROJECT_TEMPLATES_KEY, parseTemplates } from "@/lib/project-rules";
import { notify, recordActivity, recordAudit } from "@/lib/services/records";
import { writeSetting } from "@/lib/services/kpi";
import { newId, now } from "@/lib/utils";

function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  return parsed.data;
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

async function signedIn(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  if (ctx.person.mustChangePassword) throw new Error("Set a new password before continuing.");
  return ctx;
}

/** The project owner (PIC) or anyone who can assign work may shape a project's phases. */
async function phaseContext(phaseId: string) {
  const ctx = await signedIn();
  const [phase] = await db.select().from(projectPhases).where(eq(projectPhases.id, phaseId));
  if (!phase) throw new Error("Phase not found.");
  const [project] = await db.select().from(projects).where(eq(projects.id, phase.projectId));
  if (!project) throw new Error("Project not found.");
  assertCanManage(ctx, project.ownerId);
  return { ctx, phase, project };
}

function assertCanManage(ctx: AuthContext, ownerId: string) {
  if (ctx.person.id !== ownerId && !hasPermission(ctx, "task:assign")) {
    throw new Error("Only the project owner or someone who can assign work can change phases.");
  }
}

async function log(ctx: AuthContext, projectId: string, field: string, previous: string | null, next: string | null, summary: string) {
  await db.insert(projectHistory).values({ id: newId(), projectId, actorId: ctx.person.id, field, previousValue: previous, newValue: next, createdAt: now() });
  await recordActivity({ actorId: ctx.person.id, action: "project.phase_changed", entityType: "project", entityId: projectId, summary });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
}

async function addPhaseImpl(form: FormData) {
  const ctx = await signedIn();
  const input = check(z.object({ projectId: z.string().min(1), name: z.string().min(2, "Name the phase.").max(80) }), { projectId: text(form, "projectId"), name: text(form, "name") });
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId));
  if (!project) throw new Error("Project not found.");
  assertCanManage(ctx, project.ownerId);
  const existing = await db.select().from(projectPhases).where(eq(projectPhases.projectId, project.id));
  await db.insert(projectPhases).values({ id: newId(), projectId: project.id, name: input.name, sortOrder: Math.max(-1, ...existing.map((row) => row.sortOrder)) + 1, status: "planned" });
  await log(ctx, project.id, "phase_added", null, input.name, `${ctx.person.fullName} added phase ${input.name} to ${project.name}`);
}

async function renamePhaseImpl(form: FormData) {
  const input = check(z.object({ phaseId: z.string().min(1), name: z.string().min(2, "Name the phase.").max(80) }), { phaseId: text(form, "phaseId"), name: text(form, "name") });
  const { ctx, phase, project } = await phaseContext(input.phaseId);
  await db.update(projectPhases).set({ name: input.name }).where(eq(projectPhases.id, phase.id));
  await log(ctx, project.id, "phase_renamed", phase.name, input.name, `${ctx.person.fullName} renamed a phase on ${project.name}`);
}

async function removePhaseImpl(form: FormData) {
  const { ctx, phase, project } = await phaseContext(text(form, "phaseId"));
  await db.update(tasks).set({ phaseId: null }).where(eq(tasks.phaseId, phase.id));
  await db.delete(projectPhases).where(eq(projectPhases.id, phase.id));
  await recordAudit({ actorId: ctx.person.id, action: "project.phase_removed", entityType: "project", entityId: project.id, previousValue: phase.name });
  await log(ctx, project.id, "phase_removed", phase.name, null, `${ctx.person.fullName} removed phase ${phase.name} from ${project.name}`);
}

async function movePhaseImpl(form: FormData) {
  const direction = text(form, "direction") === "up" ? -1 : 1;
  const { ctx, phase, project } = await phaseContext(text(form, "phaseId"));
  const all = (await db.select().from(projectPhases).where(eq(projectPhases.projectId, project.id))).sort((a, b) => a.sortOrder - b.sortOrder);
  const index = all.findIndex((row) => row.id === phase.id);
  const swap = all[index + direction];
  if (!swap) return;
  all[index] = swap;
  all[index + direction] = phase;
  for (const [order, row] of all.entries()) {
    if (row.sortOrder !== order) await db.update(projectPhases).set({ sortOrder: order }).where(eq(projectPhases.id, row.id));
  }
  await log(ctx, project.id, "phase_moved", phase.name, direction < 0 ? "earlier" : "later", `${ctx.person.fullName} reordered phases on ${project.name}`);
}

async function setPhaseStatusImpl(form: FormData) {
  const input = check(z.object({ phaseId: z.string().min(1), status: z.enum(PHASE_STATUSES) }), { phaseId: text(form, "phaseId"), status: text(form, "status") });
  const { ctx, phase, project } = await phaseContext(input.phaseId);
  if (phase.status === input.status) return;
  await db.update(projectPhases).set({ status: input.status }).where(eq(projectPhases.id, phase.id));
  await recordAudit({ actorId: ctx.person.id, action: "project.phase_status", entityType: "project_phase", entityId: phase.id, previousValue: phase.status, newValue: input.status });
  await log(ctx, project.id, `phase:${phase.name}`, phase.status, input.status, `${ctx.person.fullName} set phase ${phase.name} to ${input.status}`);
}

async function setTaskPhaseImpl(form: FormData) {
  const ctx = await signedIn();
  const taskId = text(form, "taskId");
  const phaseId = text(form, "phaseId");
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  if (!task || !task.projectId) throw new Error("Task is not on a project.");
  const [project] = await db.select().from(projects).where(eq(projects.id, task.projectId));
  if (!project) throw new Error("Project not found.");
  const allowed = ctx.person.id === project.ownerId || ctx.person.id === task.assigneeId || ctx.person.id === task.creatorId || hasPermission(ctx, "task:assign");
  if (!allowed) throw new Error("You cannot change this task.");
  if (phaseId) {
    const [phase] = await db.select().from(projectPhases).where(and(eq(projectPhases.id, phaseId), eq(projectPhases.projectId, project.id)));
    if (!phase) throw new Error("That phase is not on this project.");
  }
  await db.update(tasks).set({ phaseId: phaseId || null, updatedAt: now() }).where(eq(tasks.id, task.id));
  revalidatePath(`/projects/${project.id}`);
}

/** Management sets the phase lists a new project can start from. */
async function saveProjectTemplatesImpl(form: FormData) {
  const ctx = await signedIn();
  if (!hasPermission(ctx, "task:assign")) throw new Error("Only people who can assign work can change phase templates.");
  const templates = parseTemplates(String(form.get("templates") ?? ""));
  if (templates.length === 0) throw new Error("Write at least one template, like: Web project: Plan, Build, Launch");
  await writeSetting(PROJECT_TEMPLATES_KEY, JSON.stringify(templates), now(), newId());
  await recordAudit({ actorId: ctx.person.id, action: "project.templates_changed", entityType: "setting", entityId: "project.phase_templates", newValue: templates });
  revalidatePath("/projects");
}

/** Changes the person in charge of a project. The previous PIC stays on as an ordinary member. */
async function changeProjectOwnerImpl(form: FormData) {
  const ctx = await signedIn();
  if (!hasPermission(ctx, "task:assign")) throw new Error("Only people who can assign work can change the person in charge.");
  const input = check(z.object({ projectId: z.string().min(1), ownerId: z.string().min(1, "Choose a person.") }), { projectId: text(form, "projectId"), ownerId: text(form, "ownerId") });
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId));
  if (!project) throw new Error("Project not found.");
  if (project.ownerId === input.ownerId) throw new Error("That person is already in charge.");
  const [next] = await db.select().from(people).where(eq(people.id, input.ownerId));
  if (!next || next.organizationalStatus !== "active") throw new Error("Choose an active person.");
  const [previous] = await db.select().from(people).where(eq(people.id, project.ownerId));

  await db.update(projects).set({ ownerId: next.id, updatedAt: now() }).where(eq(projects.id, project.id));
  const members = await db.select().from(projectMembers).where(eq(projectMembers.projectId, project.id));
  for (const member of members.filter((row) => row.personId === project.ownerId && row.roleLabel === "owner")) {
    await db.update(projectMembers).set({ roleLabel: null }).where(eq(projectMembers.id, member.id));
  }
  const existing = members.filter((row) => row.personId === next.id);
  if (existing.length > 0) {
    await db.update(projectMembers).set({ roleLabel: "owner" }).where(eq(projectMembers.id, existing[0].id));
  } else {
    await db.insert(projectMembers).values({ id: newId(), projectId: project.id, personId: next.id, roleLabel: "owner", createdAt: now() });
  }
  await recordAudit({ actorId: ctx.person.id, action: "project.owner_changed", entityType: "project", entityId: project.id, previousValue: { ownerId: project.ownerId }, newValue: { ownerId: next.id } });
  await log(ctx, project.id, "owner", previous?.fullName ?? project.ownerId, next.fullName, `${ctx.person.fullName} made ${next.fullName} in charge of ${project.name}`);
  await notify({ personId: next.id, title: "You are in charge of a project", body: project.name, href: `/projects/${project.id}`, kind: "project" });
  if (previous && previous.id !== ctx.person.id && previous.id !== next.id) {
    await notify({ personId: previous.id, title: "Project handed to someone else", body: `${project.name} is now led by ${next.fullName}.`, href: `/projects/${project.id}`, kind: "project" });
  }
}

// Forms get a failure they can show, not a masked exception.
export const addPhase = safeAction(addPhaseImpl);
export const changeProjectOwner = safeAction(changeProjectOwnerImpl);
export const movePhase = safeAction(movePhaseImpl);
export const removePhase = safeAction(removePhaseImpl);
export const renamePhase = safeAction(renamePhaseImpl);
export const saveProjectTemplates = safeAction(saveProjectTemplatesImpl);
export const setPhaseStatus = safeAction(setPhaseStatusImpl);
export const setTaskPhase = safeAction(setTaskPhaseImpl);
