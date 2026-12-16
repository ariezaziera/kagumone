import { and, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications, people, weeklyReports } from "@/lib/db/schema";
import { isReminderDay, weekStartOf } from "@/lib/weekly-rules";
import { notify } from "@/lib/services/records";

/**
 * On Fridays, asks every active person with no submitted report for this week to write one.
 * Runs from the daily cron. A person is reminded once per week, even if the cron runs twice.
 */
export async function sendWeeklyReminders(now: Date = new Date()) {
  if (!isReminderDay(now)) return 0;
  const weekStart = weekStartOf(now);
  const [active, handedIn, alreadyReminded] = await Promise.all([
    db.select({ id: people.id }).from(people).where(eq(people.organizationalStatus, "active")),
    db
      .select({ personId: weeklyReports.personId })
      .from(weeklyReports)
      .where(and(eq(weeklyReports.weekStart, weekStart), inArray(weeklyReports.status, ["submitted", "reviewed"]))),
    db
      .select({ personId: notifications.personId })
      .from(notifications)
      .where(and(eq(notifications.kind, "weekly_reminder"), gte(notifications.createdAt, weekStart))),
  ]);
  const skip = new Set([...handedIn.map((row) => row.personId), ...alreadyReminded.map((row) => row.personId)]);
  let sent = 0;
  for (const person of active) {
    if (skip.has(person.id)) continue;
    await notify({
      personId: person.id,
      title: "Weekly report",
      body: "Your report for this week is not submitted yet.",
      href: "/weekly",
      kind: "weekly_reminder",
    });
    sent += 1;
  }
  return sent;
}
