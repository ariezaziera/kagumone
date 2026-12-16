import Link from "next/link";
import { redirect } from "next/navigation";
import { inArray } from "drizzle-orm";
import { CheckCheck, Clock3, ListChecks } from "lucide-react";
import { decideExtension } from "@/lib/actions/core";
import { decideGeneralApproval, requestApproval } from "@/lib/actions/management";
import { acceptBacklog } from "@/lib/actions/reviews";
import { CompletionReviewForm } from "@/components/completion-review";
import { Drawer } from "@/components/drawer";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { canDecideHandover } from "@/lib/services/handover-approval";
import { HandoverDecisionForm } from "@/components/handover-approval";
import { handovers, taskCompletions, taskExtensions, tasks } from "@/lib/db/schema";
import { allApprovals, listPeople } from "@/lib/queries";
import { recordHref } from "@/components/record-files";
import { ActionForm } from "@/components/action-form";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge, Card, EmptyState, Field, Input, Select, Textarea, statusTone } from "@/components/ui";
import { RecordList } from "@/components/list-controls";
import { Metric, ViewPills, WorkHero, linkButton } from "@/components/work-surface";
import { formatDate, formatDateTime, readableLabel } from "@/lib/utils";

const STATUS_BAR: Record<string, string> = {
  pending: "bg-yellow",
  approved: "bg-green",
  rejected: "bg-primary",
};

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { view = "pending" } = await searchParams;
  const canDecide = hasPermission(ctx, "task:approve_extension");
  const canDecideGeneral = hasPermission(ctx, "approval:decide");
  const canReview = hasPermission(ctx, "task:review");
  const [approvalRows, peopleRows] = await Promise.all([allApprovals(), listPeople()]);
  const rows = canDecide || canDecideGeneral || canReview
    ? approvalRows
    : approvalRows.filter((row) => row.requesterId === ctx.person.id || row.reviewerId === ctx.person.id);
  const handoverIds = rows.filter((row) => row.type === "handover").map((row) => row.relatedId);
  const handoverRows = handoverIds.length > 0 ? await db.select().from(handovers).where(inArray(handovers.id, handoverIds)) : [];
  const handoverById = new Map(handoverRows.map((row) => [row.id, row]));
  const peopleById = new Map(peopleRows.map((person) => [person.id, person]));
  const extensionIds = rows.filter((row) => row.type === "task_extension").map((row) => row.relatedId);
  const extensions = extensionIds.length > 0 ? await db.select().from(taskExtensions).where(inArray(taskExtensions.id, extensionIds)) : [];
  const extensionById = new Map(extensions.map((row) => [row.id, row]));
  const completionIds = rows.filter((row) => row.type === "task_completion").map((row) => row.relatedId);
  const completionRows = completionIds.length > 0 ? await db.select().from(taskCompletions).where(inArray(taskCompletions.id, completionIds)) : [];
  const completionById = new Map(completionRows.map((row) => [row.id, row]));
  const taskIds = [...new Set([...extensions.map((row) => row.taskId), ...completionRows.map((row) => row.taskId)])];
  const taskRows = taskIds.length > 0 ? await db.select().from(tasks).where(inArray(tasks.id, taskIds)) : [];
  const taskById = new Map(taskRows.map((row) => [row.id, row]));
  const pending = rows.filter((row) => row.status === "pending");
  const decided = rows.filter((row) => row.status !== "pending");
  const filtered = view === "decided" ? decided : view === "all" ? rows : pending;
  const summary = rows.length === 0
    ? "Approval records stay here with the requester, the decision, and the comment."
    : `${pending.length} waiting, ${decided.length} already decided.`;

  return (
    <div className="space-y-5">
      <WorkHero
        art="approvals"
        illustration="tasks"
        kicker="Approvals"
        title="Decisions"
        artWash="bg-yellow-soft"
        description={canDecide ? `${summary} You can record decisions here.` : `${summary} Recording a decision uses the extension approval permission.`}
        actions={
          <>
            <a className={linkButton("primary")} href="#request-approval">Request approval</a>
            <Link className={linkButton()} href="/activity">Activity</Link>
            <Link className={linkButton()} href="/tasks">Tasks</Link>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Metric label="Waiting" value={pending.length} note="Requests with no decision yet." icon={Clock3} wash="bg-yellow-soft" ink="text-warning" href="/approvals?view=pending" />
        <Metric label="Decided" value={decided.length} note="Approved and rejected requests." icon={CheckCheck} wash="bg-green-soft" ink="text-success" href="/approvals?view=decided" />
        <Metric label="Extensions" value={rows.filter((row) => row.type === "task_extension").length} note="Task extension requests in this list." icon={ListChecks} wash="bg-orange-soft" ink="text-orange" href="/approvals?view=all" />
      </div>
      <ViewPills
        items={[
          { key: "pending", href: "/approvals?view=pending", label: "Waiting", active: view === "pending", count: pending.length },
          { key: "decided", href: "/approvals?view=decided", label: "Decided", active: view === "decided", count: decided.length },
          { key: "all", href: "/approvals?view=all", label: "All", active: view === "all", count: rows.length },
        ]}
      />
      {canReview && view !== "decided" && pending.some((row) => row.type === "task_completion" && row.details === "backfilled") ? (
        <div className="rounded-[24px] border border-border bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
          <p className="text-sm font-bold">{pending.filter((row) => row.type === "task_completion" && row.details === "backfilled").length} completions were handed in before reviews began</p>
          <p className="mb-3 mt-1 text-xs text-secondary">Review them one by one below, or accept all of them at once. Your own work is skipped.</p>
          <ActionForm action={async () => { "use server"; await acceptBacklog(); }} submitLabel="Accept all earlier completions"><span /></ActionForm>
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <EmptyState
          illustration={view === "pending" ? "caught-up" : "search"}
          title={view === "pending" ? "Nothing is waiting" : "No decisions in this view"}
          body={view === "pending" ? "A new request will show the requester, the related record, and room for a decision." : "Decided requests keep the comment and the time of the decision."}
        />
      ) : (
        <RecordList className="kagum-records" sortLabel="Requested">
          {filtered.map((approval) => {
            const requester = peopleById.get(approval.requesterId);
            const reviewer = approval.reviewerId ? peopleById.get(approval.reviewerId) : null;
            const extension = approval.type === "task_extension" ? extensionById.get(approval.relatedId) : null;
            const task = extension ? taskById.get(extension.taskId) : null;
            const handover = approval.type === "handover" ? handoverById.get(approval.relatedId) : null;
            const completion = approval.type === "task_completion" ? completionById.get(approval.relatedId) : null;
            const completionTask = completion ? taskById.get(completion.taskId) : null;
            const canReviewThis = Boolean(completion && completionTask) && approval.status === "pending" && canReview && ctx.person.id !== completionTask!.assigneeId && ctx.person.id !== completion!.completedById;
            const relatedHref = task ? `/tasks/${task.id}` : handover ? "/handover" : recordHref(approval.relatedType, approval.relatedId);
            const decidesHandover = Boolean(handover) && approval.status === "pending" && canDecideHandover({ personId: ctx.person.id, holdsPermission: hasPermission(ctx, "handover:approve"), requesterId: approval.requesterId, outgoingPersonId: handover!.outgoingPersonId, reviewerId: approval.reviewerId });
            return (
              <article
                key={approval.id}
                data-record=""
                data-sort={approval.createdAt ? new Date(approval.createdAt).toISOString() : ""}
                data-label-text={`${readableLabel(approval.type)} ${approval.status} ${requester?.fullName ?? ""} ${reviewer?.fullName ?? ""} ${task?.title ?? ""} ${completionTask?.title ?? ""} ${approval.title ?? ""} ${approval.details ?? ""} ${extension?.reason ?? ""} ${approval.comment ?? ""}`}
                className="relative overflow-hidden rounded-[24px] border border-border bg-surface shadow-[var(--shadow-card)]"
              >
                <span className={`absolute inset-y-0 left-0 w-1.5 ${STATUS_BAR[approval.status] ?? "bg-charcoal"}`} aria-hidden />
                <div className="space-y-3 px-4 py-3.5 pl-5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="yellow">{readableLabel(approval.type)}</Badge>
                    <Badge tone={statusTone(approval.status)}>{readableLabel(approval.status)}</Badge>
                  </div>
                  <div className="flex items-start gap-3">
                    <PersonAvatar personId={approval.requesterId} name={requester?.fullName ?? "Requester"} hasPhoto={Boolean(requester?.photoStorageKey)} version={requester?.updatedAt.getTime()} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-text">{requester?.fullName ?? "Requester"}</p>
                      <p className="text-xs text-secondary">Requested {formatDateTime(approval.createdAt)}</p>
                    </div>
                  </div>
                  {approval.type === "general" ? (
                    <div className="rounded-[14px] bg-canvas px-3 py-2.5">
                      <p className="text-sm font-semibold">{approval.title}</p>
                      {approval.details ? <p className="mt-2 whitespace-pre-wrap text-sm text-secondary">{approval.details}</p> : null}
                    </div>
                  ) : null}
                  {completion && completionTask ? (
                    <div className="rounded-[14px] bg-canvas px-3 py-2.5">
                      <Link href={`/tasks/${completionTask.id}`} className="text-sm font-semibold text-info">{completionTask.title}</Link>
                      <p className="mt-1 text-xs text-secondary">
                        Submitted {formatDateTime(completion.submittedAt ?? completion.createdAt)} · {completion.overdueDays > 0 ? `${completion.overdueDays} days past the deadline` : "by the deadline"}
                        {approval.details === "backfilled" ? " · handed in before reviews began" : ""}
                      </p>
                      {completion.summary ? <p className="mt-2 whitespace-pre-wrap text-sm text-secondary">{completion.summary}</p> : null}
                      {completion.problems && completion.problems !== "No issues encountered" ? <p className="mt-2 whitespace-pre-wrap text-sm text-secondary"><span className="font-semibold text-text">Problems: </span>{completion.problems}</p> : null}
                    </div>
                  ) : null}
                  {canReviewThis ? <CompletionReviewForm approvalId={approval.id} /> : null}
                  {approval.status === "pending" && approval.type === "task_completion" && !canReviewThis ? (
                    <p className="text-sm text-secondary">{canReview ? "Someone else has to review your own work." : "Waiting for someone with the review permission."}</p>
                  ) : null}
                  {task ? (
                    <div className="rounded-[14px] bg-canvas px-3 py-2.5">
                      <Link href={`/tasks/${task.id}`} className="text-sm font-semibold text-info">{task.title}</Link>
                      <p className="mt-1 text-xs text-secondary">
                        Official deadline {formatDate(extension?.originalDeadline)} → requested {formatDate(extension?.requestedDeadline)}
                      </p>
                      {extension?.reason ? <p className="mt-2 whitespace-pre-wrap text-sm text-secondary">{extension.reason}</p> : null}
                    </div>
                  ) : relatedHref ? (
                    <Link href={relatedHref} className="text-sm font-semibold text-info">Open related record</Link>
                  ) : null}
                  {approval.status === "pending" && canDecide && approval.type === "task_extension" ? (
                    <ActionForm action={decideExtension} submitLabel="Record decision">
                      <input type="hidden" name="extensionId" value={approval.relatedId} />
                      <Field label="Decision">
                        <Select name="decision">
                          <option value="approved">Approve extension</option>
                          <option value="rejected">Reject extension</option>
                        </Select>
                      </Field>
                      <Field label="Comment">
                        <Textarea name="comment" />
                      </Field>
                    </ActionForm>
                  ) : null}
                  {approval.status === "pending" && approval.type === "general" && canDecideGeneral && approval.requesterId !== ctx.person.id ? (
                    <ActionForm action={decideGeneralApproval} submitLabel="Record decision">
                      <input type="hidden" name="approvalId" value={approval.id} />
                      <Field label="Decision">
                        <Select name="decision">
                          <option value="approved">Approve</option>
                          <option value="rejected">Reject</option>
                        </Select>
                      </Field>
                      <Field label="Comment"><Textarea name="comment" /></Field>
                    </ActionForm>
                  ) : null}
                  {approval.status === "pending" && approval.type === "general" && !(canDecideGeneral && approval.requesterId !== ctx.person.id) ? (
                    <p className="text-sm text-secondary">{approval.requesterId === ctx.person.id ? "Waiting for someone else to decide your request." : "Waiting for someone with the approval permission."}</p>
                  ) : null}
                  {decidesHandover ? <HandoverDecisionForm handoverId={approval.relatedId} /> : null}
                  {approval.status === "pending" && approval.type === "handover" && !decidesHandover ? (
                    <p className="text-sm text-secondary">Waiting for {reviewer?.fullName ?? "an approver"}.</p>
                  ) : null}
                  {approval.status === "pending" && !canDecide && approval.type !== "handover" && approval.type !== "general" && approval.type !== "task_completion" ? (
                    <p className="text-sm text-secondary">Waiting for someone with the extension approval permission.</p>
                  ) : null}
                  {approval.status === "pending" && canDecide && approval.type !== "task_extension" && approval.type !== "handover" && approval.type !== "general" && approval.type !== "task_completion" ? (
                    <p className="text-sm text-secondary">This request type has no decision form on this page.</p>
                  ) : null}
                  {approval.status !== "pending" ? (
                    <div className="rounded-[14px] bg-canvas px-3 py-2.5 text-sm">
                      <p className="font-semibold">{readableLabel(approval.decision || approval.status)}</p>
                      {approval.comment ? <p className="mt-1 whitespace-pre-wrap text-secondary">{approval.comment}</p> : null}
                      <p className="mt-2 text-xs text-secondary">
                        {reviewer?.fullName ?? "Reviewer"} · {formatDateTime(approval.decidedAt ?? approval.createdAt)}
                      </p>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </RecordList>
      )}
      <Drawer id="request-approval" label="Request approval">
        <Card>
          <p className="text-xs font-bold text-primary">New request</p>
          <h2 className="mt-1 text-lg font-bold">Ask for an approval</h2>
          <p className="mb-4 mt-1 text-xs leading-relaxed text-secondary">For anything without its own flow. Extensions and handovers are requested from their own pages.</p>
          <ActionForm action={requestApproval} submitLabel="Send request">
            <Field label="What needs approval"><Input name="title" required /></Field>
            <Field label="Details"><Textarea name="details" /></Field>
          </ActionForm>
        </Card>
      </Drawer>
    </div>
  );
}
