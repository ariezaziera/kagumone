import { getAuthContext } from "@/lib/auth/context";
import { dashboardData } from "@/lib/queries";
import { Badge, EmptyState, buttonClass, statusTone } from "@/components/ui";
import { formatDate, formatDateTime, readableLabel } from "@/lib/utils";
import { CONTENT_STAGES } from "@/lib/permissions";
import { NoticeCarousel } from "@/components/notice-carousel";
import { historyHref } from "@/components/record-files";
import { AlertTriangle, ArrowUpRight, Bell, CalendarDays, Clapperboard, FolderKanban, History, ListChecks, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

// Pipeline segment colours, in order of appearance.
const SEGMENTS = ["bg-primary", "bg-[#f59e0b]", "bg-[#0fa394]", "bg-[#7c5cf0]", "bg-[#3b82f6]", "bg-charcoal"];

type Tone = "red" | "amber" | "teal" | "violet" | "blue";

function greeting(now = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", hourCycle: "h23" }).format(now),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function isSameLocalDay(value: Date | string | null | undefined, now = new Date()) {
  if (!value) return false;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  return fmt.format(date) === fmt.format(now);
}

function deadlineParts(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return {
    month: new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", month: "short" }).format(date),
    day: new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric" }).format(date),
  };
}

function workSentence(inProgress: number, waiting: number, overdue: number) {
  const parts = [
    inProgress ? `${inProgress} in progress` : "",
    waiting ? `${waiting} waiting for acknowledgement` : "",
    overdue ? `${overdue} overdue` : "",
  ].filter(Boolean);
  if (parts.length === 0) return "No assigned work is in progress, waiting for acknowledgement, or overdue.";
  if (parts.length === 1) return `You have ${parts[0]}.`;
  return `You have ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

function Panel({ title, note, icon: Icon, tone, href, action, children }: { title: string; note: string; icon: LucideIcon; tone: Tone; href: string; action: string; children: React.ReactNode }) {
  return (
    <section className={`kagum-panel tone-${tone} rounded-[28px] p-5 shadow-[var(--shadow-card)] sm:p-6`}>
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 -rotate-3 items-center justify-center rounded-[16px] bg-(--tone) text-white">
          <Icon size={19} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-extrabold leading-tight tracking-tight">{title}</h2>
          <p className="truncate text-xs text-muted">{note}</p>
        </div>
        <Link className="shrink-0 rounded-full bg-(--tone-soft) px-3.5 py-1.5 text-xs font-semibold text-(--tone-ink) transition-colors hover:bg-(--tone-ink) hover:text-white" href={href}>
          {action}
        </Link>
      </div>
      {children}
    </section>
  );
}

function MiniStat({ href, label, value, icon: Icon, tone, alert = false }: { href: string; label: string; value: number; icon: LucideIcon; tone: Tone; alert?: boolean }) {
  return (
    <Link href={href} className={`kagum-mini tone-${tone} ${alert ? "kagum-mini-alert" : ""}`}>
      <span className="kagum-mini-icon">
        <Icon size={18} aria-hidden />
      </span>
      <span className="text-3xl font-extrabold leading-none sm:order-last sm:ml-auto sm:text-4xl">{value}</span>
      <span className="text-xs font-semibold leading-snug sm:text-sm">{label}</span>
    </Link>
  );
}

export default async function DashboardPage() {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const data = await dashboardData(ctx.person.id);
  const date = new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
  const name = ctx.person.preferredName ?? ctx.person.fullName;
  const dueToday = data.upcoming.filter((task) => isSameLocalDay(task.officialDeadline)).length;
  const stageCounts = data.contentPipeline.reduce<Record<string, number>>((counts, item) => {
    counts[item.stage] = (counts[item.stage] ?? 0) + 1;
    return counts;
  }, {});
  const known = new Set<string>(CONTENT_STAGES);
  const pipeline = [
    ...CONTENT_STAGES.filter((stage) => stageCounts[stage]),
    ...Object.keys(stageCounts).filter((stage) => !known.has(stage)),
  ].map((stage) => ({ stage, count: stageCounts[stage] ?? 0 }));
  const pipelineTotal = pipeline.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="space-y-6">
      <section className="grid gap-3 lg:grid-cols-12 lg:gap-4">
        <div className="kagum-welcome relative overflow-hidden rounded-[32px] p-5 sm:p-8 lg:col-span-8">
          <div className="relative z-10 flex h-full flex-col text-center sm:max-w-[58%] sm:text-left">
            <p className="text-xs font-semibold text-primary">{date}</p>
            <h1 className="mt-2 text-[28px] font-extrabold leading-[1.1] tracking-tight sm:text-[42px]">
              {greeting()},<br />
              <span className="text-primary">{name}</span>
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-secondary">
              {workSentence(data.inProgress.length, data.pendingAck.length, data.overdue.length)}
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2 sm:mt-auto sm:flex sm:flex-wrap sm:pt-6">
              <Link className={buttonClass("primary", "whitespace-nowrap max-sm:px-2")} href="/my-tasks">
                My tasks
              </Link>
              <Link className={buttonClass("secondary", "whitespace-nowrap max-sm:px-2")} href="/calendar">
                Calendar
              </Link>
              <Link className={buttonClass("secondary", "whitespace-nowrap max-sm:px-2")} href="/projects">
                Projects
              </Link>
            </div>
          </div>
          <Image
            src="/dashboard-art.png"
            alt=""
            width={1024}
            height={1024}
            priority
            sizes="(min-width: 640px) 340px, 150px"
            className="kagum-welcome-art"
          />
        </div>

        <Link href="/my-tasks" className="kagum-focus flex flex-col rounded-[32px] p-6 text-white sm:p-7 lg:col-span-4">
          <span className="relative z-10 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">My open tasks</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-text">
              <ArrowUpRight size={18} aria-hidden />
            </span>
          </span>
          <span className="relative z-10 mt-1 text-5xl font-extrabold leading-none tracking-tight lg:mt-2 lg:text-7xl">{data.myTaskCount}</span>
          <span className="relative z-10 mt-1 text-xs text-white/70">Assigned to you and not completed.</span>
          <span className="relative z-10 mt-4 grid grid-cols-3 gap-2 text-sm lg:mt-auto lg:grid-cols-1 lg:pt-5">
            {[
              { label: "In progress", value: data.inProgress.length, dot: "bg-[#2dd4bf]" },
              { label: "To acknowledge", value: data.pendingAck.length, dot: "bg-[#fbbf24]" },
              { label: "Overdue", value: data.overdue.length, dot: "bg-[#ff5a60]" },
            ].map((row) => (
              <span key={row.label} className="flex flex-col-reverse gap-0.5 rounded-[18px] bg-white/10 px-3 py-2 lg:flex-row lg:items-center lg:justify-between lg:rounded-full lg:px-4">
                <span className="text-[11px] leading-snug text-white/80 lg:text-sm lg:text-white">
                  <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${row.dot}`} aria-hidden />
                  {row.label}
                </span>
                <span className="text-lg font-bold leading-tight lg:text-sm">{row.value}</span>
              </span>
            ))}
          </span>
        </Link>

        <div className="grid grid-cols-3 gap-3 lg:col-span-12 lg:gap-4">
          <MiniStat href={dueToday > 0 ? "/my-tasks#due-today" : "/my-tasks"} label="Due today" value={dueToday} icon={CalendarDays} tone="amber" />
          <MiniStat href="/my-tasks#overdue" label="Overdue" value={data.overdue.length} icon={AlertTriangle} tone="red" alert={data.overdue.length > 0} />
          <MiniStat href="/projects" label="Active projects" value={data.activeProjects.length} icon={FolderKanban} tone="teal" />
        </div>
      </section>

      <NoticeCarousel
        notices={data.notices.map((notice) => ({
          id: notice.id,
          title: notice.title,
          body: notice.body,
          kind: notice.kind,
          requiresParticipation: Boolean(notice.requiresParticipation),
        }))}
      />

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <Panel title="Today's work" note="Assigned to you" icon={ListChecks} tone="teal" href="/my-tasks" action="My tasks">
            {data.inProgress.length === 0 ? (
              <EmptyState plain title="You're all caught up" body="No assigned tasks are in progress right now." illustration="caught-up" />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.inProgress.slice(0, 6).map((task) => (
                  <li key={task.id} data-record="" className="kagum-row">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-(--tone)" aria-hidden />
                    <Link className="min-w-0 flex-1 font-semibold text-text hover:text-primary" href={`/tasks/${task.id}`}>
                      {task.title}
                    </Link>
                    <Badge tone={statusTone(task.status)}>{task.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
            {data.pendingAck.length > 0 ? (
              <Link href="/my-tasks" className="kagum-nudge mt-3 flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5 text-sm text-white">
                <span className="font-semibold">{data.pendingAck.length} waiting for acknowledgement</span>
                <span className="rounded-full bg-white px-3.5 py-1 text-xs font-bold text-primary">Open</span>
              </Link>
            ) : null}
          </Panel>

          <Panel title="Content pipeline" note="Production" icon={Clapperboard} tone="violet" href="/content" action="Content">
            {data.contentPipeline.length === 0 ? (
              <EmptyState plain title="No content records" body="Create content to track planning through publishing." illustration="content" />
            ) : (
              <>
                <div className="mt-1 flex h-4 gap-1 overflow-hidden rounded-full" aria-hidden>
                  {pipeline.map((item, index) => (
                    <span key={item.stage} className={`min-w-3 rounded-full ${SEGMENTS[index % SEGMENTS.length]}`} style={{ flexGrow: item.count / pipelineTotal }} />
                  ))}
                </div>
                <ul className="mt-3 flex flex-wrap gap-2 text-xs">
                  {pipeline.map((item, index) => (
                    <li key={item.stage} className="flex items-center gap-2 rounded-full bg-canvas px-3 py-1.5">
                      <span className={`h-2.5 w-2.5 rounded-full ${SEGMENTS[index % SEGMENTS.length]}`} aria-hidden />
                      <span className="font-semibold">{readableLabel(item.stage)}</span>
                      <span className="text-muted">{item.count}</span>
                    </li>
                  ))}
                </ul>
                <ul className="mt-2 divide-y divide-border text-sm">
                  {data.contentPipeline.slice(0, 6).map((item) => (
                    <li key={item.id} data-record="" className="kagum-row">
                      <Link className="min-w-0 flex-1 font-semibold text-text hover:text-primary" href={`/content/${item.id}`}>
                        {item.title}
                      </Link>
                      <Badge tone={statusTone(item.stage)}>{item.stage}</Badge>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>

          <Panel title="Recent activity" note="Record" icon={History} tone="blue" href="/activity" action="History">
            {data.activity.length === 0 ? (
              <EmptyState plain title="No activity yet" body="Operational events will be recorded here." illustration="none" />
            ) : (
              <ol className="kagum-timeline text-sm">
                {data.activity.map((entry) => {
                  const href = historyHref(entry.entityType, entry.entityId);
                  return (
                    <li key={entry.id} data-record="" data-sort={entry.createdAt ? new Date(entry.createdAt).toISOString() : ""}>
                      {href ? (
                        <Link className="block font-semibold text-text hover:text-primary" href={href}>
                          {entry.summary}
                        </Link>
                      ) : (
                        <span className="block font-semibold text-text">{entry.summary}</span>
                      )}
                      <span className="text-xs text-muted">{formatDateTime(entry.createdAt)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
          <Panel title="Coming up" note="Official deadlines" icon={CalendarDays} tone="amber" href="/calendar" action="Calendar">
            {data.upcoming.length === 0 ? (
              <EmptyState plain title="No upcoming deadlines" body="Assigned tasks with official deadlines will appear here." />
            ) : (
              <ul className="space-y-2 text-sm">
                {data.upcoming.map((task) => {
                  const parts = deadlineParts(task.officialDeadline);
                  const today = isSameLocalDay(task.officialDeadline);
                  return (
                    <li key={task.id} data-record="" data-sort={task.officialDeadline ? new Date(task.officialDeadline).toISOString() : ""} className={`flex items-center gap-3 rounded-[20px] p-2.5 ${today ? "bg-primary-light" : "bg-(--tone-soft)"}`}>
                      <span className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[16px] ${today ? "bg-primary text-white" : "bg-surface text-(--tone-ink)"}`}>
                        <span className="text-[10px] font-bold uppercase leading-none">{parts?.month ?? "—"}</span>
                        <span className="text-xl font-extrabold leading-tight">{parts?.day ?? "—"}</span>
                      </span>
                      <span className="min-w-0">
                        <Link className="block font-semibold text-text hover:text-primary" href={`/tasks/${task.id}`}>
                          {task.title}
                        </Link>
                        <span className="text-xs text-muted">{today ? "Due today" : formatDate(task.officialDeadline)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Notifications" note="For you" icon={Bell} tone="red" href="/notifications" action="View all">
            {data.notifications.length === 0 ? (
              <EmptyState plain title="All quiet here" body="You don't have any new notifications." illustration="quiet" />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.notifications.map((notice) => (
                  <li key={notice.id} data-record="" data-sort={notice.createdAt ? new Date(notice.createdAt).toISOString() : ""} className="kagum-row items-start">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary">
                      <Bell size={15} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <Link className="block font-semibold text-text hover:text-primary" href={notice.href || "/notifications"}>
                        {notice.title}
                      </Link>
                      <span className="block text-xs leading-relaxed text-muted">{notice.body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
