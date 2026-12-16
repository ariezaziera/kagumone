// Pure performance facts. Counts, dates and averages only: no score, no weighting, no ranking.

export type Range = { start: Date | null; end: Date | null };

export type PerfTask = { id: string; assigneeId: string | null; status: string; officialDeadline: Date | null; assignedAt: Date | null; createdAt: Date };
export type PerfCompletion = { taskId: string; completedById: string; overdueDays: number; submittedAt: Date | null; createdAt: Date };
export type PerfContent = { id: string; creatorId: string | null; ownerId: string | null; createdAt: Date };
export type PerfQc = { contentId: string; status: string; createdAt: Date };
export type PerfExtension = { requesterId: string; status: string; createdAt: Date };

export function inRange(value: Date | null | undefined, range: Range) {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (range.start && time < range.start.getTime()) return false;
  if (range.end && time > range.end.getTime()) return false;
  return true;
}

export type PerformanceFacts = {
  tasks: { assigned: number; completed: number; awaitingReview: number; onTime: number; late: number; averageLateDays: number | null; stillOverdue: number };
  content: { involved: number; reviewed: number; passedFirstReview: number; neededCorrections: number };
  extensions: { requested: number; approved: number; rejected: number; pending: number };
};

export function summarizePerson(
  personId: string,
  data: { tasks: PerfTask[]; completions: PerfCompletion[]; contents: PerfContent[]; qc: PerfQc[]; extensions: PerfExtension[] },
  range: Range,
  now: Date = new Date(),
): PerformanceFacts {
  // A task belongs to the period it was assigned in (or created in, when never assigned).
  const mine = data.tasks.filter((task) => task.assigneeId === personId && inRange(task.assignedAt ?? task.createdAt, range));
  const ids = new Set(mine.map((task) => task.id));
  const latest = new Map<string, PerfCompletion>();
  for (const row of data.completions) {
    if (row.completedById !== personId || !ids.has(row.taskId)) continue;
    const current = latest.get(row.taskId);
    if (!current || new Date(row.createdAt) > new Date(current.createdAt)) latest.set(row.taskId, row);
  }
  const done = mine.filter((task) => task.status === "completed");
  const withRecord = done.map((task) => latest.get(task.id)).filter((row): row is PerfCompletion => Boolean(row));
  const lateRows = withRecord.filter((row) => row.overdueDays > 0);
  const stillOverdue = mine.filter(
    (task) => task.status !== "completed" && task.status !== "submitted" && task.status !== "draft" && task.officialDeadline && new Date(task.officialDeadline) < now,
  ).length;

  const myContents = data.contents.filter((item) => (item.creatorId === personId || item.ownerId === personId) && inRange(item.createdAt, range));
  let reviewed = 0;
  let passedFirst = 0;
  let corrected = 0;
  for (const item of myContents) {
    const first = data.qc.filter((row) => row.contentId === item.id).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())[0];
    if (!first) continue;
    reviewed += 1;
    if (first.status === "passed") passedFirst += 1;
    else if (first.status === "corrections") corrected += 1;
  }

  const asked = data.extensions.filter((row) => row.requesterId === personId && inRange(row.createdAt, range));
  return {
    tasks: {
      assigned: mine.filter((task) => task.status !== "draft").length,
      completed: done.length,
      awaitingReview: mine.filter((task) => task.status === "submitted").length,
      onTime: withRecord.length - lateRows.length,
      late: lateRows.length,
      averageLateDays: lateRows.length === 0 ? null : Math.round((lateRows.reduce((sum, row) => sum + row.overdueDays, 0) / lateRows.length) * 10) / 10,
      stillOverdue,
    },
    content: { involved: myContents.length, reviewed, passedFirstReview: passedFirst, neededCorrections: corrected },
    extensions: {
      requested: asked.length,
      approved: asked.filter((row) => row.status === "approved").length,
      rejected: asked.filter((row) => row.status === "rejected").length,
      pending: asked.filter((row) => row.status === "pending").length,
    },
  };
}

/** Review queue facts: how many are waiting, how they were decided, and how long they waited. */
export function reviewSummary(rows: { status: string; decision: string | null; createdAt: Date; decidedAt: Date | null }[], now: Date = new Date()) {
  const real = rows.filter((row) => row.decision !== "superseded");
  const pending = real.filter((row) => row.status === "pending");
  const decided = real.filter((row) => row.status !== "pending" && row.decidedAt);
  const days = (from: Date, to: Date) => Math.max(0, (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);
  const waits = [...pending.map((row) => days(row.createdAt, now)), ...decided.map((row) => days(row.createdAt, row.decidedAt as Date))];
  return {
    pending: pending.length,
    accepted: decided.filter((row) => row.decision === "accepted").length,
    returned: decided.filter((row) => row.decision === "returned").length,
    averageDaysWaiting: waits.length === 0 ? null : Math.round((waits.reduce((a, b) => a + b, 0) / waits.length) * 10) / 10,
  };
}
