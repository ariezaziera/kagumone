// Pure week rules. A report week runs Monday 00:00 to Sunday 23:59 in Malaysia (UTC+8, no daylight saving).
// Done with fixed arithmetic so the result does not depend on the server's own time zone.

const KL_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The instant the report week containing `date` begins. */
export function weekStartOf(date: Date): Date {
  const local = new Date(date.getTime() + KL_OFFSET_MS);
  const dayFromMonday = (local.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dayFromMonday) - KL_OFFSET_MS);
}

export function weekEndOf(start: Date): Date {
  return new Date(start.getTime() + 7 * DAY_MS - 1);
}

export function shiftWeek(start: Date, weeks: number): Date {
  return new Date(start.getTime() + weeks * 7 * DAY_MS);
}

/** "2026-12-14" for the Monday that starts the week, in Malaysia. Used in links. */
export function weekKey(start: Date): string {
  const local = new Date(start.getTime() + KL_OFFSET_MS);
  return local.toISOString().slice(0, 10);
}

/** Reads a week from a link. Any date inside a week gives that week. Bad input gives null. */
export function parseWeekKey(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return weekStartOf(parsed);
}

/** Reports can be written for this week and earlier ones, never for a week that has not started. */
export function canReportWeek(start: Date, now: Date = new Date()): boolean {
  return start.getTime() <= weekStartOf(now).getTime();
}

export function reportReady(input: { accomplishments: string; nextPlans: string }) {
  const missing: string[] = [];
  if (input.accomplishments.trim().length < 3) missing.push("What was done this week");
  if (input.nextPlans.trim().length < 3) missing.push("What is planned for next week");
  return missing;
}
