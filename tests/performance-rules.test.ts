import { describe, expect, it } from "vitest";
import { summarizePerson } from "@/lib/performance-rules";

const d = (s: string) => new Date(s);
const none = { start: null, end: null };

describe("performance facts", () => {
  const data = {
    tasks: [
      { id: "t1", assigneeId: "p", status: "completed", officialDeadline: d("2027-01-10"), assignedAt: d("2027-01-01"), createdAt: d("2027-01-01") },
      { id: "t2", assigneeId: "p", status: "completed", officialDeadline: d("2027-01-10"), assignedAt: d("2027-01-02"), createdAt: d("2027-01-02") },
      { id: "t3", assigneeId: "p", status: "in_progress", officialDeadline: d("2027-01-05"), assignedAt: d("2027-01-03"), createdAt: d("2027-01-03") },
      { id: "t4", assigneeId: "p", status: "draft", officialDeadline: null, assignedAt: null, createdAt: d("2027-01-04") },
      { id: "t5", assigneeId: "q", status: "completed", officialDeadline: null, assignedAt: d("2027-01-01"), createdAt: d("2027-01-01") },
      { id: "t6", assigneeId: "p", status: "completed", officialDeadline: null, assignedAt: d("2026-06-01"), createdAt: d("2026-06-01") },
    ],
    completions: [
      { taskId: "t1", completedById: "p", overdueDays: 0, submittedAt: d("2027-01-09"), createdAt: d("2027-01-09") },
      { taskId: "t2", completedById: "p", overdueDays: 3, submittedAt: d("2027-01-13"), createdAt: d("2027-01-13") },
    ],
    contents: [
      { id: "c1", creatorId: "p", ownerId: null, createdAt: d("2027-01-02") },
      { id: "c2", creatorId: "p", ownerId: null, createdAt: d("2027-01-03") },
      { id: "c3", creatorId: "p", ownerId: null, createdAt: d("2027-01-04") },
    ],
    qc: [
      { contentId: "c1", status: "passed", createdAt: d("2027-01-05") },
      { contentId: "c2", status: "corrections", createdAt: d("2027-01-05") },
      { contentId: "c2", status: "passed", createdAt: d("2027-01-08") },
    ],
    extensions: [
      { requesterId: "p", status: "approved", createdAt: d("2027-01-06") },
      { requesterId: "p", status: "pending", createdAt: d("2027-01-07") },
    ],
  };
  const now = d("2027-02-01");

  it("counts tasks without counting drafts or other people", () => {
    const f = summarizePerson("p", data, { start: d("2027-01-01"), end: d("2027-01-31") }, now);
    expect(f.tasks).toEqual({ assigned: 3, completed: 2, onTime: 1, late: 1, averageLateDays: 3, stillOverdue: 1 });
  });
  it("uses the first review only for content", () => {
    const f = summarizePerson("p", data, none, now);
    expect(f.content).toEqual({ involved: 3, reviewed: 2, passedFirstReview: 1, neededCorrections: 1 });
  });
  it("counts extension outcomes", () => {
    expect(summarizePerson("p", data, none, now).extensions).toEqual({ requested: 2, approved: 1, rejected: 0, pending: 1 });
  });
  it("respects the period", () => {
    expect(summarizePerson("p", data, { start: d("2026-05-01"), end: d("2026-07-01") }, now).tasks.assigned).toBe(1);
  });
});
