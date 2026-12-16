import { describe, expect, it } from "vitest";
import { isReminderDay, weekDue, canReportWeek, parseWeekKey, reportReady, shiftWeek, weekEndOf, weekKey, weekStartOf } from "@/lib/weekly-rules";

describe("weekly rules", () => {
  it("starts the week on Monday, Malaysia time", () => {
    // Wednesday 16 Dec 2026, 02:00 UTC = 10:00 in Malaysia.
    expect(weekKey(weekStartOf(new Date("2026-12-16T02:00:00Z")))).toBe("2026-12-14");
    // Sunday 20 Dec 2026, 15:59 UTC = 23:59 Sunday in Malaysia: still the same week.
    expect(weekKey(weekStartOf(new Date("2026-12-20T15:59:00Z")))).toBe("2026-12-14");
    // Sunday 20 Dec 16:00 UTC = Monday 00:00 in Malaysia: next week.
    expect(weekKey(weekStartOf(new Date("2026-12-20T16:00:00Z")))).toBe("2026-12-21");
  });
  it("covers seven days and shifts by whole weeks", () => {
    const start = weekStartOf(new Date("2026-12-16T02:00:00Z"));
    expect(weekEndOf(start).getTime() - start.getTime()).toBe(7 * 86_400_000 - 1);
    expect(weekKey(shiftWeek(start, -1))).toBe("2026-12-07");
    expect(weekKey(shiftWeek(start, 1))).toBe("2026-12-21");
  });
  it("reads a week from a link", () => {
    expect(weekKey(parseWeekKey("2026-12-17")!)).toBe("2026-12-14");
    expect(parseWeekKey("nope")).toBeNull();
    expect(parseWeekKey(undefined)).toBeNull();
  });
  it("blocks future weeks only", () => {
    const now = new Date("2026-12-16T02:00:00Z");
    expect(canReportWeek(parseWeekKey("2026-12-14")!, now)).toBe(true);
    expect(canReportWeek(parseWeekKey("2026-12-07")!, now)).toBe(true);
    expect(canReportWeek(parseWeekKey("2026-12-21")!, now)).toBe(false);
  });
  it("needs what was done and what is next", () => {
    expect(reportReady({ accomplishments: "Did x", nextPlans: "" })).toEqual(["What is planned for next week"]);
    expect(reportReady({ accomplishments: "Did x", nextPlans: "Do y" })).toEqual([]);
  });

  it("sends reminders on Friday, Malaysia time", () => {
    expect(isReminderDay(new Date("2026-12-18T01:00:00Z"))).toBe(true); // Friday 09:00 in Malaysia
    expect(isReminderDay(new Date("2026-12-17T20:00:00Z"))).toBe(true); // Friday 04:00 in Malaysia
    expect(isReminderDay(new Date("2026-12-18T16:30:00Z"))).toBe(false); // Saturday 00:30 in Malaysia
    expect(isReminderDay(new Date("2026-12-16T02:00:00Z"))).toBe(false);
  });
  it("says which week is due", () => {
    expect(weekKey(weekDue(new Date("2026-12-18T02:00:00Z"))!)).toBe("2026-12-14"); // Friday: this week
    expect(weekKey(weekDue(new Date("2026-12-20T02:00:00Z"))!)).toBe("2026-12-14"); // Sunday: this week
    expect(weekKey(weekDue(new Date("2026-12-21T02:00:00Z"))!)).toBe("2026-12-14"); // Monday: last week
    expect(weekKey(weekDue(new Date("2026-12-22T02:00:00Z"))!)).toBe("2026-12-14"); // Tuesday: last week
    expect(weekDue(new Date("2026-12-16T02:00:00Z"))).toBeNull(); // Wednesday
    expect(weekDue(new Date("2026-12-17T02:00:00Z"))).toBeNull(); // Thursday
  });
});
