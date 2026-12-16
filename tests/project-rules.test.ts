import { describe, expect, it } from "vitest";
import { parseTemplates, phaseProgress, projectSchedule, readTemplates, DEFAULT_PHASE_TEMPLATES, taskProgress } from "@/lib/project-rules";

describe("project rules", () => {
  it("leaves drafts out of task progress", () => {
    const r = taskProgress([{ status: "draft" }, { status: "completed" }, { status: "in_progress" }, { status: "completed" }]);
    expect(r).toEqual({ counted: 3, done: 2, awaitingReview: 0, percent: 67 });
    expect(taskProgress([{ status: "submitted" }, { status: "completed" }])).toMatchObject({ done: 1, awaitingReview: 1, percent: 50 });
    expect(taskProgress([{ status: "draft" }]).percent).toBeNull();
  });
  it("counts completed phases", () => {
    expect(phaseProgress([{ status: "completed" }, { status: "active" }]).percent).toBe(50);
    expect(phaseProgress([]).percent).toBeNull();
  });
  it("flags late only for an open project past its end date", () => {
    const now = new Date("2027-02-01T00:00:00Z");
    expect(projectSchedule({ endAt: "2027-01-01T00:00:00Z", status: "active", now }).late).toBe(true);
    expect(projectSchedule({ endAt: "2027-01-01T00:00:00Z", status: "completed", now }).late).toBe(false);
    expect(projectSchedule({ endAt: "2027-03-01T00:00:00Z", status: "active", now })).toMatchObject({ late: false });
    expect(projectSchedule({ endAt: null, status: "active", now }).daysLeft).toBeNull();
  });
  it("parses templates and falls back to the default", () => {
    expect(parseTemplates("Event: Plan, Run, Review\nbad line\nEvent: dup, x")).toEqual([{ name: "Event", phases: ["Plan", "Run", "Review"] }]);
    expect(readTemplates("garbage")).toEqual(DEFAULT_PHASE_TEMPLATES);
  });
});
