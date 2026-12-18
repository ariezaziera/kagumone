# KAGUM ONE — current system architecture

Master product rules remain in `PROMPT_SYSTEM.md`. This file describes the **implemented** system as of 30 September 2026.

## Shape

```text
One repository
One Next.js App Router application
One SQLite database (local file or Turso)
One Vercel deployment
Modular monolith
```

Stack: Next.js 15, TypeScript, Tailwind, Drizzle ORM, libSQL/Turso, Better Auth, Zod. Email, object storage, and Groq are adapters with local fallbacks.

Do not add microservices, Redis, brokers, or a separate API service unless a demonstrated requirement exists.

## Request path

Every consequential write follows:

```text
Session (Better Auth)
  → Person + roles + permissions (database)
  → Permission check (capability key, never role name)
  → Zod validation
  → Business rule
  → Mutation
  → recordActivity / recordAudit / notify
```

UI hiding is not authorization. Server actions in `lib/actions` enforce permissions.

Identity (`user` / session) is separate from organization (`people`).

Chat and notification writes live in `lib/actions/chats.ts` and `lib/actions/notifications.ts`. They check the session, validate ids with Zod, apply the business rule, then write activity or audit where the change is shared or destructive. A personal chat pin or star is an audit trace. A sent message and a pinned message are activity lines, without the message text.

## Information architecture

```text
AUTHENTICATION
  /login  /forgot-password  /reset-password  /activate  /first-password

WORKSPACE
  /dashboard
  /tasks  /tasks/:id  /my-tasks  /kanban  /calendar
  /projects  /projects/:id
  /content  /content/:id  /content/:id/qc
  /publishing  /files
  /notices  /chats  /equipment  /equipment/:id  /issues

PERFORMANCE
  /kpi  /reports  /workload

PEOPLE
  /team  /team/:id
  /skills  /skills/:id

MANAGEMENT
  /approvals  /activity  /handover  /admin

ACCOUNT
  /notifications  /ai  /profile  /settings  /knowledge

OTHER
  /more
```

There is no `/time-tracking` page. Planned work is recorded on the calendar. `time_entries` still exists and is what Workload reads for planned and actual minutes. The app no longer inserts those rows.

Sidebar groups in `lib/nav.ts`:

```text
Home          Dashboard
Task          All Tasks, My Tasks, Kanban, Calendar
Project       Projects, Content, Publishing, Files
Workplace     Notices, Chats, Equipment, Issues & Complaints
Performance   KPI, Reports, Workload
People        Team, Skills
Management    Approvals, Activity / History, Handover, Administration
Account       Notifications, AI Assistant, My Profile, Settings, Knowledge Base
```

Nav items with a capability check: KPI (`kpi:view`), Reports and Workload (`reports:view`), Team (`team:view`), Administration (`administration:manage`). Chats and Skills stay available to every signed-in person. Approvals shows every record to someone who can decide extensions, and only that person’s own requests otherwise. Activity is the readable story for every signed-in person. The audit trace on that page requires `administration:manage`.

Phone bar: Dashboard, Tasks (`/my-tasks`), Calendar, Chats, Notifications. The menu button opens the full sidebar. `/more` still lists those groups and is not on the bar.

A red count appears when something is waiting. My Tasks counts assigned work that is pending acknowledgement or past the official deadline. Calendar counts assigned work whose deadline is today in Asia/Kuala_Lumpur. Chats counts unread messages. Notifications counts unread notices. Approvals counts pending decisions for someone who can decide them (extensions, general requests, or completion reviews). Equipment counts this person’s overdue loans. Weekly Reports counts your own report when one is due, plus reports waiting for review if you can view reports. A collapsed sidebar group shows the total of its items. The menu button shows that total for items that are not already on the phone bar.

The header **New** menu shows only actions the person may perform: Create Task, New Project, Add Content, Post Notice, Borrow Equipment.

## Session

One Better Auth cookie and one database session. No second session store. No `localStorage`.

| Remember me | Idle limit | Cookie | Absolute cap |
| --- | --- | --- | --- |
| Off | 30 minutes, sliding on each request | Session cookie (gone when the browser closes) | — |
| On | 8 hours, sliding; refresh checked about every 5 minutes | Persistent | 14 days from `session.createdAt` |

Cookie is httpOnly, SameSite=Lax, and Secure on https. Password reset, sign-out, and account deletion end the session immediately. An expired session sends the next visit to `/login?ended=1`. Middleware only sees whether the cookie is present. The expiry check is in `getAuthContext`.

## Authorization

Runtime authority is `role_permissions` in the database. `SEED_ROLE_PERMISSIONS` in `lib/permissions.ts` is seed/sync only (`scripts/sync-permissions.ts`).

Added capability keys (beyond the original catalog):

| Permission | Purpose |
| --- | --- |
| `knowledge:manage` | Publish/edit SOPs in Knowledge Base |
| `announcement:create` | Post team notices (not SOPs, not approvals) |
| `administration:manage` | Edit departments, role labels, settings, invitations, and another person’s profile |
| `team:delete` | Deactivate or delete an account |
| `handover:approve` | Approve or reject a handover (seeded to executive, management, system admin) |
| `issue:manage` | Read and update issues and complaints (same seed) |
| `event:manage` | Schedule and remove calendar meetings and events (same seed) |
| `approval:decide` | Decide a general approval request (same seed) |
| `task:review` | Accept or return a submitted completion record (same seed) |

Seeded operating rules currently in use (reviewable in Administration; not frozen law):

| Action | Staff / intern | Executive / management |
| --- | --- | --- |
| Create task for self | yes (`task:create`) | yes |
| Assign task to others | no (needs `task:assign`) | yes |
| Register equipment | no | yes (`equipment:register`) |
| Publish SOP | no | yes (`knowledge:manage`) |
| Decide approvals | view status only | yes (`task:approve_extension` and related content perms) |
| Set KPI targets | view own (`kpi:view`) | yes (`kpi:edit` / `kpi:create`) |
| Invite users | no | yes (`user:invite`) |
| Post event / participation notice | yes (`announcement:create`) | yes |

Public signup does not exist. Accounts are invited. Sign-in accepts email or username (`^[A-Za-z0-9_.]+$`, 3–30 characters). Pending invitation emails of the form `{uuid}@pending.kagum.local` are hidden from the sign-in display.

Deleting a person sets `organizationalStatus` to `deleted`, removes the login, and hides them from the directory. The name stays on historical records. Deactivate is separate from delete.

Departments in use: Management (`MGMT`), Marketing Technologist / MarTech (`MARTECH`), Admin (`ADMIN`). A seeded Operations (`OPS`) department may still be active. Do not retire it automatically.

## Domain modules

```text
Auth / people / roles / departments
  → Projects
  → Tasks (lifecycle, acknowledgement, completion, extensions)
  → Calendar / planned work
  → Content (plan → QC → publish)
  → Notices (carousel on dashboard)
  → Chats (team room, private, groups)
  → Equipment loans
  → Knowledge (published SOP)
  → Skills (inferred evidence)
  → KPI (targets set by authorized roles)
  → Approvals / activity / handover
  → Files / reports / workload
  → Notifications
  → AI retrieval assistant
```

### Tasks

Official deadline, planned work, and actual completion timestamps are separate facts. Submitting a completion record is not automatic approval to `completed`. Staff/intern create tasks assigned to themselves; assigning others requires `task:assign`.

### Handover approval

A new handover is `pending_approval` and opens an `approvals` row (`type` `handover`). The approver can be chosen or changed while it waits; with none chosen, any holder of `handover:approve` may decide. The person handing over and the person who asked cannot decide it.

### Issues and complaints

`issues` rows. The sender chooses a name or anonymous. Anonymous keeps `reporter_id` empty and writes no actor to activity or audit, so the sender cannot follow it up. Only `issue:manage` reads other people's issues.

### Meetings and events

`calendar_events` with invitees in `calendar_event_people`. No invitee rows means everyone. Times are entered as Asia/Kuala_Lumpur.

### Form errors in production

A production build hides the message of anything a server action throws, so a wrong date showed only "An error occurred in the Server Components render". Actions used by forms are therefore wrapped with `safeAction` (`lib/safe-action.ts`): the action returns `{ actionFailed: true, error }` instead of throwing, and `ActionForm` shows `error`. Client forms that call an action themselves use `await unwrap(action(form))` inside their own try/catch. Database and network errors are logged and replaced by a plain sentence; our own checks (a date out of order, a missing permission) are shown as written. An action that is not wrapped still throws and is still masked: chat, notifications, the kanban move, and the AI assistant. To add a new form action, write `async function nameImpl(...)` and `export const name = safeAction(nameImpl);`.

A completion record can only be submitted while the task is In progress; the task page says so instead of offering a button that would fail. A person who is not visible in the workspace (such as a demo account) is shown as "Hidden account", not "Unassigned".

### Project PIC and reporting lines

The project owner is the PIC. People with `task:assign` change it on the project page (`changeProjectOwner`): the new PIC must be active, the previous PIC stays as a member, and project history, audit, and notices record it.

A reporting link is added with `setReporting` and ended with `removeReporting` (status `ended`, history kept). Both need `team:edit`. Refused: a duplicate, reporting to oneself, a loop (`lib/org-rules.ts`), a fourth superior, and changing your own line. To change a link, end the old one and add the new one.

### Department head

`departments.head_id`, set in Administration. It is a label, not a permission.

### Weekly reports

`/weekly`, table `weekly_reports` (one per person per week, unique on person and week). A week runs Monday 00:00 to Sunday 23:59 in Malaysia (`lib/weekly-rules.ts`, fixed UTC+8 arithmetic, independent of the server zone). Everyone active writes their own: what was done, what is next (both required to submit), optional blockers and notes. A draft is private to its author. A submitted report can be edited until it is reviewed; a reviewed one is locked. Weeks that have not started cannot be reported. Beside the form, the page lists the person's tasks accepted as completed that week and tasks due the following week, for reference only.

People with `reports:view` get a Team tab: submitted and reviewed reports for the week, the people with no submitted report, and a review form (optional comment). Nobody reviews their own report. Reviewing writes the audit trace and notifies the author (`kind` `weekly_report`). The activity feed records that a report was submitted, never its text. CSV: `/api/export/weekly`. Writes are in `lib/actions/weekly.ts`.

Reminders: the daily cron (`/api/cron/reminders`, 01:00 UTC = 09:00 Malaysia) calls `sendWeeklyReminders`. It only acts on Friday in Malaysia, and asks each active person with no submitted report for the week (`kind` `weekly_reminder`, can be turned off in Settings). A person is reminded once per week. The nav count on Weekly Reports (`weekDue` in `lib/weekly-rules.ts`) is 1 for your own report from Friday to Sunday (this week) and on Monday and Tuesday (last week), and nothing on Wednesday and Thursday. People with `reports:view` also see the number of submitted reports not yet reviewed, not counting their own.

### Completion review

Submitting a completion record sets the task to `submitted` and opens an `approvals` row of `type` `task_completion` (related id = the completion record). `submitted` means awaiting review: it is not counted as completed, and it is not overdue (the record keeps `overdue_days`). A `task:review` holder opens `/approvals` and either accepts (task becomes `completed`, `completed_at` set from the work-completed time) or returns it with a required comment (task goes back to `in_progress`, the person is notified and sees the comment on the task and can submit again; the old record stays as history). Nobody reviews their own work: not the assignee and not the person who submitted. A resubmission supersedes any review still pending for that task. `scripts/ensure-schema.ts` opens a review marked `backfilled` for tasks that were already `submitted` before this existed; the review list offers one button to accept all of those at once, skipping the reviewer's own. `/reports` shows waiting, accepted, returned, and average days waiting. Rules in `lib/actions/reviews.ts`; the form keeps its choice and comment when a decision is refused (`components/completion-review.tsx`).

### General approvals

Anyone signed in can open a request from `/approvals` ("Request approval"). It is an `approvals` row of `type` `general` with its own `title` and `details`. Holders of `approval:decide` are notified (`kind` `approval`) and decide it; nobody decides their own request. Extensions and handovers keep their own flows.

### SOP scope

`knowledge_articles.department_id` and `project_id` are optional. Empty means the whole company. `/knowledge` filters by category and by department or project.

### Assigning to a department head

The task form lists each active department head (from `departments.head_id`) in its own group above everyone else. It is a shortcut to the same `task:assign` path, not a separate permission.

### Project progress

Shown on `/projects` and the project page as two separate counts, never one blended score:

- **Tasks:** completed ÷ tasks on the project. Draft tasks are left out. A task with no phase still counts.
- **Phases:** completed phases ÷ all phases.
- **Schedule:** days to `endAt`. "Past end date" means `endAt` has passed and the project is not completed or archived. Overdue tasks are flagged separately.

Phases are per project: the owner (PIC) or anyone with `task:assign` can add, rename, reorder, remove, and set a phase to planned, active, or completed. Each change writes project history and activity. `tasks.phase_id` is optional. New projects start from a phase template chosen on the create form. Templates (`project.phase_templates` in `settings`) are edited by people with `task:assign`; the default is the original five web phases. Rules are in `lib/project-rules.ts`, writes in `lib/actions/projects.ts`. Everyone who can open Projects sees the progress.

### Performance

`/team/[id]/performance`, chosen by KPI period or all time (default: the period that contains today). Facts only, no score and no ranking: tasks assigned, completed, on time, late (average days late), still overdue; content reviewed and first-review result; extension requests and outcomes; KPI percent with the same status lines as `/kpi`; and the person's own completion write-ups. Drafts are left out. Staff and interns see their own page; holders of `reports:view` see everyone's. Anyone else gets a private notice.

Management notes (`performance_notes`) are free text by a `reports:view` holder. The person they are about cannot open them, and nobody writes a note about themselves. They are kept out of the activity feed. Opening someone else's page writes `performance.viewed` to the audit trace (once per viewer per ten minutes); notes and the CSV export (`/api/export/performance?period=`) are audited too. Rules are in `lib/performance-rules.ts`, reads in `lib/services/performance.ts`, writes in `lib/actions/performance.ts`. People with overdue tasks are listed at `/workload?view=overdue`.

### Notices vs SOP vs approval

| Record | Who writes | Who reads |
| --- | --- | --- |
| Knowledge article (SOP) | `knowledge:manage` | everyone (published) |
| Approval decision | extension/content approve perms | everyone can see status |
| Notice / event / participation | `announcement:create` | dashboard carousel + `/notices` |

### Chats

Any signed-in person who is not deleted can open Chats. Sending requires `organizationalStatus` `active`.

| Kind | Who sees it | Close |
| --- | --- | --- |
| Team | One shared room (`pairKey` `team`) | Cannot be deleted |
| Direct | The two people | Delete hides it for the person who deletes it |
| Group | Members who have not left. The open chat lists each member by name. The creator can add a teammate from that list. | Creator deletes it for everyone; others leave |

Links in a message become anchors. A file up to 8 MB can be attached. Pin chat is per person. One message can be pinned in a conversation. Stars are personal (`/chats?view=starred`). Deleting a message is a soft delete for everyone and shows “Message deleted”.

A new message notifies the other active people in that conversation (`kind` `chat`, link `/chats?c={id}`), unless that person has turned Chats off in Settings. The team room uses the same kind, so one setting covers team, private, and group messages.

### Notifications

Rows live in `notifications`. The header bell shows a red dot when `readAt` is empty. Opening the bell lists the latest items, with **Read all**, a confirm-then-clear action, and **See more** to `/notifications`. The Notifications page has the same Read all and Clear all actions. Opening an item sets `readAt` and `handledAt`.

Settings stores a row in `notification_preferences` when a person turns a kind off. No row means that kind is on. Password reset is always sent.

### Skills

The skill directory is not a separate invented catalog. Names come from existing task categories and content workflow stages. Evidence is attached from completed/submitted tasks (including completion write-ups), collaborators on those tasks, and content/QC actions. Inferred level 1–5 is observed work-record count, **not** a KPI and **not** verified.

### KPI

Staff/intern cannot create or edit targets. Executive/management set targets (including executive own KPI). Changes write history and notify the person.

Management (`kpi:edit`) also records actuals by hand, creates periods of any length, and sets the category list and the two status lines in `/kpi` (stored in `settings` as `kpi.categories` and `kpi.thresholds`; defaults 100% and 70%). Status is `actual ÷ target` for the latest actual, nothing more. `/kpi` opens on **Department heads** (from `departments.head_id`), with **Everyone** and one pill per department. Staff and interns see only their own targets. Pure rules are in `lib/kpi-rules.ts`; writes are in `lib/actions/kpi.ts`.

## Data

`TURSO_DATABASE_URL` selects the database. When it is unset, the app uses `file:./data/kagum.db`. The current `.env` points at Turso, including local `next dev`.

Schema lives in `lib/db/schema.ts`. `npm run db:migrate` runs Drizzle migrations, then `scripts/ensure-schema.ts`, then `scripts/sync-permissions.ts`. `npm run db:ensure` runs the last two only.

`ensure-schema.ts` is idempotent and adds the chat group columns when they are missing. `0005_chat_groups.sql` only creates `chat_stars` with `IF NOT EXISTS`. This SQLite build rejects `ADD COLUMN IF NOT EXISTS`, so the migration does not repeat those column adds.

Conceptual tables include people/roles/departments, projects/phases/members, tasks and completion/collaborator/deliverable records, planned work, contents and QC/publication, equipment and loans, skill categories/skills/person_skills/skill_evidence, KPI periods/targets/history, announcements, knowledge articles, approvals, handovers, files, chat conversations/participants/messages/stars, notifications, activity and audit logs, AI threads.

Do not add tables that duplicate an existing write path.

## Shared services

| Area | Location |
| --- | --- |
| Permissions catalog | `lib/permissions.ts` |
| Auth context | `lib/auth/context.ts` |
| Session limits | `lib/auth/session-policy.ts` |
| Domain mutations | `lib/actions/core.ts` |
| Chat mutations | `lib/actions/chats.ts`, `lib/services/chats.ts` |
| Notification mutations | `lib/actions/notifications.ts` |
| Reads | `lib/queries.ts` |
| Activity / audit / notify | `lib/services/records.ts` |
| Skill inference | `lib/services/skills.ts` |
| Org rules | `lib/services/org.ts` |
| Shell and bell | `components/app-shell.tsx`, `components/notification-bell.tsx` |

## Operations

- Invite-only Better Auth; trusted origins include local 3000/3001.
- Display timezone Asia/Kuala_Lumpur; store timestamps in UTC.
- `instrumentation.ts` sets the server clock to Asia/Kuala_Lumpur, so form times without a zone and calendar days are read as Malaysia time on a UTC host.
- Demo personas are labeled `isDemo` and must not be treated as real people. Real accounts do not see demo people as direct-chat partners.
- Cron reminders: `app/api/cron/reminders`.
- CSV export: `app/api/export/[resource]`.
- File bytes: `lib/integrations/storage.ts`. The Files library omits chat attachments. `GET /api/files/[id]` returns a work file the signed-in person may see in that library, or a chat file only when that person can open the conversation.

## Workload

Workload lists active and overdue assigned tasks for people who can view reports. It does not show planned or actual minutes. Calendar blocks stay on the calendar.

## Known gaps

The 30 September 2026 audit items are addressed in the code above. Do not recreate a time-tracking page to fill Workload minutes.
