import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCheck, Clock3, Download, FolderKanban, ListChecks } from "lucide-react";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { listProjects, listTasks } from "@/lib/queries";
import { db } from "@/lib/db";
import { approvals } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { reviewSummary } from "@/lib/performance-rules";
import { EmptyState } from "@/components/ui";
import { Metric, WorkHero, linkButton } from "@/components/work-surface";
import { isTaskOverdue } from "@/lib/permissions";
import { readableLabel } from "@/lib/utils";

const EXPORTS = [
  { key: "projects", note: "Project records." },
  { key: "tasks", note: "Task records." },
  { key: "overdue", note: "Tasks past the official deadline." },
  { key: "content", note: "Content records." },
  { key: "equipment", note: "Equipment records." },
  { key: "kpi", note: "KPI targets." },
  { key: "workload", note: "Each person and their active task count." },
  { key: "time", note: "Recorded time entries, with planned and actual minutes." },
  { key: "weekly", note: "Submitted weekly reports." },
  { key: "team", note: "People records." },
] as const;

export default async function ReportsPage() {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  if (!hasPermission(ctx, "reports:view")) {
    return <EmptyState illustration="search" title="Reports need permission" body="Viewing these counts and CSV files needs the reports permission." />;
  }
  const [projects, tasks, reviewRows] = await Promise.all([listProjects(), listTasks(), db.select().from(approvals).where(eq(approvals.type, "task_completion"))]);
  const reviews = reviewSummary(reviewRows);
  const open = tasks.filter((task) => task.status !== "completed");
  const overdue = tasks.filter((task) => isTaskOverdue(task));
  const summary = `${projects.length} ${projects.length === 1 ? "project" : "projects"}, ${open.length} open ${open.length === 1 ? "task" : "tasks"}, ${overdue.length} past the official deadline. The CSV files use the same records.`;

  return (
    <div className="space-y-5">
      <WorkHero
        art="reports"
        illustration="dashboard"
        kicker="Reports"
        title="Record counts"
        artWash="bg-blue-soft"
        description={summary}
        actions={
          <>
            <a className={linkButton("primary")} href="#export">Export CSV</a>
            <Link className={linkButton()} href="/kpi">KPI</Link>
            <Link className={linkButton()} href="/workload">Workload</Link>
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-3">
        <Metric label="Projects" value={projects.length} note="Project records you can open." icon={FolderKanban} wash="bg-blue-soft" ink="text-info" href="/projects" />
        <Metric label="Open tasks" value={open.length} note="Tasks that are not completed." icon={ListChecks} wash="bg-yellow-soft" ink="text-warning" href="/tasks" />
        <Metric label="Overdue" value={overdue.length} note="Official deadline has passed." icon={AlertTriangle} wash="bg-primary-light" ink="text-primary" href="/tasks?tab=overdue" valueClass={overdue.length > 0 ? "text-error" : "text-text"} />
      </div>
      <section className="space-y-3">
        <div>
          <p className="text-xs font-bold text-primary">Review</p>
          <h2 className="mt-1 text-lg font-bold">Completion reviews</h2>
          <p className="mt-1 max-w-xl text-sm text-secondary">Completion records waiting for a decision, and how earlier ones were decided. Counts only.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Metric label="Waiting" value={reviews.pending} note="Submitted, not yet reviewed." icon={Clock3} wash="bg-yellow-soft" ink="text-warning" href="/approvals?view=pending" />
          <Metric label="Accepted" value={reviews.accepted} note="Reviewed and completed." icon={CheckCheck} wash="bg-green-soft" ink="text-success" href="/approvals?view=decided" />
          <Metric label="Returned" value={reviews.returned} note="Sent back for changes." icon={AlertTriangle} wash="bg-primary-light" ink="text-primary" href="/approvals?view=decided" />
          <Metric label="Average wait" value={reviews.averageDaysWaiting ?? 0} note={reviews.averageDaysWaiting === null ? "Nothing reviewed yet." : "Days from submission to decision, or until now."} icon={Clock3} wash="bg-blue-soft" ink="text-info" />
        </div>
      </section>
      <section id="export" className="space-y-3">
        <div>
          <p className="text-xs font-bold text-primary">Export</p>
          <h2 className="mt-1 text-lg font-bold">CSV files</h2>
          <p className="mt-1 max-w-xl text-sm text-secondary">Each file is the same set of records behind that count. The workload file is the active-task count per person.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {EXPORTS.map((item) => (
            <a key={item.key} href={`/api/export/${item.key}`} className="flex items-start gap-3 rounded-[24px] border border-border bg-surface px-4 py-3.5 shadow-[var(--shadow-card)] hover:bg-canvas">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-blue-soft text-info">
                <Download size={18} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-text">{readableLabel(item.key)}</span>
                <span className="mt-1 block text-xs leading-relaxed text-secondary">{item.note}</span>
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
