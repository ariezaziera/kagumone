# KAGUM ONE — Management scope mapped to the system

For Dr Helmi, Cik Yana, and Encik Ifni. Written for Arieza to crosscheck against the running system.

Status words:

- **Siap**: built and working.
- **Sebahagian**: works, but one part of the line is missing. The gap is named.
- **Sedia ada**: existed before this round and was not changed. Not re-tested here.

"Diuji" means it was driven in a local copy with demo data. "Dibuka sahaja" means the page loaded without error but the action was not clicked through.

## Map

| # | Skop | Status | Where in the system | Notes |
|---|---|---|---|---|
| 1 | Assign task pada setiap ketua department | Siap (dibuka sahaja) | Create Task, Assignee list, group "Department heads" | Heads come from Administration, Department. If no head is set the group does not appear. Uses `task:assign`. |
| 2 | Boleh monitor KPI ketua department | Siap (diuji) | `/kpi`, tab "Department heads" | Target, recorded actual, percent, and status. Management records actuals by hand. Periods, categories, units, and status lines (default 100% / 70%) are all set by management. Also tabs for Everyone and each department. |
| 3 | Boleh monitor progress task dan projek | Siap (diuji) | `/projects`, `/projects/:id`, `/tasks`, `/kanban`, `/approvals` | Two separate bars: tasks done ÷ tasks, phases done ÷ phases. "Past end date" flag, overdue-task count, and tasks awaiting review shown separately. No blended score. |
| 4 | Boleh nampak performance setiap staff dan intern | Siap (diuji) | `/team/:id/performance`, CSV at `/reports` | Counts and dates only: tasks assigned, done, on time, late, still overdue; content first-review result; extension requests; KPI percent; the person's own write-ups. No score, no ranking. Private management notes. Each view of someone else is audited. |
| 5 | Aturkan penambahan projek dan PIC setiap projek | Siap (diuji) | `/projects` Create project; `/projects/:id` People | Create a project, choose its PIC, add members, and **change the PIC later** ("Change person in charge", needs `task:assign`). The earlier PIC stays on as a member; the change goes into project history and audit, and both people are notified. |
| 6 | Boleh uruskan staff and all the details | Sedia ada | `/team`, `/team/:id`, `/admin` | Invite, edit profile, reset password, department, last working day, deactivate, delete. |
| 7 | Set SOP untuk setiap department dan setiap projek | Siap (dibuka sahaja) | `/knowledge` | Each article can be tied to a department or a project, or left for the whole company. Filter by either. Publishing needs `knowledge:manage`. |
| 8 | Uruskan problem / isu / aduan, dan approval on anything | Siap | `/issues`; `/approvals` | Issues and complaints existed (anonymous option). **New:** "Request approval" for anything with no flow of its own, decided by `approval:decide`; nobody decides their own. Extensions and handovers keep their flows. The general approval was opened but its decision by a second person was not clicked through. |
| 9 | Chats tu ok | Sedia ada | `/chats` | Not touched. |
| 10 | Set event / notice di kalendar untuk makluman staff | Sedia ada | `/notices`, `/calendar` | Not touched. |
| 11 | Approval handover | Sedia ada | `/handover`, `/approvals` | Not touched. |
| 12 | Report review | Siap (diuji) | `/approvals` (completion review); `/weekly` (weekly reports) | Two things. **Completion review:** submitted work is accepted or returned with a comment; before this, nothing could mark a task completed. **Weekly report:** written by everyone, read and marked by management, Friday reminder, nav count. |
| 13 | Organization chart boleh edit dan update | Siap (diuji) | `/team` "Reporting link"; `/team/:id` "Reports to" | Add a superior (up to three) and the chart redraws. **Remove** a single link from that person's page; to change a link, remove the old one and add the new one. The history stays (the link is marked ended). Blocked: a duplicate link, reporting to oneself, a loop (someone reporting up to a person who reports to them), and changing your own reporting line. |
| 14 | Boleh set meeting dengan team | Sedia ada | `/calendar` | Invitees optional; no invitees means everyone. Needs `event:manage`. |
| 15 | Monitor KPI dengan mudah | Siap | `/kpi` | Same as item 2: one page, filtered by department heads, colour status. |

## Not built

- Nothing in the scope list is missing entirely, and no row is "Sebahagian" any more.
- Not requested and not built: weekly-report reminders to managers, department heads seeing only their own members' reports, and any score or ranking of people.

## Before it goes live

Run `npm run db:migrate` on the live database. It adds:

- `knowledge_articles.department_id`, `project_id`
- `approvals.title`, `details`
- `tasks.phase_id`
- tables `performance_notes`, `weekly_reports`
- permissions `approval:decide`, `task:review`
- a review entry for every task already waiting as "submitted", marked as earlier work so management can accept them together

Then check in Administration that Dr Helmi, Cik Yana, and Encik Ifni hold a role that includes: `task:assign`, `task:review`, `approval:decide`, `kpi:edit`, `kpi:create`, `reports:view`, `knowledge:manage`, `event:manage`, `issue:manage`, `handover:approve`, `team:edit`. Permissions follow roles in the database, not names. This was not checked against the real accounts.

## How each rule was decided

Where the scope said nothing, the choice was made so nothing is invented:

- Percentages are one count divided by another. No weights.
- A draft task is not counted. A task waiting for review is not counted as done and not counted as overdue.
- Weekly reports run Monday to Sunday, Malaysia time. Drafts are private. Nobody reviews their own work.
- KPI actuals are typed by management, never calculated from task status.
