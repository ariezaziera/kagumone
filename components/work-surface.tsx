import Image from "next/image";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Illustration, type IllustrationName } from "@/components/illustrations";
import { Badge, buttonClass, statusTone } from "@/components/ui";
import { TASK_STATUSES, isTaskOverdue } from "@/lib/permissions";
import { cn, formatDate, readableLabel } from "@/lib/utils";

const DISPLAY_TZ = "Asia/Kuala_Lumpur";

export const STATUS_FACE: Record<string, { wash: string; ink: string; bar: string; ring: string }> = {
  draft: { wash: "bg-charcoal-soft", ink: "text-charcoal", bar: "bg-charcoal", ring: "ring-charcoal/30" },
  pending_acknowledgement: { wash: "bg-yellow-soft", ink: "text-warning", bar: "bg-yellow", ring: "ring-yellow/50" },
  acknowledged: { wash: "bg-blue-soft", ink: "text-info", bar: "bg-blue", ring: "ring-blue/40" },
  in_progress: { wash: "bg-purple-soft", ink: "text-purple", bar: "bg-purple", ring: "ring-purple/40" },
  submitted: { wash: "bg-orange-soft", ink: "text-orange", bar: "bg-orange", ring: "ring-orange/40" },
  completed: { wash: "bg-green-soft", ink: "text-success", bar: "bg-green", ring: "ring-green/40" },
};

export function statusFace(status: string) {
  return STATUS_FACE[status] ?? { wash: "bg-canvas", ink: "text-charcoal", bar: "bg-charcoal", ring: "ring-border" };
}

export function priorityBar(priority: string) {
  if (priority === "urgent" || priority === "high") return "bg-primary";
  if (priority === "low") return "bg-charcoal";
  return "bg-yellow";
}

export function displayDay(value: Date | string | number | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-MY", {
    timeZone: DISPLAY_TZ,
    month: "short",
    day: "numeric",
  }).formatToParts(date);
  return {
    month: parts.find((part) => part.type === "month")?.value ?? "",
    day: parts.find((part) => part.type === "day")?.value ?? "",
  };
}

export function isSameDisplayDay(value: Date | string | null | undefined, now = new Date()) {
  if (!value) return false;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TZ });
  return fmt.format(date) === fmt.format(now);
}

// Pages pass a wash class; it picks the section's side accent.
function toneFor(wash: string) {
  if (wash.includes("yellow") || wash.includes("orange")) return "tone-amber";
  if (wash.includes("green")) return "tone-teal";
  if (wash.includes("purple")) return "tone-violet";
  if (wash.includes("blue")) return "tone-blue";
  if (wash.includes("pink")) return "tone-pink";
  return "tone-red";
}

export function WorkHero({
  art,
  illustration,
  kicker,
  title,
  description,
  artWash = "bg-yellow-soft",
  actions,
}: {
  /** File name in public/art; falls back to the drawn illustration. */
  art?: string;
  illustration: IllustrationName;
  kicker: string;
  title: string;
  description: string;
  artWash?: string;
  actions?: React.ReactNode;
}) {
  return (
    <section className={cn("kagum-page-hero rounded-[32px] px-5 py-6 sm:px-8 sm:py-7", toneFor(artWash))}>
      <div className="relative z-10 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <p className="inline-block rounded-full bg-(--tone) px-3 py-1 text-xs font-bold text-white">{kicker}</p>
          <h1 className="mt-3 text-[26px] font-extrabold leading-[1.15] tracking-tight text-text sm:text-4xl">{title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-secondary">{description}</p>
          {actions ? <div className="mt-5 flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        {art ? (
          <span className="relative -mx-2 -mt-3 block h-48 shrink-0 overflow-hidden rounded-[24px] bg-[#f8f3f1] sm:m-0 sm:h-44 sm:w-44 sm:rotate-3 sm:rounded-[32px] sm:border-4 sm:border-white sm:shadow-[var(--shadow-lift)] lg:mr-6 lg:h-52 lg:w-52">
            <Image src={`/art/${art}.png`} alt="" fill priority sizes="(min-width: 640px) 220px, 360px" className="object-contain sm:object-cover" />
          </span>
        ) : (
          <span className="hidden shrink-0 rotate-3 rounded-[28px] bg-surface px-4 py-3 shadow-[var(--shadow-lift)] md:flex">
            <Illustration name={illustration} className="h-28 w-44" />
          </span>
        )}
      </div>
    </section>
  );
}

export function Metric({
  label,
  value,
  note,
  icon: Icon,
  wash,
  href,
  valueClass,
}: {
  label: string;
  value: number;
  note: string;
  icon: LucideIcon;
  wash: string;
  ink: string;
  href?: string;
  valueClass?: string;
}) {
  const body = (
    <>
      <span className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 -rotate-3 items-center justify-center rounded-[14px] bg-(--tone) text-white sm:h-11 sm:w-11">
          <Icon size={19} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className={cn("block text-2xl font-extrabold leading-none sm:text-3xl", valueClass ?? "text-text")}>{value}</span>
          <span className="mt-1 block text-xs font-bold leading-tight text-text sm:text-sm">{label}</span>
        </span>
      </span>
      <span className="mt-2 hidden text-xs leading-relaxed text-muted sm:block">{note}</span>
    </>
  );
  const className = cn("kagum-metric flex h-full flex-col rounded-[22px] p-3 shadow-[var(--shadow-card)] sm:p-4", toneFor(wash));
  if (href) {
    return (
      <Link href={href} className={cn(className, "kagum-lift")}>
        {body}
      </Link>
    );
  }
  return <div className={className}>{body}</div>;
}

export function ViewPills({
  items,
}: {
  items: { key: string; href: string; label: string; active: boolean; count: number }[];
}) {
  return (
    <div className="flex w-full gap-1 overflow-x-auto rounded-full bg-surface p-1.5 shadow-[var(--shadow-card)]">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors",
            item.active ? "bg-primary text-white shadow-[0_8px_18px_-8px_rgb(215_25_32/70%)]" : "text-secondary hover:bg-canvas hover:text-text",
          )}
        >
          {item.label}
          <span
            className={cn(
              "rounded-full px-1.5 text-[11px] leading-5",
              item.active ? "bg-white/20 text-white" : "bg-canvas text-charcoal",
            )}
          >
            {item.count}
          </span>
        </Link>
      ))}
    </div>
  );
}

export function StatusRail({
  counts,
  hrefFor,
}: {
  counts: Record<string, number>;
  hrefFor?: (status: string) => string;
}) {
  const total = TASK_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  return (
    <div className="rounded-[28px] bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-primary">Official status</p>
          <p className="text-sm font-semibold text-text">How the work is moving</p>
        </div>
        <p className="text-xs text-secondary">{total} on this board</p>
      </div>
      <div className="flex gap-1 overflow-x-auto pb-1">
        {TASK_STATUSES.map((status) => {
          const face = statusFace(status);
          const count = counts[status] ?? 0;
          const width = total === 0 ? 0 : Math.max(count === 0 ? 0 : 8, Math.round((count / total) * 100));
          const inner = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", face.bar)} />
                <span className="text-sm font-bold tabular-nums text-text">{count}</span>
              </span>
              <span className="mt-1 block text-[11px] font-semibold leading-snug text-secondary">{readableLabel(status)}</span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-canvas">
                <span className={cn("block h-full rounded-full", face.bar)} style={{ width: `${width}%` }} />
              </span>
            </>
          );
          const className = "min-w-[8.5rem] flex-1 rounded-[20px] bg-canvas px-3.5 py-3";
          return hrefFor ? (
            <Link key={status} href={hrefFor(status)} className={cn(className, "hover:bg-charcoal-soft")}>
              {inner}
            </Link>
          ) : (
            <div key={status} className={className}>
              {inner}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StatusStepper({ status }: { status: string }) {
  const current = TASK_STATUSES.indexOf(status as (typeof TASK_STATUSES)[number]);
  return (
    <ol className="flex gap-2 overflow-x-auto pb-1">
      {TASK_STATUSES.map((step, index) => {
        const face = statusFace(step);
        const state = current < 0 ? "upcoming" : index < current ? "done" : index === current ? "current" : "upcoming";
        return (
          <li
            key={step}
            className={cn(
              "min-w-[7.5rem] flex-1 rounded-[20px] border px-3.5 py-2.5",
              state === "current" ? cn("border-transparent", face.wash) : "border-border bg-surface",
              state === "upcoming" && "opacity-70",
            )}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className={cn("mb-1 block h-1.5 w-8 rounded-full", state === "upcoming" ? "bg-border" : face.bar)} />
            <span className="block text-[11px] font-semibold leading-snug text-text">{readableLabel(step)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function DeadlineStamp({
  value,
  overdue = false,
  size = "md",
}: {
  value: Date | string | null | undefined;
  overdue?: boolean;
  size?: "sm" | "md";
}) {
  const parts = displayDay(value);
  const box = size === "sm" ? "h-11 w-11 rounded-[14px]" : "h-14 w-14 rounded-[24px]";
  if (!parts) {
    return (
      <span className={cn("flex shrink-0 flex-col items-center justify-center border border-dashed border-border bg-canvas text-[10px] font-semibold uppercase tracking-wide text-muted", box)}>
        No date
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 flex-col overflow-hidden border text-center",
        box,
        overdue ? "border-error/30 bg-error-soft" : "border-border bg-surface",
      )}
    >
      <span className={cn("px-1 py-0.5 text-[10px] font-bold uppercase tracking-wide", overdue ? "bg-error text-white" : "bg-charcoal text-white")}>
        {parts.month}
      </span>
      <span className={cn("flex flex-1 items-center justify-center font-bold leading-none", size === "sm" ? "text-sm" : "text-lg", overdue ? "text-error" : "text-text")}>
        {parts.day}
      </span>
    </span>
  );
}

type TaskCardInput = {
  id: string;
  title: string;
  status: string;
  priority: string;
  officialDeadline: Date | string | null;
  description?: string | null;
  category?: string | null;
};

export function taskCard({
  task,
  assignee,
  project,
  hint,
}: {
  task: TaskCardInput;
  assignee?: string | null;
  project?: string | null;
  hint?: string;
}) {
  const overdue = isTaskOverdue(task);
  const meta = [assignee, project, task.category ? readableLabel(task.category) : null].filter(Boolean);
  const search = [task.title, task.status, task.priority, assignee, project, task.category, task.description, overdue ? "overdue" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <article
      key={task.id}
      data-record=""
      data-sort={task.officialDeadline ? new Date(task.officialDeadline).toISOString() : ""}
      data-label-text={search}
      className="kagum-lift group relative overflow-hidden rounded-[24px] bg-surface shadow-[var(--shadow-card)]"
    >
      <span className={cn("absolute inset-y-0 left-0 w-1.5", priorityBar(task.priority))} aria-hidden />
      <Link href={`/tasks/${task.id}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3.5 pl-5">
        <DeadlineStamp value={task.officialDeadline} overdue={overdue} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge tone={statusTone(task.status)}>{task.status}</Badge>
            <Badge tone={statusTone(task.priority)}>{task.priority}</Badge>
            {overdue ? <Badge tone="error">Overdue</Badge> : null}
          </span>
          <span className="mt-1.5 block truncate text-base font-bold text-text group-hover:text-primary">{task.title}</span>
          {task.description ? <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-secondary">{task.description}</span> : null}
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary">
            {meta.length ? <span>{meta.join(" · ")}</span> : <span>Unassigned</span>}
            <span className={cn("font-semibold", overdue ? "text-error" : "text-charcoal")}>
              {task.officialDeadline ? formatDate(task.officialDeadline) : "No official deadline"}
            </span>
            {hint ? <span>{hint}</span> : null}
          </span>
        </span>
      </Link>
    </article>
  );
}

export function linkButton(variant: "primary" | "secondary" = "secondary") {
  return buttonClass(variant);
}
