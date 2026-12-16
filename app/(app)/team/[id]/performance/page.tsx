import { and, desc, eq, inArray } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCheck, Clock3, FileText, ListChecks, Timer } from "lucide-react";
import { db } from "@/lib/db";
import { kpiActuals, kpiTargets, people, performanceNotes, taskCompletions, tasks } from "@/lib/db/schema";
import { addPerformanceNote, deletePerformanceNote } from "@/lib/actions/performance";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { hideDemoWorkspace } from "@/lib/services/demo-scope";
import { loadPerformanceData, listPeriods, recordPerformanceView, resolvePeriod } from "@/lib/services/performance";
import { loadKpiConfig } from "@/lib/services/kpi";
import { KPI_STATUS_LABEL, KPI_STATUS_TONE, kpiPercent, kpiStatus } from "@/lib/kpi-rules";
import { inRange, summarizePerson } from "@/lib/performance-rules";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Select, Textarea } from "@/components/ui";
import { Metric, ViewPills, WorkHero, linkButton } from "@/components/work-surface";
import { formatDate, formatDateTime, readableLabel } from "@/lib/utils";

export default async function PerformancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ period?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { id } = await params;
  const { period: requested } = await searchParams;
  const [person] = await db.select().from(people).where(eq(people.id, id));
  if (!person || person.organizationalStatus === "deleted" || (person.isDemo && (await hideDemoWorkspace()))) notFound();
  const isSelf = ctx.person.id === person.id;
  const isManagement = hasPermission(ctx, "reports:view");
  if (!isSelf && !isManagement) {
    return <EmptyState illustration="search" title="Performance is private" body="Only the person themselves and people who can view reports can open this." />;
  }
  if (!isSelf) await recordPerformanceView(ctx.person.id, person.id);

  const periods = await listPeriods();
  const { periodId, range } = resolvePeriod(requested, periods);
  const [data, config, targets] = await Promise.all([
    loadPerformanceData(),
    loadKpiConfig(),
    db.select().from(kpiTargets).where(eq(kpiTargets.personId, person.id)),
  ]);
  const facts = summarizePerson(person.id, data, range);
  const shownTargets = periodId === "all" ? targets : targets.filter((target) => target.periodId === periodId);
  const actuals = shownTargets.length ? await db.select().from(kpiActuals).where(inArray(kpiActuals.targetId, shownTargets.map((target) => target.id))).orderBy(desc(kpiActuals.createdAt)) : [];
  const periodName = new Map(periods.map((item) => [item.id, item.name]));

  const myTaskIds = data.tasks.filter((task) => task.assigneeId === person.id && inRange(task.assignedAt ?? task.createdAt, range)).map((task) => task.id);
  const reflections = myTaskIds.length
    ? (await db.select().from(taskCompletions).where(and(eq(taskCompletions.completedById, person.id), inArray(taskCompletions.taskId, myTaskIds))).orderBy(desc(taskCompletions.createdAt)))
        .filter((row) => row.learned || row.selfReflection)
        .slice(0, 5)
    : [];
  const reflectionTasks = reflections.length ? await db.select().from(tasks).where(inArray(tasks.id, reflections.map((row) => row.taskId))) : [];
  const taskTitle = new Map(reflectionTasks.map((task) => [task.id, task.title]));

  const notes = isManagement && !isSelf ? await db.select().from(performanceNotes).where(eq(performanceNotes.personId, person.id)).orderBy(desc(performanceNotes.createdAt)) : [];
  const authorIds = [...new Set(notes.map((note) => note.authorId))];
  const authors = authorIds.length ? await db.select({ id: people.id, fullName: people.fullName }).from(people).where(inArray(people.id, authorIds)) : [];
  const authorName = new Map(authors.map((row) => [row.id, row.fullName]));
  const visibleNotes = periodId === "all" ? notes : notes.filter((note) => !note.periodId || note.periodId === periodId);

  const pill = (key: string, label: string) => ({ key, href: `/team/${id}/performance?period=${key}`, label, active: periodId === key, count: -1 });
  const exportHref = `/api/export/performance?period=${periodId}`;

  return (
    <div className="space-y-5">
      <Link href={`/team/${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
        <ArrowLeft size={16} aria-hidden />
        {person.fullName}
      </Link>
      <WorkHero
        art="team"
        illustration="team"
        kicker="Performance"
        title={person.fullName}
        artWash="bg-pink-soft"
        description={`${isSelf ? "Your own record. " : ""}Counts and dates from the work records. There is no score and no ranking. ${periodId === "all" ? "All time." : `Period: ${periodName.get(periodId)}.`}`}
        actions={
          <>
            {isManagement ? <a className={linkButton()} href={exportHref}>Export CSV</a> : null}
            {isManagement ? <Link className={linkButton()} href="/workload?view=overdue">Who has overdue tasks</Link> : null}
          </>
        }
      />
      <div className="flex w-full gap-1 overflow-x-auto rounded-full bg-surface p-1.5 shadow-[var(--shadow-card)]">
        {[pill("all", "All time"), ...periods.map((item) => pill(item.id, item.name))].map((item) => (
          <Link key={item.key} href={item.href} aria-current={item.active ? "page" : undefined} className={`inline-flex shrink-0 items-center rounded-full px-4 py-2 text-sm font-semibold ${item.active ? "bg-primary text-white" : "text-secondary hover:bg-canvas hover:text-text"}`}>
            {item.label}
          </Link>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Assigned" value={facts.tasks.assigned} note="Tasks assigned in this period. Drafts are not counted." icon={ListChecks} wash="bg-blue-soft" ink="text-info" />
        <Metric label="Completed" value={facts.tasks.completed} note={`${facts.tasks.onTime} by the deadline, ${facts.tasks.late} late${facts.tasks.completed - facts.tasks.onTime - facts.tasks.late > 0 ? `, ${facts.tasks.completed - facts.tasks.onTime - facts.tasks.late} with no completion record` : ""}${facts.tasks.awaitingReview > 0 ? `. ${facts.tasks.awaitingReview} more awaiting review` : ""}.`} icon={CheckCheck} wash="bg-green-soft" ink="text-success" />
        <Metric label="Finished late" value={facts.tasks.late} note={facts.tasks.averageLateDays === null ? "None finished late." : `Average ${facts.tasks.averageLateDays} days late.`} icon={Timer} wash="bg-yellow-soft" ink="text-warning" />
        <Metric label="Still overdue" value={facts.tasks.stillOverdue} note="Open and past the official deadline now." icon={Clock3} wash="bg-primary-light" ink="text-primary" valueClass={facts.tasks.stillOverdue > 0 ? "text-error" : "text-text"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="text-base font-bold">Content</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs font-bold text-primary">Involved</dt><dd className="mt-1 font-semibold">{facts.content.involved}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Reviewed</dt><dd className="mt-1 font-semibold">{facts.content.reviewed}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Passed first review</dt><dd className="mt-1 font-semibold">{facts.content.passedFirstReview}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Needed corrections</dt><dd className="mt-1 font-semibold">{facts.content.neededCorrections}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-secondary">Counts the first quality check only, for content this person created or owns.</p>
        </Card>
        <Card>
          <h2 className="text-base font-bold">Extension requests</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs font-bold text-primary">Asked</dt><dd className="mt-1 font-semibold">{facts.extensions.requested}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Approved</dt><dd className="mt-1 font-semibold">{facts.extensions.approved}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Rejected</dt><dd className="mt-1 font-semibold">{facts.extensions.rejected}</dd></div>
            <div><dt className="text-xs font-bold text-primary">Waiting</dt><dd className="mt-1 font-semibold">{facts.extensions.pending}</dd></div>
          </dl>
        </Card>
      </div>
      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">KPI</h2>
          <Link href="/kpi" className="text-sm font-semibold text-primary">Open KPI</Link>
        </div>
        {shownTargets.length === 0 ? (
          <p className="mt-3 text-sm text-secondary">No KPI target in this period.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shownTargets.map((target) => {
              const latest = actuals.find((row) => row.targetId === target.id);
              const percent = kpiPercent(target.targetValue, latest?.actualValue);
              const status = kpiStatus(percent, config.thresholds);
              return (
                <li key={target.id} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-canvas px-3 py-2.5">
                  <span className="min-w-0 flex-1 text-sm font-semibold">{readableLabel(target.category)} <span className="font-normal text-secondary">· {periodName.get(target.periodId) ?? "Period"}</span></span>
                  <span className="text-sm text-secondary">{latest ? `${latest.actualValue} of ${target.targetValue} ${readableLabel(target.unit)}` : `Target ${target.targetValue} ${readableLabel(target.unit)}`}</span>
                  <Badge tone={KPI_STATUS_TONE[status]}>{percent === null ? KPI_STATUS_LABEL.none : `${percent}% · ${KPI_STATUS_LABEL[status]}`}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="flex items-center gap-2 text-base font-bold"><FileText size={16} aria-hidden /> In their own words</h2>
        <p className="mb-3 mt-1 text-xs text-secondary">What was written when work was finished. It gives the numbers some context.</p>
        {reflections.length === 0 ? (
          <p className="text-sm text-secondary">No write-ups in this period.</p>
        ) : (
          <ul className="space-y-3">
            {reflections.map((row) => (
              <li key={row.id} className="rounded-[14px] bg-canvas px-3 py-2.5">
                <Link href={`/tasks/${row.taskId}`} className="text-sm font-semibold text-info">{taskTitle.get(row.taskId) ?? "Task"}</Link>
                <p className="text-xs text-secondary">{formatDate(row.createdAt)}{row.overdueDays > 0 ? ` · ${row.overdueDays} days late` : ""}</p>
                {row.learned ? <p className="mt-2 whitespace-pre-wrap text-sm text-secondary"><span className="font-semibold text-text">Learned: </span>{row.learned}</p> : null}
                {row.selfReflection ? <p className="mt-1 whitespace-pre-wrap text-sm text-secondary"><span className="font-semibold text-text">Reflection: </span>{row.selfReflection}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {isManagement && !isSelf ? (
        <Card>
          <h2 className="text-base font-bold">Management notes</h2>
          <p className="mb-3 mt-1 text-xs text-secondary">Private to people who can view reports. {person.fullName} cannot open these, and they are not in the activity feed.</p>
          {visibleNotes.length === 0 ? (
            <p className="text-sm text-secondary">No notes yet.</p>
          ) : (
            <ul className="mb-4 space-y-3">
              {visibleNotes.map((note) => (
                <li key={note.id} className="rounded-[14px] bg-canvas px-3 py-2.5">
                  <p className="whitespace-pre-wrap text-sm">{note.body}</p>
                  <p className="mt-2 text-xs text-secondary">{authorName.get(note.authorId) ?? "Management"} · {formatDateTime(note.createdAt)}{note.periodId ? ` · ${periodName.get(note.periodId) ?? ""}` : ""}</p>
                  {note.authorId === ctx.person.id ? (
                    <div className="mt-2">
                      <ActionForm action={deletePerformanceNote} submitLabel="Delete my note">
                        <input type="hidden" name="noteId" value={note.id} />
                      </ActionForm>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={addPerformanceNote} submitLabel="Add note">
            <input type="hidden" name="personId" value={person.id} />
            <Field label="Applies to">
              <Select name="periodId" defaultValue={periodId}>
                <option value="all">No specific period</option>
                {periods.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </Field>
            <Field label="Note"><Textarea name="body" required /></Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
