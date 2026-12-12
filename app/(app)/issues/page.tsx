import { desc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { CheckCheck, Inbox, Loader } from "lucide-react";
import { db } from "@/lib/db";
import { issues } from "@/lib/db/schema";
import { submitIssue, updateIssue } from "@/lib/actions/management";
import { getAuthContext, hasPermission } from "@/lib/auth/context";
import { listPeople } from "@/lib/queries";
import { ActionForm } from "@/components/action-form";
import { Drawer } from "@/components/drawer";
import { RecordList } from "@/components/list-controls";
import { Badge, Card, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Metric, ViewPills, WorkHero } from "@/components/work-surface";
import { formatDateTime, readableLabel } from "@/lib/utils";

const TONE: Record<string, "yellow" | "info" | "success"> = { new: "yellow", in_progress: "info", resolved: "success" };

export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { status = "all" } = await searchParams;
  const canManage = hasPermission(ctx, "issue:manage");
  const [allRows, peopleRows] = await Promise.all([db.select().from(issues).orderBy(desc(issues.createdAt)), listPeople()]);
  const names = new Map(peopleRows.map((person) => [person.id, person.fullName]));
  const rows = allRows.filter((row) => row.isDemo === ctx.person.isDemo && (canManage || row.reporterId === ctx.person.id));
  const filtered = status === "all" ? rows : rows.filter((row) => row.status === status);
  const count = (key: string) => rows.filter((row) => row.status === key).length;

  return (
    <div className="space-y-5">
      <WorkHero
        art="issues"
        illustration="team"
        kicker="Issues"
        title="Issues and complaints"
        artWash="bg-orange-soft"
        description={canManage ? "Raised by the team. Anonymous ones carry no name." : "Raise a problem with your name or anonymously. Management and executives read it."}
        actions={null}
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Metric label="New" value={count("new")} note="Not picked up yet." icon={Inbox} wash="bg-yellow-soft" ink="text-warning" href="/issues?status=new" />
        <Metric label="In progress" value={count("in_progress")} note="Someone is working on it." icon={Loader} wash="bg-blue-soft" ink="text-info" href="/issues?status=in_progress" />
        <Metric label="Resolved" value={count("resolved")} note="Closed with a response." icon={CheckCheck} wash="bg-green-soft" ink="text-success" href="/issues?status=resolved" />
      </div>
      <div className="kagum-with-drawer">
        <section className="min-w-0 space-y-4">
          <ViewPills
            items={["all", "new", "in_progress", "resolved"].map((key) => ({
              key,
              href: key === "all" ? "/issues" : `/issues?status=${key}`,
              label: key === "all" ? "All" : readableLabel(key),
              active: status === key,
              count: key === "all" ? rows.length : count(key),
            }))}
          />
          {filtered.length === 0 ? (
            <EmptyState illustration="caught-up" title="No issues in this view" body={canManage ? "New issues from the team show here." : "Issues you send with your name show here. Anonymous ones cannot be followed up from your account."} />
          ) : (
            <RecordList className="kagum-records" sortLabel="Sent">
              {filtered.map((issue) => {
                const from = issue.reporterId ? (names.get(issue.reporterId) ?? "A teammate") : "Anonymous";
                return (
                  <article
                    key={issue.id}
                    data-record=""
                    data-sort={issue.createdAt.toISOString()}
                    data-label-text={`${issue.title} ${issue.body} ${from} ${issue.status}`}
                    className="space-y-3 rounded-[24px] border border-border bg-surface px-4 py-4 shadow-[var(--shadow-card)]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={TONE[issue.status] ?? "yellow"}>{readableLabel(issue.status)}</Badge>
                      <span className="text-xs text-secondary">{from} · {formatDateTime(issue.createdAt)}</span>
                    </div>
                    <h2 className="text-base font-bold text-text">{issue.title}</h2>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-secondary">{issue.body}</p>
                    {issue.response ? (
                      <div className="rounded-[14px] bg-canvas px-3 py-2.5 text-sm">
                        <p className="whitespace-pre-wrap">{issue.response}</p>
                        <p className="mt-1 text-xs text-secondary">{issue.handledById ? (names.get(issue.handledById) ?? "Handler") : "Handler"} · {formatDateTime(issue.updatedAt)}</p>
                      </div>
                    ) : null}
                    {canManage ? (
                      <details>
                        <summary className="kagum-edit">Update</summary>
                        <div className="mt-2">
                          <ActionForm action={updateIssue} submitLabel="Save update">
                            <input type="hidden" name="id" value={issue.id} />
                            <Field label="Status">
                              <Select name="status" defaultValue={issue.status}>
                                <option value="new">New</option>
                                <option value="in_progress">In progress</option>
                                <option value="resolved">Resolved</option>
                              </Select>
                            </Field>
                            <Field label="Response">
                              <Textarea name="response" rows={3} maxLength={2000} defaultValue={issue.response ?? ""} />
                            </Field>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}
                  </article>
                );
              })}
            </RecordList>
          )}
        </section>
        <Drawer id="report-issue" label="Report an issue">
          <Card>
            <p className="text-xs font-bold text-primary">Issues</p>
            <h2 className="mt-1 text-lg font-bold">Report an issue</h2>
            <p className="mb-4 mt-1 text-xs leading-relaxed text-secondary">
              Anonymous means your name is not saved with the issue, so nobody can see it in this system and you will not get updates on it.
            </p>
            <ActionForm action={submitIssue} submitLabel="Send">
              <Field label="Send as">
                <Select name="identity" defaultValue="anonymous">
                  <option value="anonymous">Anonymous</option>
                  <option value="named">With my name</option>
                </Select>
              </Field>
              <Field label="Title"><Input name="title" required minLength={3} maxLength={140} /></Field>
              <Field label="What happened"><Textarea name="body" required minLength={5} maxLength={4000} rows={5} /></Field>
            </ActionForm>
          </Card>
        </Drawer>
      </div>
    </div>
  );
}
