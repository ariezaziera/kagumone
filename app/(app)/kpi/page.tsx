import { Drawer } from "@/components/drawer";
import { inArray } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarRange, Gauge, History, Users } from "lucide-react";
import { db } from "@/lib/db";
import { kpiActuals, kpiHistory } from "@/lib/db/schema";
import { upsertKpiTarget } from "@/lib/actions/core";
import { createKpiPeriod, recordKpiActual, saveKpiConfig } from "@/lib/actions/kpi";
import { kpiPercent, kpiStatus, type KpiStatus } from "@/lib/kpi-rules";
import { loadKpiConfig } from "@/lib/services/kpi";
import { loadDepartments } from "@/lib/services/departments";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { listKpi, listPeople } from "@/lib/queries";
import { ActionForm } from "@/components/action-form";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge, Card, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { RecordList } from "@/components/list-controls";
import { Metric, ViewPills, WorkHero, linkButton } from "@/components/work-surface";
import { formatDate, formatDateTime, readableLabel } from "@/lib/utils";

const STATUS_LABEL: Record<KpiStatus, string> = { on_track: "On track", close: "Close", behind: "Behind", none: "No actual yet" };
const STATUS_TONE: Record<KpiStatus, "success" | "warning" | "error" | "neutral"> = { on_track: "success", close: "warning", behind: "error", none: "neutral" };

export default async function KpiPage({ searchParams }: { searchParams: Promise<{ period?: string; view?: string; dept?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { period = "all", view: viewParam, dept = "" } = await searchParams;
  const canEdit = hasPermission(ctx, "kpi:edit");
  const [{ periods, targets }, peopleRows, deptData, config] = await Promise.all([listKpi(), listPeople(), loadDepartments(), loadKpiConfig()]);
  const people = new Map(peopleRows.map((person) => [person.id, person]));
  const heads = deptData.departments
    .filter((department) => department.status === "active" && department.headId && people.get(department.headId)?.organizationalStatus === "active")
    .map((department) => ({ department, headId: department.headId as string }));
  const headIds = new Set(heads.map((row) => row.headId));
  const view = canEdit ? (viewParam === "all" || viewParam === "dept" ? viewParam : "heads") : "all";
  const scoped = !canEdit
    ? targets.filter((target) => target.personId === ctx.person.id)
    : view === "heads"
      ? targets.filter((target) => headIds.has(target.personId))
      : view === "dept"
        ? targets.filter((target) => deptData.byPerson.get(target.personId)?.id === dept)
        : targets;
  const visible = scoped;
  const categoryOptions = [...new Set([...config.categories, ...targets.map((target) => target.category)])].sort();
  const ids = visible.map((target) => target.id);
  const [historyRows, actualRows] = ids.length
    ? await Promise.all([
        db.select().from(kpiHistory).where(inArray(kpiHistory.targetId, ids)),
        db.select().from(kpiActuals).where(inArray(kpiActuals.targetId, ids)),
      ])
    : [[], []];
  const periodName = new Map(periods.map((item) => [item.id, item]));
  const usedPeriods = periods.filter((item) => visible.some((target) => target.periodId === item.id));
  const filtered = period === "all" ? visible : visible.filter((target) => target.periodId === period);
  const peopleWithTargets = new Set(visible.map((target) => target.personId)).size;
  const withActual = visible.filter((target) => actualRows.some((row) => row.targetId === target.id)).length;
  const summary = visible.length === 0
    ? "No KPI target is recorded yet. A target, a recorded actual, and a change history stay separate."
    : `${visible.length} ${visible.length === 1 ? "target" : "targets"} across ${peopleWithTargets} ${peopleWithTargets === 1 ? "person" : "people"}. ${withActual === 0 ? "No recorded actual yet." : `${withActual} ${withActual === 1 ? "has" : "have"} a recorded actual.`}`;

  return (
    <div className="space-y-5">
      <WorkHero
        art="kpi"
        illustration="kpi"
        kicker="KPI"
        title="Targets"
        artWash="bg-blue-soft"
        description={canEdit ? `${summary} You can set or update a target. Setting your own also needs permission to create a KPI.` : `${summary} These are the targets recorded for you.`}
        actions={
          <>
            {canEdit ? <a className={linkButton("primary")} href="#set-target">Set a target</a> : null}
            <Link className={linkButton()} href="/reports">Reports</Link>
            <Link className={linkButton()} href="/workload">Workload</Link>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Targets" value={visible.length} note="Recorded targets in this view." icon={Gauge} wash="bg-blue-soft" ink="text-info" href="/kpi" />
        <Metric label="People" value={peopleWithTargets} note="People who have at least one target." icon={Users} wash="bg-purple-soft" ink="text-purple" />
        <Metric label="Periods" value={usedPeriods.length} note="Periods that contain a visible target." icon={CalendarRange} wash="bg-orange-soft" ink="text-orange" />
        <Metric label="With an actual" value={withActual} note="A separate actual has been recorded." icon={History} wash="bg-green-soft" ink="text-success" />
      </div>
      <div className="kagum-with-drawer">
        <section className="min-w-0 space-y-4">
          {canEdit ? (
            <ViewPills
              items={[
                { key: "heads", href: "/kpi?view=heads", label: "Department heads", active: view === "heads", count: targets.filter((target) => headIds.has(target.personId)).length },
                { key: "all-people", href: "/kpi?view=all", label: "Everyone", active: view === "all", count: targets.length },
                ...deptData.departments
                  .filter((department) => department.status === "active")
                  .map((department) => ({
                    key: department.id,
                    href: `/kpi?view=dept&dept=${department.id}`,
                    label: department.name,
                    active: view === "dept" && dept === department.id,
                    count: targets.filter((target) => deptData.byPerson.get(target.personId)?.id === department.id).length,
                  })),
              ]}
            />
          ) : null}
          <ViewPills
            items={[
              { key: "all", href: `/kpi${view !== "heads" && canEdit ? `?view=${view}${view === "dept" ? `&dept=${dept}` : ""}` : ""}`, label: "All", active: period === "all", count: visible.length },
              ...usedPeriods.map((item) => ({
                key: item.id,
                href: `/kpi?period=${item.id}${view !== "heads" ? `&view=${view}` : ""}${view === "dept" ? `&dept=${dept}` : ""}`,
                label: item.name,
                active: period === item.id,
                count: visible.filter((target) => target.periodId === item.id).length,
              })),
            ]}
          />
          {filtered.length === 0 ? (
            <EmptyState illustration="kpi" title="No KPI target in this view" body={view === "heads" ? "No department head has a target yet. Set heads in Administration, then set a target for each." : "An actual is recorded separately from the target. Nothing is filled in from task status."} />
          ) : (
            <RecordList className="kagum-records" sortLabel="Updated">
              {filtered.map((target) => {
                const person = people.get(target.personId);
                const span = periodName.get(target.periodId);
                const actuals = actualRows.filter((row) => row.targetId === target.id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                const history = historyRows.filter((row) => row.targetId === target.id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                const latest = actuals[0];
                const percent = kpiPercent(target.targetValue, latest?.actualValue);
                const status = kpiStatus(percent, config.thresholds);
                return (
                  <article
                    key={target.id}
                    data-record=""
                    data-sort={target.updatedAt ? new Date(target.updatedAt).toISOString() : ""}
                    data-label-text={`${person?.fullName ?? ""} ${target.category} ${span?.name ?? ""} ${target.targetValue}`}
                    className="rounded-[24px] border border-border bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]"
                  >
                    <div className="flex items-start gap-3">
                      <PersonAvatar personId={target.personId} name={person?.fullName ?? "Person"} hasPhoto={Boolean(person?.photoStorageKey)} version={person?.updatedAt.getTime()} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-bold text-text">{person?.fullName ?? "Person"}</p>
                        <p className="mt-0.5 text-xs text-secondary">{readableLabel(target.category)} · {span?.name ?? "Period"}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge tone="blue">{target.targetValue} {readableLabel(target.unit)}</Badge>
                        <Badge tone={STATUS_TONE[status]}>{percent === null ? STATUS_LABEL.none : `${percent}% · ${STATUS_LABEL[status]}`}</Badge>
                      </div>
                    </div>
                    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                      <div className="rounded-[12px] bg-canvas px-3 py-2">
                        <dt className="text-xs font-bold text-primary">Target</dt>
                        <dd className="mt-1 text-sm font-semibold">{target.targetValue} {readableLabel(target.unit)}</dd>
                      </div>
                      <div className="rounded-[12px] bg-canvas px-3 py-2">
                        <dt className="text-xs font-bold text-primary">Recorded actual</dt>
                        <dd className="mt-1 text-sm font-semibold">{latest ? `${latest.actualValue} ${readableLabel(target.unit)}` : "None recorded"}</dd>
                        {latest?.evidence ? <dd className="mt-1 text-xs text-secondary">{latest.evidence}</dd> : null}
                        {actuals.length > 1 ? <dd className="mt-1 text-xs text-secondary">{actuals.length} actuals recorded. The latest is shown.</dd> : null}
                      </div>
                    </dl>
                    {span ? (
                      <p className="mt-2 text-xs text-secondary">{formatDate(span.startAt)} — {formatDate(span.endAt)}</p>
                    ) : null}
                    {canEdit ? (
                      <details className="mt-3 rounded-[14px] bg-canvas px-3 py-2">
                        <summary className="cursor-pointer text-sm font-semibold">Record an actual</summary>
                        <div className="mt-3">
                          <ActionForm action={recordKpiActual} submitLabel="Save actual">
                            <input type="hidden" name="targetId" value={target.id} />
                            <Field label="Actual"><Input name="actualValue" type="number" min={0} step={1} required /></Field>
                            <Field label="Evidence or note"><Input name="evidence" /></Field>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}
                    {history.length > 0 ? (
                      <ol className="mt-3 space-y-2 border-t border-border pt-3">
                        {history.map((entry) => (
                          <li key={entry.id} className="text-xs leading-relaxed text-secondary">
                            <span className="font-semibold text-text">{formatDateTime(entry.createdAt)}</span>
                            {" · "}
                            {entry.previousValue ?? "—"} → {entry.newValue ?? "—"}
                            {entry.reason ? ` · ${entry.reason}` : ""}
                            {entry.changedById ? ` · ${people.get(entry.changedById)?.fullName ?? "Recorded"}` : ""}
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </article>
                );
              })}
            </RecordList>
          )}
        </section>
        {canEdit ? (
          <Drawer id="set-target" label="Set a target">
            <Card>
              <p className="text-xs font-bold text-primary">Set</p>
              <h2 className="mt-1 text-lg font-bold">Target</h2>
              <p className="mb-4 mt-1 text-xs leading-relaxed text-secondary">Saving an existing target keeps the previous value in the history. This does not record an actual.</p>
              <ActionForm action={upsertKpiTarget} submitLabel="Save KPI target">
                <Field label="Person">
                  <Select name="personId" required>
                    {peopleRows.filter((person) => person.organizationalStatus !== "deleted").map((person) => (
                      <option key={person.id} value={person.id}>{person.fullName}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Period">
                  <Select name="periodId" required>
                    {periods.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Category">
                  <Input name="category" list="kpi-categories" defaultValue={categoryOptions[0] ?? "content"} />
                  <datalist id="kpi-categories">{categoryOptions.map((item) => <option key={item} value={item} />)}</datalist>
                </Field>
                <Field label="Unit (optional)"><Input name="unit" placeholder="count, posts, RM…" /></Field>
                <Field label="Target"><Input name="targetValue" type="number" required /></Field>
                <Field label="Reason"><Input name="reason" /></Field>
              </ActionForm>
            </Card>
            <Card className="mt-3">
              <p className="text-xs font-bold text-primary">Period</p>
              <h2 className="mt-1 text-lg font-bold">New period</h2>
              <p className="mb-4 mt-1 text-xs leading-relaxed text-secondary">Any length: a month, a quarter, a campaign.</p>
              <ActionForm action={createKpiPeriod} submitLabel="Create period">
                <Field label="Name"><Input name="name" required placeholder="January 2027" /></Field>
                <Field label="Starts"><Input name="startAt" type="date" required /></Field>
                <Field label="Ends"><Input name="endAt" type="date" required /></Field>
              </ActionForm>
            </Card>
            <Card className="mt-3">
              <p className="text-xs font-bold text-primary">Settings</p>
              <h2 className="mt-1 text-lg font-bold">Categories and status lines</h2>
              <p className="mb-4 mt-1 text-xs leading-relaxed text-secondary">Status is actual ÷ target. At or above the first line is on track, at or above the second is close, below it is behind.</p>
              <ActionForm action={saveKpiConfig} submitLabel="Save settings">
                <Field label="Categories (one per line or comma separated)"><Textarea name="categories" defaultValue={config.categories.join("\n")} /></Field>
                <Field label="On track from (%)"><Input name="onTrack" type="number" min={1} required defaultValue={config.thresholds.onTrack} /></Field>
                <Field label="Close from (%)"><Input name="close" type="number" min={1} required defaultValue={config.thresholds.close} /></Field>
              </ActionForm>
            </Card>
          </Drawer>
        ) : (
          <Card className="xl:sticky xl:top-20">
            <h2 className="text-base font-bold">Your targets</h2>
            <p className="mt-2 text-sm leading-relaxed text-secondary">Changing a target needs permission to edit KPI. An actual is stored separately and is not calculated from task status.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
