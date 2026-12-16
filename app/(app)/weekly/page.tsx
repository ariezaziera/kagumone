import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, CheckCheck, ClipboardList, UserX } from "lucide-react";
import { db } from "@/lib/db";
import { weeklyReports } from "@/lib/db/schema";
import { reviewWeeklyReport } from "@/lib/actions/weekly";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { listPeople, listTasks } from "@/lib/queries";
import { canReportWeek, parseWeekKey, shiftWeek, weekEndOf, weekKey, weekStartOf } from "@/lib/weekly-rules";
import { ActionForm } from "@/components/action-form";
import { PersonAvatar } from "@/components/person-avatar";
import { WeeklyReportForm } from "@/components/weekly-report-form";
import { Badge, Card, EmptyState, Field, Textarea } from "@/components/ui";
import { Metric, WorkHero } from "@/components/work-surface";
import { formatDate, formatDateTime } from "@/lib/utils";

function Tabs({ items }: { items: { key: string; href: string; label: string; active: boolean }[] }) {
  return (
    <div className="flex w-full gap-1 overflow-x-auto rounded-full bg-surface p-1.5 shadow-[var(--shadow-card)]">
      {items.map((item) => (
        <Link key={item.key} href={item.href} aria-current={item.active ? "page" : undefined} className={`inline-flex shrink-0 items-center rounded-full px-4 py-2 text-sm font-semibold ${item.active ? "bg-primary text-white" : "text-secondary hover:bg-canvas hover:text-text"}`}>
          {item.label}
        </Link>
      ))}
    </div>
  );
}

function weekLabel(start: Date) {
  return `${formatDate(start)} – ${formatDate(weekEndOf(start))}`;
}

export default async function WeeklyPage({ searchParams }: { searchParams: Promise<{ week?: string; view?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { week: weekParam, view: viewParam } = await searchParams;
  const canReview = hasPermission(ctx, "reports:view");
  const view = canReview && viewParam === "team" ? "team" : "mine";
  const thisWeek = weekStartOf(new Date());
  const asked = parseWeekKey(weekParam);
  const weekStart = asked && canReportWeek(asked) ? asked : thisWeek;
  const key = weekKey(weekStart);
  const isCurrent = weekStart.getTime() === thisWeek.getTime();
  const href = (week: Date, v = view) => `/weekly?week=${weekKey(week)}${v === "team" ? "&view=team" : ""}`;

  const peopleRows = await listPeople();
  const people = new Map(peopleRows.map((person) => [person.id, person]));

  const nav = (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={href(shiftWeek(weekStart, -1))} className="rounded-full bg-surface px-4 py-2 text-sm font-semibold shadow-[var(--shadow-card)]">← Earlier</Link>
      <span className="text-sm font-bold">{weekLabel(weekStart)}{isCurrent ? " · this week" : ""}</span>
      {!isCurrent ? <Link href={href(shiftWeek(weekStart, 1))} className="rounded-full bg-surface px-4 py-2 text-sm font-semibold shadow-[var(--shadow-card)]">Later →</Link> : null}
    </div>
  );

  if (view === "team") {
    const rows = await db.select().from(weeklyReports).where(and(eq(weeklyReports.weekStart, weekStart), inArray(weeklyReports.status, ["submitted", "reviewed"]))).orderBy(desc(weeklyReports.submittedAt));
    const visible = rows.filter((row) => people.has(row.personId));
    const handedIn = new Set(visible.map((row) => row.personId));
    const missing = peopleRows.filter((person) => person.organizationalStatus === "active" && !handedIn.has(person.id));
    const reviewed = visible.filter((row) => row.status === "reviewed").length;
    return (
      <div className="space-y-5">
        <WorkHero art="reports" illustration="dashboard" kicker="Weekly reports" title="Team" artWash="bg-blue-soft" description="Reports people have submitted for the week. Drafts stay private to their authors." />
        <Tabs items={[{ key: "mine", href: href(weekStart, "mine"), label: "My report", active: false }, { key: "team", href: href(weekStart, "team"), label: "Team", active: true, }]} />
        {nav}
        <div className="grid grid-cols-3 gap-3">
          <Metric label="Submitted" value={visible.length} note="Handed in for this week." icon={ClipboardList} wash="bg-blue-soft" ink="text-info" />
          <Metric label="Reviewed" value={reviewed} note="Read and marked." icon={CheckCheck} wash="bg-green-soft" ink="text-success" />
          <Metric label="Not submitted" value={missing.length} note="Active people with no submitted report." icon={UserX} wash="bg-yellow-soft" ink="text-warning" />
        </div>
        {visible.length === 0 ? (
          <EmptyState illustration="search" title="No reports for this week" body="A report appears here once someone submits it." />
        ) : (
          <div className="space-y-3">
            {visible.map((row) => {
              const author = people.get(row.personId);
              const own = row.personId === ctx.person.id;
              return (
                <article key={row.id} className="rounded-[24px] border border-border bg-surface px-4 py-4 shadow-[var(--shadow-card)]">
                  <div className="flex items-start gap-3">
                    <PersonAvatar personId={row.personId} name={author?.fullName ?? "Person"} hasPhoto={Boolean(author?.photoStorageKey)} version={author?.updatedAt.getTime()} size="sm" />
                    <div className="min-w-0 flex-1">
                      <Link href={`/team/${row.personId}`} className="text-base font-bold text-text">{author?.fullName ?? "Person"}</Link>
                      <p className="text-xs text-secondary">Submitted {formatDateTime(row.submittedAt)}</p>
                    </div>
                    <Badge tone={row.status === "reviewed" ? "success" : "yellow"}>{row.status === "reviewed" ? "Reviewed" : "Waiting"}</Badge>
                  </div>
                  <dl className="mt-3 space-y-3 text-sm">
                    <div><dt className="text-xs font-bold text-primary">Done</dt><dd className="mt-1 whitespace-pre-wrap text-secondary">{row.accomplishments}</dd></div>
                    <div><dt className="text-xs font-bold text-primary">Next week</dt><dd className="mt-1 whitespace-pre-wrap text-secondary">{row.nextPlans}</dd></div>
                    {row.blockers ? <div><dt className="text-xs font-bold text-primary">Blockers</dt><dd className="mt-1 whitespace-pre-wrap text-secondary">{row.blockers}</dd></div> : null}
                    {row.notes ? <div><dt className="text-xs font-bold text-primary">Other</dt><dd className="mt-1 whitespace-pre-wrap text-secondary">{row.notes}</dd></div> : null}
                  </dl>
                  {row.status === "reviewed" ? (
                    <div className="mt-3 rounded-[14px] bg-canvas px-3 py-2.5 text-sm">
                      <p className="font-semibold">Reviewed by {people.get(row.reviewedById ?? "")?.fullName ?? "Management"}</p>
                      {row.reviewComment ? <p className="mt-1 whitespace-pre-wrap text-secondary">{row.reviewComment}</p> : null}
                      <p className="mt-1 text-xs text-secondary">{formatDateTime(row.reviewedAt)}</p>
                    </div>
                  ) : own ? (
                    <p className="mt-3 text-sm text-secondary">Someone else has to review your own report.</p>
                  ) : (
                    <div className="mt-3">
                      <ActionForm action={reviewWeeklyReport} submitLabel="Mark as reviewed">
                        <input type="hidden" name="reportId" value={row.id} />
                        <Field label="Comment (optional)"><Textarea name="comment" /></Field>
                      </ActionForm>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {missing.length > 0 ? (
          <Card>
            <h2 className="text-base font-bold">Not submitted</h2>
            <p className="mb-3 mt-1 text-xs text-secondary">Active people with no submitted report for {weekLabel(weekStart)}.</p>
            <ul className="flex flex-wrap gap-2">
              {missing.map((person) => (
                <li key={person.id}><Link href={`/team/${person.id}`} className="inline-flex rounded-full bg-canvas px-3 py-1.5 text-sm font-semibold">{person.fullName}</Link></li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    );
  }

  // My own report
  const [mine] = await db.select().from(weeklyReports).where(and(eq(weeklyReports.personId, ctx.person.id), eq(weeklyReports.weekStart, weekStart)));
  const recent = await db.select().from(weeklyReports).where(eq(weeklyReports.personId, ctx.person.id)).orderBy(desc(weeklyReports.weekStart)).limit(8);
  const start = weekStart.getTime();
  const end = weekEndOf(weekStart).getTime();
  const nextEnd = weekEndOf(shiftWeek(weekStart, 1)).getTime();
  const myTasks = (await listTasks()).filter((task) => task.assigneeId === ctx.person.id);
  const finished = myTasks.filter((task) => task.status === "completed" && task.completedAt && task.completedAt.getTime() >= start && task.completedAt.getTime() <= end);
  const dueNext = myTasks.filter((task) => task.status !== "completed" && task.status !== "draft" && task.officialDeadline && task.officialDeadline.getTime() > end && task.officialDeadline.getTime() <= nextEnd);
  const locked = mine?.status === "reviewed";
  const reviewer = mine?.reviewedById ? people.get(mine.reviewedById) : null;

  return (
    <div className="space-y-5">
      <WorkHero
        art="reports"
        illustration="dashboard"
        kicker="Weekly reports"
        title="My week"
        artWash="bg-blue-soft"
        description="A short note on what was done, what is next, and anything in the way. Management reads it; drafts stay private until you submit."
      />
      {canReview ? <Tabs items={[{ key: "mine", href: href(weekStart, "mine"), label: "My report", active: true }, { key: "team", href: href(weekStart, "team"), label: "Team", active: false }]} /> : null}
      {nav}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(260px,0.9fr)]">
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">{weekLabel(weekStart)}</h2>
            <Badge tone={locked ? "success" : mine?.status === "submitted" ? "yellow" : "neutral"}>{locked ? "Reviewed" : mine?.status === "submitted" ? "Submitted" : mine ? "Draft" : "Not started"}</Badge>
          </div>
          {locked ? (
            <div className="space-y-3 text-sm">
              <div><p className="text-xs font-bold text-primary">Done</p><p className="mt-1 whitespace-pre-wrap text-secondary">{mine.accomplishments}</p></div>
              <div><p className="text-xs font-bold text-primary">Next week</p><p className="mt-1 whitespace-pre-wrap text-secondary">{mine.nextPlans}</p></div>
              {mine.blockers ? <div><p className="text-xs font-bold text-primary">Blockers</p><p className="mt-1 whitespace-pre-wrap text-secondary">{mine.blockers}</p></div> : null}
              <div className="rounded-[14px] bg-canvas px-3 py-2.5">
                <p className="font-semibold">Reviewed by {reviewer?.fullName ?? "Management"}</p>
                {mine.reviewComment ? <p className="mt-1 whitespace-pre-wrap text-secondary">{mine.reviewComment}</p> : null}
                <p className="mt-1 text-xs text-secondary">{formatDateTime(mine.reviewedAt)}</p>
              </div>
            </div>
          ) : (
            <WeeklyReportForm
              key={key}
              week={key}
              submitted={mine?.status === "submitted"}
              initial={{ accomplishments: mine?.accomplishments ?? "", nextPlans: mine?.nextPlans ?? "", blockers: mine?.blockers ?? "", notes: mine?.notes ?? "" }}
            />
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <h2 className="flex items-center gap-2 text-base font-bold"><CheckCheck size={16} aria-hidden /> Finished this week</h2>
            <p className="mb-2 mt-1 text-xs text-secondary">Tasks accepted as completed in this week. For reference only.</p>
            {finished.length === 0 ? <p className="text-sm text-secondary">None recorded.</p> : (
              <ul className="space-y-1.5">{finished.map((task) => <li key={task.id}><Link href={`/tasks/${task.id}`} className="text-sm font-semibold text-info">{task.title}</Link></li>)}</ul>
            )}
          </Card>
          <Card>
            <h2 className="flex items-center gap-2 text-base font-bold"><CalendarDays size={16} aria-hidden /> Due next week</h2>
            <p className="mb-2 mt-1 text-xs text-secondary">Open tasks with an official deadline next week.</p>
            {dueNext.length === 0 ? <p className="text-sm text-secondary">None.</p> : (
              <ul className="space-y-1.5">{dueNext.map((task) => <li key={task.id} className="flex items-baseline justify-between gap-2"><Link href={`/tasks/${task.id}`} className="text-sm font-semibold text-info">{task.title}</Link><span className="shrink-0 text-xs text-secondary">{formatDate(task.officialDeadline)}</span></li>)}</ul>
            )}
          </Card>
          <Card>
            <h2 className="text-base font-bold">Recent weeks</h2>
            {recent.length === 0 ? <p className="mt-2 text-sm text-secondary">Nothing yet.</p> : (
              <ul className="mt-2 space-y-1.5">
                {recent.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2">
                    <Link href={`/weekly?week=${weekKey(row.weekStart)}`} className="text-sm font-semibold text-text">{weekLabel(row.weekStart)}</Link>
                    <Badge tone={row.status === "reviewed" ? "success" : row.status === "submitted" ? "yellow" : "neutral"}>{row.status === "reviewed" ? "Reviewed" : row.status === "submitted" ? "Submitted" : "Draft"}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
