"use server";

import { safeAction } from "@/lib/safe-action";
import { and, eq, inArray, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  announcements,
  approvals,
  contents,
  contentQc,
  contentPublications,
  equipment,
  equipmentLoans,
  equipmentPhotos,
  files,
  handovers,
  handoverItems,
  knowledgeArticles,
  knowledgeVersions,
  kpiHistory,
  kpiTargets,
  people,
  personRoles,
  departments,
  personDepartments,
  invitations,
  plannedWork,
  projectHistory,
  projectMembers,
  projectPhases,
  projects,
  reportingRelationships,
  roles,
  settings,
  taskCollaborators,
  taskCompletions,
  completionDeliverables,
  completionPeople,
  taskExtensions,
  tasks,
  employmentHistory,
  user as authUser,
  session,
  account,
} from "@/lib/db/schema";
import { canEditProfile, getAuthContext, requirePermission, hasPermission } from "@/lib/auth/context";
import { recordActivity, recordAudit, notify } from "@/lib/services/records";
import { loadPhaseTemplates } from "@/lib/services/projects";
import { peopleWith } from "@/lib/services/holders";
import { assertCanAddReporting, cannotDeleteSelf, deriveEquipmentStatus } from "@/lib/services/org";
import { inferSkillsFromRecentWork } from "@/lib/services/skills";
import { canTransitionTask, overdueDays, type TaskStatus } from "@/lib/permissions";
import { newId, now, readableLabel } from "@/lib/utils";
import { isPendingSignInEmail, pendingSignInEmail, visibleSignInEmail } from "@/lib/auth/pending-email";
import { createSignupAuth } from "@/lib/auth/signup";
import { temporaryPassword } from "@/lib/auth/temporary-password";
import { storeFile } from "@/lib/integrations/storage";
import { hideDemoWorkspace } from "@/lib/services/demo-scope";
import { setPrimaryDepartment } from "@/lib/services/departments";
import { requestHandoverApproval } from "@/lib/services/handover-approval";
import {
  borrowSchema,
  completionSchema,
  contentSchema,
  extensionSchema,
  inviteSchema,
  handoverSchema,
  profileSchema,
  usernameSchema,
  departmentSchema,
  departmentUpdateSchema,
  roleUpdateSchema,
  plannedWorkSchema,
  projectSchema,
  taskSchema,
} from "@/lib/validation";

function parseDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function revalidateMany(paths: string[]) {
  for (const p of paths) revalidatePath(p);
}

async function createProjectImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:create");
  const parsed = projectSchema.parse({
    name: form.get("name"),
    description: form.get("description") || undefined,
    objective: form.get("objective") || undefined,
    ownerId: form.get("ownerId") || ctx.person.id,
    status: form.get("status") || "planning",
    priority: form.get("priority") || "medium",
    startAt: form.get("startAt") || undefined,
    endAt: form.get("endAt") || undefined,
  });
  const id = newId();
  await db.insert(projects).values({
    id,
    name: parsed.name,
    description: parsed.description,
    objective: parsed.objective,
    ownerId: parsed.ownerId,
    status: parsed.status,
    priority: parsed.priority,
    startAt: parseDate(parsed.startAt),
    endAt: parseDate(parsed.endAt),
    createdAt: now(),
    updatedAt: now(),
  });
  await db.insert(projectMembers).values({
    id: newId(),
    projectId: id,
    personId: parsed.ownerId,
    roleLabel: "owner",
    createdAt: now(),
  });
  const templates = await loadPhaseTemplates();
  const chosen = templates.find((item) => item.name === String(form.get("template") ?? "")) ?? templates[0];
  const defaultPhases = chosen.phases;
  await db.insert(projectPhases).values(
    defaultPhases.map((name, i) => ({
      id: newId(),
      projectId: id,
      name,
      sortOrder: i,
      status: i === 0 ? "active" : "planned",
    })),
  );
  await recordActivity({
    actorId: ctx.person.id,
    action: "project.created",
    entityType: "project",
    entityId: id,
    summary: `${ctx.person.fullName} created project ${parsed.name}`,
  });
  revalidateMany(["/projects", "/dashboard"]);
  return { id };
}

async function updateProjectImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:edit");
  const id = String(form.get("id"));
  const existing = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!existing) throw new Error("Project not found.");
  const name = String(form.get("name") || existing.name);
  const status = String(form.get("status") || existing.status);
  await db
    .update(projects)
    .set({
      name,
      description: String(form.get("description") || existing.description || ""),
      objective: String(form.get("objective") || existing.objective || ""),
      status,
      priority: String(form.get("priority") || existing.priority),
      notes: String(form.get("notes") || existing.notes || ""),
      updatedAt: now(),
    })
    .where(eq(projects.id, id));
  if (status !== existing.status) {
    await db.insert(projectHistory).values({
      id: newId(),
      projectId: id,
      actorId: ctx.person.id,
      field: "status",
      previousValue: existing.status,
      newValue: status,
      createdAt: now(),
    });
    await recordAudit({
      actorId: ctx.person.id,
      action: "project.status_changed",
      entityType: "project",
      entityId: id,
      previousValue: existing.status,
      newValue: status,
    });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "project.updated",
    entityType: "project",
    entityId: id,
    summary: `${ctx.person.fullName} updated project ${name}`,
  });
  revalidateMany(["/projects", `/projects/${id}`]);
}

async function addProjectMemberImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:assign");
  const projectId = String(form.get("projectId"));
  const personId = String(form.get("personId"));
  await db.insert(projectMembers).values({
    id: newId(),
    projectId,
    personId,
    roleLabel: String(form.get("roleLabel") || "member"),
    createdAt: now(),
  });
  await notify({
    personId,
    title: "Added to project",
    body: "You were added to a project.",
    href: `/projects/${projectId}`,
    kind: "project",
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "project.member_added",
    entityType: "project",
    entityId: projectId,
    summary: `${ctx.person.fullName} added a project member`,
  });
  revalidatePath(`/projects/${projectId}`);
}

async function createTaskImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:create");
  const parsed = taskSchema.parse({
    title: form.get("title"),
    description: form.get("description") || undefined,
    purpose: form.get("purpose") || undefined,
    category: form.get("category") || undefined,
    projectId: form.get("projectId") || undefined,
    assigneeId: form.get("assigneeId") || undefined,
    priority: form.get("priority") || "medium",
    officialDeadline: form.get("officialDeadline") || undefined,
    plannedStartAt: form.get("plannedStartAt") || undefined,
    plannedEndAt: form.get("plannedEndAt") || undefined,
  });
  const canAssign = hasPermission(ctx, "task:assign");
  if (!canAssign && parsed.assigneeId && parsed.assigneeId !== ctx.person.id) {
    throw new Error("You can only create tasks for yourself.");
  }
  const id = newId();
  const assigneeId = canAssign ? parsed.assigneeId || ctx.person.id : ctx.person.id;
  const assignedToOther = Boolean(canAssign && parsed.assigneeId && parsed.assigneeId !== ctx.person.id);
  await db.insert(tasks).values({
    id,
    title: parsed.title,
    description: parsed.description,
    purpose: parsed.purpose,
    category: parsed.category,
    projectId: parsed.projectId || null,
    creatorId: ctx.person.id,
    assigneeId,
    priority: parsed.priority,
    status: assignedToOther ? "pending_acknowledgement" : "draft",
    officialDeadline: parseDate(parsed.officialDeadline),
    plannedStartAt: parseDate(parsed.plannedStartAt),
    plannedEndAt: parseDate(parsed.plannedEndAt),
    assignedAt: assignedToOther || assigneeId === ctx.person.id ? now() : null,
    createdAt: now(),
    updatedAt: now(),
  });
  if (assignedToOther) {
    await notify({
      personId: assigneeId,
      title: "Task assigned",
      body: `Please acknowledge: ${parsed.title}`,
      href: `/tasks/${id}`,
      kind: "task_assigned",
    });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.created",
    entityType: "task",
    entityId: id,
    summary: `${ctx.person.fullName} created task ${parsed.title}`,
  });
  revalidateMany(["/tasks", "/my-tasks", "/kanban", "/dashboard"]);
  return { id };
}

export async function acknowledgeTask(taskId: string) {
  const ctx = requirePermission(await getAuthContext(), "task:acknowledge");
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task) throw new Error("Task not found.");
  if (task.assigneeId !== ctx.person.id && !hasPermission(ctx, "task:assign")) {
    throw new Error("Only the assignee can acknowledge this task.");
  }
  if (!canTransitionTask(task.status as TaskStatus, "acknowledged")) {
    throw new Error("This task cannot be acknowledged from its current status.");
  }
  await db
    .update(tasks)
    .set({ status: "acknowledged", acknowledgedAt: now(), updatedAt: now() })
    .where(eq(tasks.id, taskId));
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.acknowledged",
    entityType: "task",
    entityId: taskId,
    summary: `${ctx.person.fullName} acknowledged ${task.title}`,
  });
  revalidateMany(["/tasks", `/tasks/${taskId}`, "/my-tasks", "/kanban"]);
}

export async function transitionTask(taskId: string, next: TaskStatus) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task) throw new Error("Task not found.");
  if (!canTransitionTask(task.status as TaskStatus, next)) {
    throw new Error("That status transition is not allowed.");
  }
  if (next === "acknowledged") return acknowledgeTask(taskId);
  if (next === "completed") throw new Error("Use the completion record to complete a task.");
  if (next === "in_progress" || next === "submitted") {
    requirePermission(ctx, next === "submitted" ? "task:complete" : "task:edit");
  }
  await db.update(tasks).set({ status: next, updatedAt: now() }).where(eq(tasks.id, taskId));
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.transitioned",
    entityType: "task",
    entityId: taskId,
    summary: `${ctx.person.fullName} moved ${task.title} to ${readableLabel(next)}`,
  });
  revalidateMany(["/tasks", `/tasks/${taskId}`, "/kanban", "/my-tasks"]);
}

async function completeTaskImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:complete");
  let deliverablesRaw: unknown[] = [];
  let peopleRaw: unknown[] = [];
  try {
    deliverablesRaw = JSON.parse(String(form.get("deliverables") || "[]"));
    peopleRaw = JSON.parse(String(form.get("people") || "[]"));
  } catch {
    throw new Error("Deliverables and people involved must be valid records.");
  }
  const parsed = completionSchema.parse({
    taskId: form.get("taskId"),
    summary: form.get("summary"),
    learned: form.get("learned"),
    doDifferently: form.get("doDifferently"),
    rememberNext: form.get("rememberNext"),
    problems: form.get("problems") || "No issues encountered",
    workCompletedAt: form.get("workCompletedAt"),
    deliverables: deliverablesRaw,
    people: peopleRaw,
  });
  for (const item of parsed.deliverables) {
    if (item.url && !item.description?.trim()) {
      throw new Error("Do not store a link without a description for that deliverable.");
    }
  }
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, parsed.taskId) });
  if (!task) throw new Error("Task not found.");
  if (task.assigneeId !== ctx.person.id && !hasPermission(ctx, "task:assign")) {
    throw new Error("Only the task owner (Handled By) can submit this completion record.");
  }
  const allowed = task.status === "in_progress" || task.status === "submitted";
  if (!allowed) {
    throw new Error("Submit a completion record after the task is in progress.");
  }
  const workCompletedAt = parseDate(parsed.workCompletedAt);
  if (!workCompletedAt) throw new Error("Work Completed At is invalid.");
  const submittedAt = now();
  const daysLate = overdueDays({ officialDeadline: task.officialDeadline, workCompletedAt });
  const completionId = newId();
  await db.insert(taskCompletions).values({
    id: completionId,
    taskId: parsed.taskId,
    completedById: ctx.person.id,
    summary: parsed.summary,
    learned: parsed.learned,
    selfReflection: parsed.doDifferently,
    doDifferently: parsed.doDifferently,
    rememberNext: parsed.rememberNext,
    problems: parsed.problems || "No issues encountered",
    workCompletedAt,
    submittedAt,
    overdueDays: daysLate,
    createdAt: submittedAt,
  });
  for (const item of parsed.deliverables) {
    await db.insert(completionDeliverables).values({
      id: newId(),
      completionId,
      label: item.label || item.description.slice(0, 80),
      url: item.url || null,
      description: item.description,
      deliverableType: item.deliverableType || null,
      notes: item.notes || null,
      createdAt: submittedAt,
    });
  }
  for (const person of parsed.people ?? []) {
    if (person.roleInTask === "Task Owner") continue;
    await db.insert(completionPeople).values({
      id: newId(),
      completionId,
      personId: person.personId,
      roleInTask: person.roleInTask,
      contribution: person.contribution,
      notes: person.notes || null,
      createdAt: submittedAt,
    });
    const [already] = await db
      .select()
      .from(taskCollaborators)
      .where(and(eq(taskCollaborators.taskId, parsed.taskId), eq(taskCollaborators.personId, person.personId)));
    if (!already) {
      await db.insert(taskCollaborators).values({
        id: newId(),
        taskId: parsed.taskId,
        personId: person.personId,
        roleInTask: person.roleInTask,
        contribution: person.contribution,
        notes: person.notes || null,
        createdAt: submittedAt,
      });
    }
  }
  await db
    .update(tasks)
    .set({ status: "submitted", updatedAt: submittedAt })
    .where(eq(tasks.id, parsed.taskId));
  const earlier = (await db.select({ id: taskCompletions.id }).from(taskCompletions).where(eq(taskCompletions.taskId, parsed.taskId))).map((row) => row.id).filter((rowId) => rowId !== completionId);
  if (earlier.length > 0) {
    await db
      .update(approvals)
      .set({ status: "rejected", decision: "superseded", decidedAt: now() })
      .where(and(eq(approvals.type, "task_completion"), eq(approvals.status, "pending"), inArray(approvals.relatedId, earlier)));
  }
  await db.insert(approvals).values({
    id: newId(),
    type: "task_completion",
    relatedType: "completion",
    relatedId: completionId,
    requesterId: ctx.person.id,
    status: "pending",
    createdAt: submittedAt,
  });
  for (const reviewer of await peopleWith("task:review", ctx.person.isDemo)) {
    if (reviewer.id === ctx.person.id || reviewer.id === task.assigneeId) continue;
    await notify({ personId: reviewer.id, title: "Completion to review", body: task.title, href: "/approvals", kind: "approval" });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.completion_submitted",
    entityType: "task",
    entityId: parsed.taskId,
    summary: `${ctx.person.fullName} submitted a completion record for ${task.title} (${daysLate} days overdue). Owner unchanged: ${task.assigneeId}.`,
  });
  const collaboratorIds = (parsed.people ?? []).map((p) => p.personId);
  await inferSkillsFromRecentWork([ctx.person.id, task.assigneeId ?? "", ...collaboratorIds]);
  revalidateMany(["/tasks", `/tasks/${parsed.taskId}`, "/my-tasks", "/kanban", "/dashboard", "/skills", "/profile"]);
}

async function addCollaboratorImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const taskId = String(form.get("taskId"));
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task) throw new Error("Task not found.");
  if (task.assigneeId !== ctx.person.id && !hasPermission(ctx, "task:assign")) {
    throw new Error("You are not authorized to add people to this task.");
  }
  const personId = String(form.get("personId"));
  const roleInTask = String(form.get("roleInTask") || "Contributor");
  if (roleInTask === "Task Owner") {
    throw new Error("Task ownership is not transferred by adding a collaborator.");
  }
  await db.insert(taskCollaborators).values({
    id: newId(),
    taskId,
    personId,
    roleInTask,
    contribution: String(form.get("contribution") || ""),
    notes: String(form.get("notes") || ""),
    createdAt: now(),
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.collaborator_added",
    entityType: "task",
    entityId: taskId,
    summary: `${ctx.person.fullName} recorded collaboration on the task. Handled By was not changed.`,
  });
  revalidatePath(`/tasks/${taskId}`);
}

async function requestExtensionImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:request_extension");
  const parsed = extensionSchema.parse({
    taskId: form.get("taskId"),
    requestedDeadline: form.get("requestedDeadline"),
    reason: form.get("reason"),
  });
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, parsed.taskId) });
  if (!task?.officialDeadline) throw new Error("Task has no official deadline.");
  const requested = parseDate(parsed.requestedDeadline);
  if (!requested) throw new Error("Requested deadline is invalid.");
  const extId = newId();
  await db.insert(taskExtensions).values({
    id: extId,
    taskId: parsed.taskId,
    requesterId: ctx.person.id,
    originalDeadline: task.officialDeadline,
    requestedDeadline: requested,
    reason: parsed.reason,
    status: "pending",
    createdAt: now(),
  });
  const approvalId = newId();
  await db.insert(approvals).values({
    id: approvalId,
    type: "task_extension",
    relatedType: "task_extension",
    relatedId: extId,
    requesterId: ctx.person.id,
    status: "pending",
    createdAt: now(),
  });
  for (const superior of ctx.superiorIds) {
    await notify({
      personId: superior,
      title: "Extension request",
      body: `${ctx.person.fullName} requested a deadline extension for ${task.title}`,
      href: "/approvals",
      kind: "extension_request",
    });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "task.extension_requested",
    entityType: "task",
    entityId: parsed.taskId,
    summary: `${ctx.person.fullName} requested an extension for ${task.title}`,
  });
  revalidateMany(["/tasks", `/tasks/${parsed.taskId}`, "/approvals"]);
}

async function decideExtensionImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "task:approve_extension");
  const extensionId = String(form.get("extensionId"));
  const decision = String(form.get("decision"));
  const comment = String(form.get("comment") || "");
  const ext = await db.query.taskExtensions.findFirst({ where: eq(taskExtensions.id, extensionId) });
  if (!ext) throw new Error("Extension request not found.");
  if (ext.status !== "pending") throw new Error("This request is already decided.");
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, ext.taskId) });
  await db
    .update(taskExtensions)
    .set({
      status: decision,
      reviewerId: ctx.person.id,
      decisionComment: comment,
      decidedAt: now(),
    })
    .where(eq(taskExtensions.id, extensionId));
  if (decision === "approved" && task) {
    await db
      .update(tasks)
      .set({ officialDeadline: ext.requestedDeadline, updatedAt: now() })
      .where(eq(tasks.id, task.id));
    await recordAudit({
      actorId: ctx.person.id,
      action: "task.deadline_changed",
      entityType: "task",
      entityId: task.id,
      previousValue: ext.originalDeadline,
      newValue: ext.requestedDeadline,
    });
  }
  await db
    .update(approvals)
    .set({
      status: decision,
      decision,
      comment,
      reviewerId: ctx.person.id,
      decidedAt: now(),
    })
    .where(and(eq(approvals.relatedId, extensionId), eq(approvals.type, "task_extension")));
  await notify({
    personId: ext.requesterId,
    title: `Extension ${decision}`,
    body: comment || `Your extension request was ${decision}.`,
    href: `/tasks/${ext.taskId}`,
    kind: "extension_decision",
  });
  revalidateMany(["/approvals", "/tasks", `/tasks/${ext.taskId}`]);
}

async function createContentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "content:create");
  const parsed = contentSchema.parse({
    title: form.get("title"),
    pillar: form.get("pillar") || undefined,
    platform: form.get("platform") || undefined,
    contentType: form.get("contentType") || undefined,
    projectId: form.get("projectId") || undefined,
    caption: form.get("caption") || undefined,
    brief: form.get("brief") || undefined,
    concept: form.get("concept") || undefined,
  });
  const id = newId();
  await db.insert(contents).values({
    id,
    title: parsed.title,
    pillar: parsed.pillar,
    platform: parsed.platform,
    contentType: parsed.contentType,
    projectId: parsed.projectId || null,
    ownerId: ctx.person.id,
    creatorId: ctx.person.id,
    stage: "planned",
    caption: parsed.caption,
    brief: parsed.brief,
    concept: parsed.concept,
    createdAt: now(),
    updatedAt: now(),
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "content.created",
    entityType: "content",
    entityId: id,
    summary: `${ctx.person.fullName} created content ${parsed.title}`,
  });
  await inferSkillsFromRecentWork([ctx.person.id]);
  revalidateMany(["/content", "/dashboard", "/skills", "/profile"]);
  return { id };
}

export async function moveContentStage(contentId: string, stage: string) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const permMap: Record<string, Parameters<typeof requirePermission>[1]> = {
    self_qc: "content:self_qc",
    qc1: "content:qc1",
    qc2: "content:qc2",
    final_approval: "content:approve",
    published: "content:publish",
    ready_to_post: "content:approve",
  };
  if (permMap[stage]) requirePermission(ctx, permMap[stage]);
  else requirePermission(ctx, "content:edit");
  const existing = await db.query.contents.findFirst({ where: eq(contents.id, contentId) });
  if (!existing) throw new Error("Content not found.");
  await db.update(contents).set({ stage, updatedAt: now() }).where(eq(contents.id, contentId));
  if (["self_qc", "qc1", "qc2"].includes(stage)) {
    await db.insert(contentQc).values({
      id: newId(),
      contentId,
      stage,
      reviewerId: ctx.person.id,
      status: "pending",
      createdAt: now(),
    });
  }
  if (stage === "published") {
    await db
      .update(contents)
      .set({ actualPublishAt: now(), updatedAt: now() })
      .where(eq(contents.id, contentId));
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "content.stage",
    entityType: "content",
    entityId: contentId,
    summary: `${ctx.person.fullName} moved content to ${readableLabel(stage)}`,
  });
  await inferSkillsFromRecentWork([ctx.person.id, existing.ownerId ?? "", existing.creatorId ?? ""]);
  revalidateMany(["/content", `/content/${contentId}`, "/publishing", "/skills", "/profile"]);
}

async function submitQcImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const parsed = z.object({
    contentId: z.string().uuid(),
    stage: z.enum(["self_qc", "qc1", "qc2"]),
    status: z.enum(["passed", "corrections"]),
    checklist: z.string().max(4000),
    comments: z.string().max(4000),
  }).parse({
    contentId: form.get("contentId"),
    stage: form.get("stage"),
    status: form.get("status"),
    checklist: String(form.get("checklist") || ""),
    comments: String(form.get("comments") || ""),
  });
  const stagePermission = {
    self_qc: "content:self_qc",
    qc1: "content:qc1",
    qc2: "content:qc2",
  } as const;
  requirePermission(ctx, stagePermission[parsed.stage]);
  const existing = await db.query.contents.findFirst({ where: eq(contents.id, parsed.contentId) });
  if (!existing) throw new Error("Content not found.");
  const contentId = parsed.contentId;
  const stage = parsed.stage;
  const status = parsed.status;
  const comments = parsed.comments;
  await db.insert(contentQc).values({
    id: newId(),
    contentId,
    stage,
    reviewerId: ctx.person.id,
    checklist: parsed.checklist,
    comments,
    status,
    createdAt: now(),
  });
  if (status === "corrections") {
    await db.update(contents).set({
      stage: stage === "qc2" ? "corrections_qc2" : "corrections_qc1",
      updatedAt: now(),
    }).where(eq(contents.id, contentId));
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "content.qc",
    entityType: "content",
    entityId: contentId,
    summary: `${ctx.person.fullName} recorded QC (${readableLabel(status)})`,
  });
  await inferSkillsFromRecentWork([ctx.person.id]);
  revalidatePath(`/content/${contentId}/qc`);
  revalidatePath("/skills");
}

async function publishContentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "content:publish");
  const contentId = String(form.get("contentId"));
  await db.insert(contentPublications).values({
    id: newId(),
    contentId,
    platform: String(form.get("platform") || "instagram"),
    caption: String(form.get("caption") || ""),
    publishedAt: now(),
    url: String(form.get("url") || ""),
    status: "published",
  });
  await db
    .update(contents)
    .set({
      stage: "published",
      actualPublishAt: now(),
      publishedUrl: String(form.get("url") || ""),
      updatedAt: now(),
    })
    .where(eq(contents.id, contentId));
  await recordActivity({
    actorId: ctx.person.id,
    action: "content.published",
    entityType: "content",
    entityId: contentId,
    summary: `${ctx.person.fullName} recorded publication`,
  });
  revalidateMany(["/publishing", "/content", `/content/${contentId}`]);
}

async function registerEquipmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "equipment:register");
  const id = newId();
  await db.insert(equipment).values({
    id,
    name: String(form.get("name")),
    assetCode: String(form.get("assetCode")),
    serialNumber: String(form.get("serialNumber") || ""),
    category: String(form.get("category") || "general"),
    location: String(form.get("location") || ""),
    condition: "good",
    statusHint: "available",
    createdAt: now(),
    updatedAt: now(),
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "equipment.registered",
    entityType: "equipment",
    entityId: id,
    summary: `${ctx.person.fullName} registered equipment`,
  });
  revalidatePath("/equipment");
}

async function borrowEquipmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "equipment:borrow");
  const parsed = borrowSchema.parse({
    equipmentId: form.get("equipmentId"),
    purpose: form.get("purpose"),
    expectedReturnAt: form.get("expectedReturnAt"),
    projectId: form.get("projectId") || undefined,
    taskId: form.get("taskId") || undefined,
    beforePhotoCount: Number(form.get("beforePhotoCount") || 0),
  });
  if (parsed.beforePhotoCount < 2) {
    throw new Error("Borrowing requires at least 2 before photos.");
  }
  const item = await db.query.equipment.findFirst({ where: eq(equipment.id, parsed.equipmentId) });
  if (!item) throw new Error("Equipment not found.");
  const open = await db.query.equipmentLoans.findFirst({
    where: and(eq(equipmentLoans.equipmentId, parsed.equipmentId), eq(equipmentLoans.status, "borrowed")),
  });
  if (open) throw new Error("Equipment is already borrowed.");
  const loanId = newId();
  await db.insert(equipmentLoans).values({
    id: loanId,
    equipmentId: parsed.equipmentId,
    borrowerId: ctx.person.id,
    purpose: parsed.purpose,
    projectId: parsed.projectId || null,
    taskId: parsed.taskId || null,
    expectedReturnAt: parseDate(parsed.expectedReturnAt)!,
    status: "borrowed",
    createdAt: now(),
  });
  for (let i = 0; i < parsed.beforePhotoCount; i++) {
    await db.insert(equipmentPhotos).values({
      id: newId(),
      loanId,
      kind: "before",
      createdAt: now(),
    });
  }
  await db.update(equipment).set({ statusHint: "borrowed", updatedAt: now() }).where(eq(equipment.id, parsed.equipmentId));
  await recordActivity({
    actorId: ctx.person.id,
    action: "equipment.borrowed",
    entityType: "equipment",
    entityId: parsed.equipmentId,
    summary: `${ctx.person.fullName} borrowed ${item.name}`,
  });
  revalidateMany(["/equipment", `/equipment/${parsed.equipmentId}`]);
}

async function returnEquipmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "equipment:return");
  const loanId = String(form.get("loanId"));
  const afterPhotoCount = Number(form.get("afterPhotoCount") || 0);
  if (afterPhotoCount < 2) throw new Error("Return requires at least 2 after photos.");
  const loan = await db.query.equipmentLoans.findFirst({ where: eq(equipmentLoans.id, loanId) });
  if (!loan || loan.status !== "borrowed") throw new Error("No open loan.");
  await db
    .update(equipmentLoans)
    .set({
      status: "returned",
      actualReturnAt: now(),
      returnCondition: String(form.get("condition") || "good"),
      receivingPersonId: ctx.person.id,
      notes: String(form.get("notes") || loan.notes || ""),
    })
    .where(eq(equipmentLoans.id, loanId));
  for (let i = 0; i < afterPhotoCount; i++) {
    await db.insert(equipmentPhotos).values({ id: newId(), loanId, kind: "after", createdAt: now() });
  }
  await db
    .update(equipment)
    .set({ statusHint: "available", condition: String(form.get("condition") || "good"), updatedAt: now() })
    .where(eq(equipment.id, loan.equipmentId));
  await recordActivity({
    actorId: ctx.person.id,
    action: "equipment.returned",
    entityType: "equipment",
    entityId: loan.equipmentId,
    summary: `${ctx.person.fullName} returned equipment`,
  });
  revalidateMany(["/equipment", `/equipment/${loan.equipmentId}`]);
}

async function forceReturnEquipmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "equipment:force_return");
  const loanId = String(form.get("loanId"));
  const reason = String(form.get("reason") || "");
  if (!reason) throw new Error("Force return requires a reason.");
  const loan = await db.query.equipmentLoans.findFirst({ where: eq(equipmentLoans.id, loanId) });
  if (!loan) throw new Error("Loan not found.");
  await db
    .update(equipmentLoans)
    .set({
      status: "returned",
      actualReturnAt: now(),
      forceReturned: true,
      forceReturnReason: reason,
      forceReturnedById: ctx.person.id,
    })
    .where(eq(equipmentLoans.id, loanId));
  await db.update(equipment).set({ statusHint: "available", updatedAt: now() }).where(eq(equipment.id, loan.equipmentId));
  await recordAudit({
    actorId: ctx.person.id,
    action: "equipment.force_return",
    entityType: "equipment_loan",
    entityId: loanId,
    previousValue: { borrowerId: loan.borrowerId, status: loan.status },
    newValue: { forceReturned: true, reason },
  });
  await notify({
    personId: loan.borrowerId,
    title: "Equipment force-returned",
    body: reason,
    href: `/equipment/${loan.equipmentId}`,
    kind: "equipment",
  });
  revalidatePath("/equipment");
}

async function upsertKpiTargetImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "kpi:edit");
  const personId = String(form.get("personId"));
  if (personId === ctx.person.id && !hasPermission(ctx, "kpi:create")) {
    throw new Error("Staff and interns cannot set their own KPI. An executive or manager must set it.");
  }
  const periodId = String(form.get("periodId"));
  const targetValue = Number(form.get("targetValue"));
  const category = String(form.get("category") || "content").trim().toLowerCase() || "content";
  const unit = String(form.get("unit") || "").trim().toLowerCase().slice(0, 30);
  if (!Number.isFinite(targetValue) || targetValue < 0) throw new Error("Use zero or more for the target.");
  const existing = await db.query.kpiTargets.findFirst({
    where: and(eq(kpiTargets.personId, personId), eq(kpiTargets.periodId, periodId), eq(kpiTargets.category, category)),
  });
  if (existing) {
    await db.insert(kpiHistory).values({
      id: newId(),
      targetId: existing.id,
      previousValue: existing.targetValue,
      newValue: targetValue,
      changedById: ctx.person.id,
      reason: String(form.get("reason") || "Updated target"),
      createdAt: now(),
    });
    await db.update(kpiTargets).set({ targetValue, ...(unit ? { unit } : {}), updatedAt: now() }).where(eq(kpiTargets.id, existing.id));
    await notify({
      personId,
      title: "KPI updated",
      body: "Your KPI target was changed.",
      href: "/kpi",
      kind: "kpi_changed",
    });
    await recordAudit({
      actorId: ctx.person.id,
      action: "kpi.target_changed",
      entityType: "kpi_target",
      entityId: existing.id,
      previousValue: existing.targetValue,
      newValue: targetValue,
    });
  } else {
    requirePermission(ctx, "kpi:create");
    await db.insert(kpiTargets).values({
      id: newId(),
      personId,
      periodId,
      category,
      targetValue,
      unit: unit || "count",
      createdById: ctx.person.id,
      createdAt: now(),
      updatedAt: now(),
    });
  }
  revalidatePath("/kpi");
}

const PROFILE_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

async function signInEmailInUse(email: string, except?: { personId: string; userId: string | null }) {
  const [authRow] = await db.select({ id: authUser.id }).from(authUser).where(eq(authUser.email, email));
  if (authRow && authRow.id !== except?.userId) return true;
  const [personRow] = await db.select({ id: people.id }).from(people).where(eq(people.email, email));
  return Boolean(personRow && personRow.id !== except?.personId);
}

async function signInUsernameInUse(username: string, except?: { personId: string; userId: string | null }) {
  const [authRow] = await db.select({ id: authUser.id }).from(authUser).where(eq(authUser.username, username));
  if (authRow && authRow.id !== except?.userId) return true;
  const [personRow] = await db.select({ id: people.id }).from(people).where(eq(people.username, username));
  return Boolean(personRow && personRow.id !== except?.personId);
}

async function updateProfileImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  if (ctx.person.mustChangePassword) throw new Error("Set a new password before continuing.");
  const parsed = profileSchema.safeParse({
    personId: form.get("personId"),
    fullName: form.get("fullName"),
    preferredName: String(form.get("preferredName") ?? ""),
    positionTitle: String(form.get("positionTitle") ?? ""),
    departmentId: String(form.get("departmentId") ?? ""),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the profile details.");
  if (!canEditProfile(ctx, parsed.data.personId)) throw new Error("You are not authorized to edit this profile.");
  const [person] = await db.select().from(people).where(eq(people.id, parsed.data.personId));
  if (!person || (person.isDemo && person.id !== ctx.person.id && (await hideDemoWorkspace()))) {
    throw new Error("Person not found.");
  }

  const photo = form.get("photo");
  const removePhoto = form.get("removePhoto") === "on";
  let photoStorageKey = person.photoStorageKey;
  let photoMimeType = person.photoMimeType;
  let photoChanged = false;
  if (photo instanceof File && photo.size > 0) {
    if (!PROFILE_PHOTO_TYPES.has(photo.type)) throw new Error("Use a JPEG, PNG, WebP, or GIF photo.");
    if (photo.size > 2 * 1024 * 1024) throw new Error("Profile photo must be 2 MB or smaller.");
    const stored = await storeFile(photo);
    photoStorageKey = stored.storageKey;
    photoMimeType = photo.type;
    photoChanged = true;
  } else if (removePhoto && person.photoStorageKey) {
    photoStorageKey = null;
    photoMimeType = null;
    photoChanged = true;
  }

  const preferredName = parsed.data.preferredName?.trim() ? parsed.data.preferredName.trim() : null;
  const nameChanged = person.fullName !== parsed.data.fullName || (person.preferredName ?? null) !== preferredName;
  const positionTitle = parsed.data.positionTitle?.trim() ? parsed.data.positionTitle.trim() : null;
  const titleChanged = (person.positionTitle ?? null) !== positionTitle;
  const canManage = hasPermission(ctx, "administration:manage");
  if (canManage) {
    await setPrimaryDepartment(person.id, parsed.data.departmentId?.trim() || null);
  }
  const emailMissing = isPendingSignInEmail(person.email);
  const usernameMissing = !person.username;
  const submittedEmail = String(form.get("email") ?? "").trim().toLowerCase();
  const submittedUsername = String(form.get("username") ?? "").trim();
  const except = { personId: person.id, userId: person.userId };
  const currentEmail = visibleSignInEmail(person.email);
  let emailToSet: string | null = null;
  let clearEmail = false;
  let usernameToSet: string | null = null;
  let clearUsername = false;
  if (canManage) {
    if (submittedEmail && submittedEmail !== (currentEmail ?? "").toLowerCase()) {
      if (!z.string().email().safeParse(submittedEmail).success || isPendingSignInEmail(submittedEmail)) {
        throw new Error("Enter a valid email.");
      }
      if (await signInEmailInUse(submittedEmail, except)) throw new Error("That email is already in use.");
      emailToSet = submittedEmail;
    } else if (!submittedEmail && currentEmail) {
      clearEmail = true;
    }
    if (submittedUsername && submittedUsername.toLowerCase() !== (person.username ?? "").toLowerCase()) {
      const parsedUsername = usernameSchema.safeParse(submittedUsername);
      if (!parsedUsername.success) throw new Error(parsedUsername.error.issues[0]?.message ?? "Check the username.");
      usernameToSet = parsedUsername.data.toLowerCase();
      if (await signInUsernameInUse(usernameToSet, except)) throw new Error("That username is already in use.");
    } else if (!submittedUsername && person.username) {
      clearUsername = true;
    }
    const emailRemains = Boolean(emailToSet) || (!clearEmail && Boolean(currentEmail));
    const usernameRemains = Boolean(usernameToSet) || (!clearUsername && Boolean(person.username));
    if (!emailRemains && !usernameRemains) throw new Error("Keep an email or a username so the account can sign in.");
  } else {
    if (emailMissing && submittedEmail) {
      if (!z.string().email().safeParse(submittedEmail).success || isPendingSignInEmail(submittedEmail)) {
        throw new Error("Enter a valid email.");
      }
      if (await signInEmailInUse(submittedEmail, except)) throw new Error("That email is already in use.");
      emailToSet = submittedEmail;
    }
    if (usernameMissing && submittedUsername) {
      const parsedUsername = usernameSchema.safeParse(submittedUsername);
      if (!parsedUsername.success) throw new Error(parsedUsername.error.issues[0]?.message ?? "Check the username.");
      usernameToSet = parsedUsername.data.toLowerCase();
      if (await signInUsernameInUse(usernameToSet, except)) throw new Error("That username is already in use.");
    }
  }
  const replacementEmail = clearEmail ? pendingSignInEmail() : null;
  if (!nameChanged && !photoChanged && !titleChanged && !emailToSet && !usernameToSet && !clearEmail && !clearUsername) return;

  await db
    .update(people)
    .set({
      fullName: parsed.data.fullName,
      preferredName,
      positionTitle,
      photoStorageKey,
      photoMimeType,
      ...(emailToSet ? { email: emailToSet } : {}),
      ...(replacementEmail ? { email: replacementEmail } : {}),
      ...(usernameToSet ? { username: usernameToSet } : {}),
      ...(clearUsername ? { username: null } : {}),
      updatedAt: now(),
    })
    .where(eq(people.id, person.id));
  if (person.userId && (person.fullName !== parsed.data.fullName || emailToSet || usernameToSet || clearEmail || clearUsername)) {
    await db
      .update(authUser)
      .set({
        ...(person.fullName !== parsed.data.fullName ? { name: parsed.data.fullName } : {}),
        ...(emailToSet ? { email: emailToSet } : {}),
        ...(replacementEmail ? { email: replacementEmail } : {}),
        ...(usernameToSet ? { username: usernameToSet } : {}),
        ...(clearUsername ? { username: null } : {}),
        updatedAt: now(),
      })
      .where(eq(authUser.id, person.userId));
  }
  await recordAudit({
    actorId: ctx.person.id,
    action: "profile.updated",
    entityType: "person",
    entityId: person.id,
    previousValue: {
      fullName: person.fullName,
      preferredName: person.preferredName,
      hasPhoto: Boolean(person.photoStorageKey),
      email: visibleSignInEmail(person.email),
      username: person.username,
      positionTitle: person.positionTitle,
    },
    newValue: {
      fullName: parsed.data.fullName,
      preferredName,
      hasPhoto: Boolean(photoStorageKey),
      email: emailToSet ?? (clearEmail ? null : visibleSignInEmail(person.email)),
      username: clearUsername ? null : usernameToSet ?? person.username,
      positionTitle,
    },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "profile.updated",
    entityType: "person",
    entityId: person.id,
    summary:
      ctx.person.id === person.id
        ? `${ctx.person.fullName} updated their profile.`
        : `${ctx.person.fullName} updated the profile for ${parsed.data.fullName}.`,
  });
  if (ctx.person.id !== person.id) {
    await notify({
      personId: person.id,
      title: "Profile updated",
      body: `${ctx.person.fullName} updated your profile.`,
      href: "/profile",
      kind: "profile_updated",
    });
  }
  revalidateMany(["/profile", "/team", `/team/${person.id}`, "/dashboard"]);
}

async function inviteUserImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "user:invite");
  const blank = (value: FormDataEntryValue | null) => {
    const text = String(value ?? "").trim();
    return text || undefined;
  };
  const parsed = inviteSchema.safeParse({
    email: blank(form.get("email")),
    fullName: form.get("fullName"),
    username: blank(form.get("username")),
    positionTitle: blank(form.get("positionTitle")),
    roleKey: form.get("roleKey"),
    departmentId: form.get("departmentId"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the account details.");
  const email = parsed.data.email?.toLowerCase();
  const username = parsed.data.username?.toLowerCase();
  const role = await db.query.roles.findFirst({ where: eq(roles.key, parsed.data.roleKey) });
  if (!role) throw new Error("Choose a role.");
  if (email && (await signInEmailInUse(email))) throw new Error("That email is already in use.");
  if (username && (await signInUsernameInUse(username))) throw new Error("That username is already in use.");

  const password = temporaryPassword();
  const authEmail = email ?? pendingSignInEmail();
  const signed = await createSignupAuth().api.signUpEmail({
    body: {
      email: authEmail,
      password,
      name: parsed.data.fullName,
      ...(username ? { username } : {}),
    },
  });
  const personId = newId();
  const employmentType =
    parsed.data.roleKey === "intern"
      ? "intern"
      : parsed.data.roleKey === "executive"
        ? "executive"
        : parsed.data.roleKey === "staff"
          ? "staff"
          : "management";
  try {
    await db.insert(people).values({
      id: personId,
      userId: signed.user.id,
      fullName: parsed.data.fullName,
      email: authEmail,
      username: username ?? null,
      positionTitle: parsed.data.positionTitle?.trim() || null,
      employmentType,
      organizationalStatus: "active",
      mustChangePassword: true,
      isDemo: false,
      createdAt: now(),
      updatedAt: now(),
    });
    await db.insert(personRoles).values({ id: newId(), personId, roleId: role.id, createdAt: now() });
    await setPrimaryDepartment(personId, parsed.data.departmentId);
  } catch (error) {
    await db.delete(authUser).where(eq(authUser.id, signed.user.id));
    throw error;
  }
  await recordAudit({
    actorId: ctx.person.id,
    action: "user.created",
    entityType: "person",
    entityId: personId,
    newValue: { email: email ?? null, username: username ?? null, roleKey: role.key, departmentId: parsed.data.departmentId },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "user.created",
    entityType: "person",
    entityId: personId,
    summary: `${ctx.person.fullName} created an account for ${parsed.data.fullName}.`,
  });
  revalidatePath("/team");
  revalidatePath("/admin");
  return {
    fullName: parsed.data.fullName,
    email: email ?? null,
    username: username ?? null,
    temporaryPassword: password,
  };
}

async function setReportingImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "team:edit");
  const personId = String(form.get("personId"));
  const superiorId = String(form.get("superiorId"));
  await assertCanAddReporting(ctx.person.id, personId, superiorId);
  await db.insert(reportingRelationships).values({
    id: newId(),
    personId,
    superiorId,
    status: "active",
    startedAt: now(),
    createdAt: now(),
  });
  await recordAudit({
    actorId: ctx.person.id,
    action: "reporting.changed",
    entityType: "person",
    entityId: personId,
    newValue: { superiorId },
  });
  revalidatePath("/team");
  revalidatePath(`/team/${personId}`);
}

/** Ends one reporting link. The history stays: the link is marked ended, not deleted. */
async function removeReportingImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "team:edit");
  const linkId = String(form.get("linkId") ?? "");
  const [link] = await db.select().from(reportingRelationships).where(eq(reportingRelationships.id, linkId));
  if (!link || link.status !== "active") throw new Error("That reporting link is already gone.");
  if (link.personId === ctx.person.id) throw new Error("You cannot change who you report to. Someone else has to do it.");
  // Older data can hold the same link twice; end every active copy so the person really stops reporting there.
  await db
    .update(reportingRelationships)
    .set({ status: "ended", endedAt: now() })
    .where(
      and(
        eq(reportingRelationships.personId, link.personId),
        eq(reportingRelationships.superiorId, link.superiorId),
        eq(reportingRelationships.status, "active"),
      ),
    );
  await recordAudit({
    actorId: ctx.person.id,
    action: "reporting.removed",
    entityType: "person",
    entityId: link.personId,
    previousValue: { superiorId: link.superiorId },
  });
  revalidatePath("/team");
  revalidatePath(`/team/${link.personId}`);
}

async function setLastWorkingDayImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "team:edit");
  const personId = String(form.get("personId"));
  cannotDeleteSelf(ctx.person.id, personId);
  const day = parseDate(String(form.get("lastWorkingDay")));
  await db.update(people).set({ lastWorkingDay: day, updatedAt: now() }).where(eq(people.id, personId));
  await db.insert(employmentHistory).values({
    id: newId(),
    personId,
    status: "active",
    lastWorkingDay: day,
    changedById: ctx.person.id,
    reason: String(form.get("reason") || "Last working day updated"),
    createdAt: now(),
  });
  await recordAudit({
    actorId: ctx.person.id,
    action: "employment.last_working_day",
    entityType: "person",
    entityId: personId,
    newValue: day,
  });
  revalidatePath(`/team/${personId}`);
}

async function deactivatePersonImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "team:delete");
  const personId = String(form.get("personId"));
  cannotDeleteSelf(ctx.person.id, personId);
  await db
    .update(people)
    .set({ organizationalStatus: "inactive", updatedAt: now() })
    .where(eq(people.id, personId));
  await db.insert(employmentHistory).values({
    id: newId(),
    personId,
    status: "inactive",
    changedById: ctx.person.id,
    reason: String(form.get("reason") || "Deactivated"),
    createdAt: now(),
  });
  await recordAudit({
    actorId: ctx.person.id,
    action: "person.deactivated",
    entityType: "person",
    entityId: personId,
  });
  revalidatePath("/team");
}

async function deletePersonImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "team:delete");
  const personId = String(form.get("personId"));
  cannotDeleteSelf(ctx.person.id, personId);
  const reason = z.string().trim().max(500).parse(String(form.get("reason") || "")) || "Account deleted";
  const [person] = await db.select().from(people).where(eq(people.id, personId));
  if (!person) throw new Error("That person is not in the directory.");
  if (person.organizationalStatus === "deleted") throw new Error("This account is already deleted.");

  await recordAudit({
    actorId: ctx.person.id,
    action: "person.deleted",
    entityType: "person",
    entityId: personId,
    previousValue: {
      fullName: person.fullName,
      email: visibleSignInEmail(person.email),
      username: person.username,
      organizationalStatus: person.organizationalStatus,
    },
    newValue: { organizationalStatus: "deleted", reason },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "person.deleted",
    entityType: "person",
    entityId: personId,
    summary: `${ctx.person.fullName} deleted the account for ${person.fullName}. Work records stay. Reason: ${reason}`,
  });

  const loginId = person.userId;
  await db
    .update(people)
    .set({
      userId: null,
      username: null,
      email: pendingSignInEmail(),
      organizationalStatus: "deleted",
      updatedAt: now(),
    })
    .where(eq(people.id, personId));
  if (loginId) {
    await db.delete(session).where(eq(session.userId, loginId));
    await db.delete(account).where(eq(account.userId, loginId));
    await db.delete(authUser).where(eq(authUser.id, loginId));
  }
  await db
    .update(reportingRelationships)
    .set({ status: "ended", endedAt: now() })
    .where(
      and(
        eq(reportingRelationships.status, "active"),
        or(eq(reportingRelationships.personId, personId), eq(reportingRelationships.superiorId, personId)),
      ),
    );
  await db.insert(employmentHistory).values({
    id: newId(),
    personId,
    status: "deleted",
    changedById: ctx.person.id,
    reason,
    createdAt: now(),
  });

  revalidatePath("/team");
  revalidatePath(`/team/${personId}`);
  redirect("/team");
}

function parseHandoverRefs(value: FormDataEntryValue | null) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function createHandoverImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const parsed = handoverSchema.parse({
    outgoingPersonId: form.get("outgoingPersonId"),
    incomingPersonId: String(form.get("incomingPersonId") || "") || undefined,
    notes: String(form.get("notes") || "") || undefined,
    pendingNote: String(form.get("pendingNote") || "") || undefined,
    projectId: String(form.get("projectId") || "") || undefined,
    projectUpdate: String(form.get("projectUpdate") || "") || undefined,
    templateNote: String(form.get("templateNote") || "") || undefined,
    links: parseHandoverRefs(form.get("links")),
    folders: parseHandoverRefs(form.get("folders")),
  });
  const id = newId();
  await db.insert(handovers).values({
    id,
    outgoingPersonId: parsed.outgoingPersonId,
    incomingPersonId: parsed.incomingPersonId ?? null,
    status: "pending_approval",
    notes: parsed.notes ?? "",
    createdAt: now(),
    updatedAt: now(),
  });
  const outstanding = await db.query.tasks.findMany({
    where: eq(tasks.assigneeId, parsed.outgoingPersonId),
  });
  for (const task of outstanding.filter((item) => item.status !== "completed")) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "task",
      relatedType: "task",
      relatedId: task.id,
      summary: `${task.title} (${readableLabel(task.status)})`,
    });
  }
  if (parsed.pendingNote) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "pending_note",
      summary: parsed.pendingNote,
    });
  }
  if (parsed.projectUpdate) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "project_update",
      relatedType: parsed.projectId ? "project" : null,
      relatedId: parsed.projectId ?? null,
      summary: parsed.projectUpdate,
    });
  }
  if (parsed.templateNote) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "template",
      summary: parsed.templateNote,
    });
  }
  for (const link of parsed.links ?? []) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "link",
      relatedType: "url",
      relatedId: link.url,
      summary: link.label,
    });
  }
  for (const folder of parsed.folders ?? []) {
    await db.insert(handoverItems).values({
      id: newId(),
      handoverId: id,
      kind: "folder",
      relatedType: "folder",
      relatedId: folder.url,
      summary: folder.label,
    });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: "handover.created",
    entityType: "handover",
    entityId: id,
    summary: `${ctx.person.fullName} started a handover`,
  });
  await requestHandoverApproval({
    handoverId: id,
    requesterId: ctx.person.id,
    outgoingPersonId: parsed.outgoingPersonId,
    approverId: String(form.get("approverId") || "") || null,
    demo: ctx.person.isDemo,
  });
  if (parsed.incomingPersonId && parsed.incomingPersonId !== ctx.person.id) {
    await notify({
      personId: parsed.incomingPersonId,
      title: "Handover started",
      body: `${ctx.person.fullName} prepared a handover for you.`,
      href: "/handover",
      kind: "handover",
    });
  }
  revalidatePath("/handover");
  return { id };
}

async function addHandoverFileImpl(handoverId: string, fileId: string, filename: string) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const [handover] = await db.select().from(handovers).where(eq(handovers.id, handoverId));
  if (!handover) throw new Error("Handover not found.");
  await db.insert(handoverItems).values({
    id: newId(),
    handoverId,
    kind: "file",
    relatedType: "file",
    relatedId: fileId,
    summary: filename,
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "handover.file_added",
    entityType: "handover",
    entityId: handoverId,
    summary: `${ctx.person.fullName} attached ${filename} to a handover`,
  });
  revalidatePath("/handover");
}

async function saveKnowledgeImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "knowledge:manage");
  const id = String(form.get("id") || newId());
  const body = String(form.get("body"));
  const departmentId = String(form.get("departmentId") || "") || null;
  const projectId = String(form.get("projectId") || "") || null;
  if (departmentId && !(await db.query.departments.findFirst({ where: eq(departments.id, departmentId) }))) {
    throw new Error("Department not found.");
  }
  if (projectId && !(await db.query.projects.findFirst({ where: eq(projects.id, projectId) }))) {
    throw new Error("Project not found.");
  }
  const existing = await db.query.knowledgeArticles.findFirst({ where: eq(knowledgeArticles.id, id) });
  if (existing) {
    await db.update(knowledgeArticles).set({
      title: String(form.get("title")),
      category: String(form.get("category")),
      body,
      departmentId,
      projectId,
      updatedAt: now(),
    }).where(eq(knowledgeArticles.id, id));
    await db.insert(knowledgeVersions).values({
      id: newId(),
      articleId: id,
      body,
      version: Date.now(),
      createdAt: now(),
    });
  } else {
    await db.insert(knowledgeArticles).values({
      id,
      title: String(form.get("title")),
      category: String(form.get("category")),
      body,
      ownerId: ctx.person.id,
      departmentId,
      projectId,
      status: "published",
      createdAt: now(),
      updatedAt: now(),
    });
  }
  await recordActivity({
    actorId: ctx.person.id,
    action: existing ? "knowledge.updated" : "knowledge.published",
    entityType: "knowledge",
    entityId: id,
    summary: `${ctx.person.fullName} ${existing ? "updated" : "published"} ${String(form.get("title"))}`,
  });
  revalidatePath("/knowledge");
}

async function createAnnouncementImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "announcement:create");
  const id = newId();
  const kind = String(form.get("kind") || "announcement");
  await db.insert(announcements).values({
    id,
    title: String(form.get("title")),
    body: String(form.get("body")),
    kind,
    requiresParticipation: form.get("requiresParticipation") === "on" || kind === "participation",
    relatedType: String(form.get("relatedType") || "") || null,
    relatedId: String(form.get("relatedId") || "") || null,
    createdById: ctx.person.id,
    startsAt: parseDate(String(form.get("startsAt") || "")) ?? now(),
    endsAt: parseDate(String(form.get("endsAt") || "")),
    status: "published",
    createdAt: now(),
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "announcement.published",
    entityType: "announcement",
    entityId: id,
    summary: `${ctx.person.fullName} posted ${readableLabel(kind)}.`,
  });
  revalidateMany(["/dashboard", "/notices"]);
}

async function createDepartmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const parsed = departmentSchema.safeParse({ name: form.get("name"), code: form.get("code") });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the department.");
  const [taken] = await db.select({ id: departments.id }).from(departments).where(eq(departments.code, parsed.data.code));
  if (taken) throw new Error("That department code is already used.");
  const id = newId();
  await db.insert(departments).values({
    id,
    name: parsed.data.name,
    code: parsed.data.code,
    status: "active",
    createdAt: now(),
    updatedAt: now(),
  });
  await recordAudit({
    actorId: ctx.person.id,
    action: "department.created",
    entityType: "department",
    entityId: id,
    newValue: parsed.data,
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "department.created",
    entityType: "department",
    entityId: id,
    summary: `${ctx.person.fullName} added the department ${parsed.data.name}.`,
  });
  revalidateMany(["/admin", "/team", "/profile"]);
}

async function updateDepartmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const parsed = departmentUpdateSchema.safeParse({
    id: form.get("id"),
    name: form.get("name"),
    code: form.get("code"),
    status: form.get("status"),
    headId: String(form.get("headId") ?? ""),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the department.");
  const headId = parsed.data.headId || null;
  if (headId) {
    const [head] = await db.select({ status: people.organizationalStatus }).from(people).where(eq(people.id, headId));
    if (head?.status !== "active") throw new Error("Choose an active person as department head.");
  }
  const [current] = await db.select().from(departments).where(eq(departments.id, parsed.data.id));
  if (!current) throw new Error("That department is not in the list.");
  const [taken] = await db.select({ id: departments.id }).from(departments).where(eq(departments.code, parsed.data.code));
  if (taken && taken.id !== current.id) throw new Error("That department code is already used.");
  await db
    .update(departments)
    .set({ name: parsed.data.name, code: parsed.data.code, status: parsed.data.status, headId, updatedAt: now() })
    .where(eq(departments.id, current.id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "department.updated",
    entityType: "department",
    entityId: current.id,
    previousValue: { name: current.name, code: current.code, status: current.status, headId: current.headId },
    newValue: parsed.data,
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "department.updated",
    entityType: "department",
    entityId: current.id,
    summary: `${ctx.person.fullName} updated the department ${parsed.data.name}.`,
  });
  revalidateMany(["/admin", "/team", "/profile"]);
}

async function deleteDepartmentImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const id = String(form.get("id") || "");
  const [current] = await db.select().from(departments).where(eq(departments.id, id));
  if (!current) throw new Error("That department is not in the list.");
  const members = await db.select({ id: personDepartments.id }).from(personDepartments).where(eq(personDepartments.departmentId, id));
  if (members.length > 0) {
    throw new Error("People are still in this department. Set it to inactive instead of deleting it.");
  }
  await db.delete(departments).where(eq(departments.id, id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "department.deleted",
    entityType: "department",
    entityId: id,
    previousValue: { name: current.name, code: current.code },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "department.deleted",
    entityType: "department",
    entityId: id,
    summary: `${ctx.person.fullName} deleted the department ${current.name}.`,
  });
  revalidateMany(["/admin", "/team", "/profile"]);
}

async function updateRoleLabelImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const parsed = roleUpdateSchema.safeParse({
    id: form.get("id"),
    name: form.get("name"),
    description: String(form.get("description") ?? ""),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the role.");
  const [current] = await db.select().from(roles).where(eq(roles.id, parsed.data.id));
  if (!current) throw new Error("That role is not in the list.");
  const description = parsed.data.description?.trim() || null;
  await db.update(roles).set({ name: parsed.data.name, description }).where(eq(roles.id, current.id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "role.updated",
    entityType: "role",
    entityId: current.id,
    previousValue: { name: current.name, description: current.description },
    newValue: { name: parsed.data.name, description },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "role.updated",
    entityType: "role",
    entityId: current.id,
    summary: `${ctx.person.fullName} renamed the role ${current.name} to ${parsed.data.name}.`,
  });
  revalidateMany(["/admin", "/team"]);
}

async function deleteSettingImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const key = String(form.get("key") || "").trim();
  const existing = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  if (!existing) throw new Error("That setting is not stored.");
  await db.delete(settings).where(eq(settings.id, existing.id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "settings.deleted",
    entityType: "setting",
    entityId: key,
    previousValue: existing.value,
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "settings.deleted",
    entityType: "setting",
    entityId: key,
    summary: `${ctx.person.fullName} deleted the setting ${key}.`,
  });
  revalidatePath("/admin");
}

async function cancelInvitationImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const id = String(form.get("id") || "");
  const [invite] = await db.select().from(invitations).where(eq(invitations.id, id));
  if (!invite) throw new Error("That invitation is not in the list.");
  if (invite.status !== "pending") throw new Error("Only a pending invitation can be cancelled.");
  await db.update(invitations).set({ status: "cancelled" }).where(eq(invitations.id, id));
  await recordAudit({
    actorId: ctx.person.id,
    action: "invitation.cancelled",
    entityType: "invitation",
    entityId: id,
    previousValue: { email: invite.email, status: invite.status },
    newValue: { status: "cancelled" },
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "invitation.cancelled",
    entityType: "invitation",
    entityId: id,
    summary: `${ctx.person.fullName} cancelled the invitation for ${invite.email}.`,
  });
  revalidatePath("/admin");
}

async function saveSettingImpl(form: FormData) {
  const ctx = requirePermission(await getAuthContext(), "administration:manage");
  const key = String(form.get("key"));
  const value = String(form.get("value"));
  const existing = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  if (existing) {
    await db.update(settings).set({ value, updatedAt: now() }).where(eq(settings.key, key));
  } else {
    await db.insert(settings).values({ id: newId(), key, value, updatedAt: now() });
  }
  await recordAudit({
    actorId: ctx.person.id,
    action: "settings.updated",
    entityType: "setting",
    entityId: key,
    newValue: value,
  });
  revalidatePath("/admin");
}

async function logPlannedWorkImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const parsed = plannedWorkSchema.parse({
    date: form.get("date"),
    startTime: form.get("startTime"),
    endTime: form.get("endTime"),
    title: form.get("title"),
    projectId: form.get("projectId") || undefined,
    taskId: form.get("taskId") || undefined,
    contentId: form.get("contentId") || undefined,
    workType: form.get("workType") || "Planned Task Work",
    notes: form.get("notes") || undefined,
  });
  const startAt = parseDate(`${parsed.date}T${parsed.startTime}`);
  const endAt = parseDate(`${parsed.date}T${parsed.endTime}`);
  if (!startAt || !endAt) throw new Error("Planned start and end times are required.");
  if (endAt <= startAt) throw new Error("Planned end must be after start.");
  const id = newId();
  await db.insert(plannedWork).values({
    id,
    personId: ctx.person.id,
    title: parsed.title,
    workType: parsed.workType,
    taskId: parsed.taskId || null,
    projectId: parsed.projectId || null,
    contentId: parsed.contentId || null,
    startAt,
    endAt,
    notes: parsed.notes || "",
    createdAt: now(),
  });
  await recordActivity({
    actorId: ctx.person.id,
    action: "planned_work.logged",
    entityType: "planned_work",
    entityId: id,
    summary: `${ctx.person.fullName} planned ${parsed.title}.`,
  });
  revalidatePath("/calendar");
}

async function updatePlannedWorkImpl(form: FormData) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const id = String(form.get("id"));
  const existing = await db.query.plannedWork.findFirst({ where: eq(plannedWork.id, id) });
  if (!existing) throw new Error("Planned work not found.");
  if (existing.personId !== ctx.person.id) {
    throw new Error("You can only reschedule your own planned work.");
  }
  const parsed = plannedWorkSchema.parse({
    date: form.get("date"),
    startTime: form.get("startTime"),
    endTime: form.get("endTime"),
    title: form.get("title") || existing.title || "Planned work",
    projectId: form.get("projectId") || existing.projectId || undefined,
    taskId: form.get("taskId") || existing.taskId || undefined,
    contentId: form.get("contentId") || existing.contentId || undefined,
    workType: form.get("workType") || existing.workType,
    notes: form.get("notes") || existing.notes || undefined,
  });
  const startAt = parseDate(`${parsed.date}T${parsed.startTime}`);
  const endAt = parseDate(`${parsed.date}T${parsed.endTime}`);
  if (!startAt || !endAt) throw new Error("Planned start and end times are required.");
  await db
    .update(plannedWork)
    .set({
      startAt,
      endAt,
      title: parsed.title,
      workType: parsed.workType,
      notes: parsed.notes || existing.notes,
    })
    .where(eq(plannedWork.id, id));
  await recordActivity({
    actorId: ctx.person.id,
    action: "planned_work.updated",
    entityType: "planned_work",
    entityId: id,
    summary: `${ctx.person.fullName} updated planned work ${parsed.title}.`,
  });
  revalidatePath("/calendar");
}

export async function recordFileMeta(input: {
  filename: string;
  mimeType?: string;
  storageKey: string;
  relatedType?: string;
  relatedId?: string;
  category?: string;
}) {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error("You must be signed in.");
  const id = newId();
  await db.insert(files).values({
    id,
    filename: input.filename,
    mimeType: input.mimeType,
    storageKey: input.storageKey,
    relatedType: input.relatedType,
    relatedId: input.relatedId,
    category: input.category,
    uploaderId: ctx.person.id,
    version: 1,
    createdAt: now(),
  });
  revalidatePath("/files");
  return { id };
}

export { deriveEquipmentStatus };

// Forms get a failure they can show, not a masked exception.
export const addCollaborator = safeAction(addCollaboratorImpl);
export const addHandoverFile = safeAction(addHandoverFileImpl);
export const addProjectMember = safeAction(addProjectMemberImpl);
export const borrowEquipment = safeAction(borrowEquipmentImpl);
export const cancelInvitation = safeAction(cancelInvitationImpl);
export const completeTask = safeAction(completeTaskImpl);
export const createAnnouncement = safeAction(createAnnouncementImpl);
export const createContent = safeAction(createContentImpl);
export const createDepartment = safeAction(createDepartmentImpl);
export const createHandover = safeAction(createHandoverImpl);
export const createProject = safeAction(createProjectImpl);
export const createTask = safeAction(createTaskImpl);
export const deactivatePerson = safeAction(deactivatePersonImpl);
export const decideExtension = safeAction(decideExtensionImpl);
export const deleteDepartment = safeAction(deleteDepartmentImpl);
export const deletePerson = safeAction(deletePersonImpl);
export const deleteSetting = safeAction(deleteSettingImpl);
export const forceReturnEquipment = safeAction(forceReturnEquipmentImpl);
export const inviteUser = safeAction(inviteUserImpl);
export const logPlannedWork = safeAction(logPlannedWorkImpl);
export const publishContent = safeAction(publishContentImpl);
export const registerEquipment = safeAction(registerEquipmentImpl);
export const removeReporting = safeAction(removeReportingImpl);
export const requestExtension = safeAction(requestExtensionImpl);
export const returnEquipment = safeAction(returnEquipmentImpl);
export const saveKnowledge = safeAction(saveKnowledgeImpl);
export const saveSetting = safeAction(saveSettingImpl);
export const setLastWorkingDay = safeAction(setLastWorkingDayImpl);
export const setReporting = safeAction(setReportingImpl);
export const submitQc = safeAction(submitQcImpl);
export const updateDepartment = safeAction(updateDepartmentImpl);
export const updatePlannedWork = safeAction(updatePlannedWorkImpl);
export const updateProfile = safeAction(updateProfileImpl);
export const updateProject = safeAction(updateProjectImpl);
export const updateRoleLabel = safeAction(updateRoleLabelImpl);
export const upsertKpiTarget = safeAction(upsertKpiTargetImpl);
