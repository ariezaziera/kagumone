import { NextRequest, NextResponse } from "next/server";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { toCsv } from "@/lib/utils";
import { isDirectoryPerson, listContents, listEquipment, listKpi, listPeople, listProjects, listTasks, listTime } from "@/lib/queries";
import { isTaskOverdue } from "@/lib/permissions";
import { listPeriods, loadPerformanceData, resolvePeriod } from "@/lib/services/performance";
import { summarizePerson } from "@/lib/performance-rules";
import { recordAudit } from "@/lib/services/records";
import { db } from "@/lib/db";
import { weeklyReports } from "@/lib/db/schema";
import { inArray } from "drizzle-orm";
import { weekKey } from "@/lib/weekly-rules";

export async function GET(request: NextRequest, { params }: { params: Promise<{ resource: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(ctx, "reports:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { resource } = await params;
  let rows: Record<string, unknown>[] = [];
  if (resource === "projects") rows = await listProjects();
  else if (resource === "tasks") rows = await listTasks();
  else if (resource === "overdue") rows = (await listTasks()).filter((t) => isTaskOverdue(t));
  else if (resource === "team") rows = (await listPeople()).filter(isDirectoryPerson);
  else if (resource === "content") rows = await listContents();
  else if (resource === "equipment") rows = await listEquipment();
  else if (resource === "kpi") rows = (await listKpi()).targets;
  else if (resource === "time") rows = await listTime();
  else if (resource === "weekly") {
    const names = new Map((await listPeople()).map((p) => [p.id, p.fullName]));
    const reports = await db.select().from(weeklyReports).where(inArray(weeklyReports.status, ["submitted", "reviewed"]));
    rows = reports
      .filter((r) => names.has(r.personId))
      .map((r) => ({ person: names.get(r.personId), week_starting: weekKey(r.weekStart), status: r.status, done: r.accomplishments, next_week: r.nextPlans, blockers: r.blockers ?? "", other: r.notes ?? "", reviewed_by: r.reviewedById ? names.get(r.reviewedById) ?? "" : "", review_comment: r.reviewComment ?? "" }));
  } else if (resource === "performance") {
    const { periodId, range } = resolvePeriod(request.nextUrl.searchParams.get("period") ?? undefined, await listPeriods());
    const [data, directory] = await Promise.all([loadPerformanceData(), listPeople()]);
    rows = directory.filter(isDirectoryPerson).map((p) => {
      const f = summarizePerson(p.id, data, range);
      return {
        person: p.fullName,
        period: periodId,
        tasks_assigned: f.tasks.assigned,
        tasks_completed: f.tasks.completed,
        completed_on_time: f.tasks.onTime,
        completed_late: f.tasks.late,
        average_days_late: f.tasks.averageLateDays ?? "",
        still_overdue: f.tasks.stillOverdue,
        content_involved: f.content.involved,
        content_reviewed: f.content.reviewed,
        passed_first_review: f.content.passedFirstReview,
        needed_corrections: f.content.neededCorrections,
        extensions_requested: f.extensions.requested,
        extensions_approved: f.extensions.approved,
        extensions_rejected: f.extensions.rejected,
      };
    });
    await recordAudit({ actorId: ctx.person.id, action: "performance.exported", entityType: "report", entityId: "performance", newValue: { period: periodId, people: rows.length } });
  } else if (resource === "workload") {
    const tasks = await listTasks();
    const people = (await listPeople()).filter(isDirectoryPerson);
    rows = people.map((p) => ({
      person: p.fullName,
      active: tasks.filter((t) => t.assigneeId === p.id && t.status !== "completed").length,
    }));
  } else {
    return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  }
  const csv = toCsv(rows as Record<string, unknown>[]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${resource}.csv"`,
    },
  });
}
