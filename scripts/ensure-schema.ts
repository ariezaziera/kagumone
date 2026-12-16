import "./load-env";
import { createClient } from "@libsql/client";

const needed: Record<string, { name: string; sql: string }[]> = {
  tasks: [
    { name: "purpose", sql: "ALTER TABLE tasks ADD COLUMN purpose text" },
    { name: "category", sql: "ALTER TABLE tasks ADD COLUMN category text" },
    { name: "phase_id", sql: "ALTER TABLE tasks ADD COLUMN phase_id text" },
  ],
  task_collaborators: [
    { name: "role_in_task", sql: "ALTER TABLE task_collaborators ADD COLUMN role_in_task text DEFAULT 'contributor' NOT NULL" },
    { name: "contribution", sql: "ALTER TABLE task_collaborators ADD COLUMN contribution text" },
    { name: "notes", sql: "ALTER TABLE task_collaborators ADD COLUMN notes text" },
  ],
  task_deliverables: [
    { name: "description", sql: "ALTER TABLE task_deliverables ADD COLUMN description text" },
    { name: "deliverable_type", sql: "ALTER TABLE task_deliverables ADD COLUMN deliverable_type text" },
    { name: "notes", sql: "ALTER TABLE task_deliverables ADD COLUMN notes text" },
  ],
  task_completions: [
    { name: "do_differently", sql: "ALTER TABLE task_completions ADD COLUMN do_differently text" },
    { name: "remember_next", sql: "ALTER TABLE task_completions ADD COLUMN remember_next text" },
    { name: "work_completed_at", sql: "ALTER TABLE task_completions ADD COLUMN work_completed_at integer" },
    { name: "submitted_at", sql: "ALTER TABLE task_completions ADD COLUMN submitted_at integer" },
    { name: "overdue_days", sql: "ALTER TABLE task_completions ADD COLUMN overdue_days integer DEFAULT 0 NOT NULL" },
  ],
  planned_work: [
    { name: "content_id", sql: "ALTER TABLE planned_work ADD COLUMN content_id text" },
    { name: "title", sql: "ALTER TABLE planned_work ADD COLUMN title text" },
    { name: "work_type", sql: "ALTER TABLE planned_work ADD COLUMN work_type text DEFAULT 'planned_task_work' NOT NULL" },
  ],
  knowledge_articles: [
    { name: "department_id", sql: "ALTER TABLE knowledge_articles ADD COLUMN department_id text" },
    { name: "project_id", sql: "ALTER TABLE knowledge_articles ADD COLUMN project_id text" },
  ],
  approvals: [
    { name: "title", sql: "ALTER TABLE approvals ADD COLUMN title text" },
    { name: "details", sql: "ALTER TABLE approvals ADD COLUMN details text" },
  ],
  departments: [{ name: "head_id", sql: "ALTER TABLE departments ADD COLUMN head_id text" }],
  calendar_events: [{ name: "notes", sql: "ALTER TABLE calendar_events ADD COLUMN notes text" }],
  person_skills: [{ name: "source", sql: "ALTER TABLE person_skills ADD COLUMN source text DEFAULT 'inferred' NOT NULL" }],
  people: [
    { name: "username", sql: "ALTER TABLE people ADD COLUMN username text" },
    { name: "must_change_password", sql: "ALTER TABLE people ADD COLUMN must_change_password integer DEFAULT 0 NOT NULL" },
    { name: "photo_storage_key", sql: "ALTER TABLE people ADD COLUMN photo_storage_key text" },
    { name: "photo_mime_type", sql: "ALTER TABLE people ADD COLUMN photo_mime_type text" },
  ],
  user: [{ name: "username", sql: "ALTER TABLE user ADD COLUMN username text" }],
  skill_evidence: [
    { name: "related_type", sql: "ALTER TABLE skill_evidence ADD COLUMN related_type text" },
    { name: "related_id", sql: "ALTER TABLE skill_evidence ADD COLUMN related_id text" },
    { name: "source", sql: "ALTER TABLE skill_evidence ADD COLUMN source text DEFAULT 'inferred' NOT NULL" },
  ],
};

async function main() {
  const url = process.env.TURSO_DATABASE_URL ?? "file:./data/kagum.db";
  const client = createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  });
  console.log("Patching schema at", url);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS weekly_reports (
      id text PRIMARY KEY NOT NULL,
      person_id text NOT NULL,
      week_start integer NOT NULL,
      accomplishments text NOT NULL DEFAULT '',
      next_plans text NOT NULL DEFAULT '',
      blockers text,
      notes text,
      status text NOT NULL DEFAULT 'draft',
      submitted_at integer,
      reviewed_by_id text,
      reviewed_at integer,
      review_comment text,
      created_at integer NOT NULL,
      updated_at integer NOT NULL
    )
  `);
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS weekly_reports_person_week ON weekly_reports (person_id, week_start)");
  await client.execute(`
    CREATE TABLE IF NOT EXISTS performance_notes (
      id text PRIMARY KEY NOT NULL,
      person_id text NOT NULL,
      author_id text NOT NULL,
      period_id text,
      body text NOT NULL,
      created_at integer
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS skill_categories (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS skills (
      id text PRIMARY KEY NOT NULL,
      category_id text,
      name text NOT NULL,
      description text
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS person_skills (
      id text PRIMARY KEY NOT NULL,
      person_id text NOT NULL,
      skill_id text NOT NULL,
      level integer NOT NULL DEFAULT 1,
      verified integer NOT NULL DEFAULT 0,
      source text NOT NULL DEFAULT 'inferred',
      created_at integer
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS skill_evidence (
      id text PRIMARY KEY NOT NULL,
      person_skill_id text NOT NULL,
      note text,
      file_id text,
      related_type text,
      related_id text,
      source text NOT NULL DEFAULT 'inferred',
      created_at integer
    )
  `);

  for (const [table, columns] of Object.entries(needed)) {
    const info = await client.execute(`PRAGMA table_info(${table})`);
    const have = new Set(info.rows.map((row) => String(row.name)));
    for (const column of columns) {
      if (have.has(column.name)) continue;
      try {
        await client.execute(column.sql);
        console.log("Added", table + "." + column.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("duplicate column")) throw error;
      }
    }
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS completion_deliverables (
      id text PRIMARY KEY NOT NULL,
      completion_id text NOT NULL,
      label text NOT NULL,
      url text,
      description text NOT NULL,
      deliverable_type text,
      notes text,
      created_at integer NOT NULL,
      FOREIGN KEY (completion_id) REFERENCES task_completions(id)
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS completion_people (
      id text PRIMARY KEY NOT NULL,
      completion_id text NOT NULL,
      person_id text NOT NULL,
      role_in_task text NOT NULL,
      contribution text NOT NULL,
      notes text,
      created_at integer NOT NULL,
      FOREIGN KEY (completion_id) REFERENCES task_completions(id),
      FOREIGN KEY (person_id) REFERENCES people(id)
    )
  `);

  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS user_username_unique ON user(username)");
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS people_username_unique ON people(username)");

  await client.execute(`
    CREATE TABLE IF NOT EXISTS announcements (
      id text PRIMARY KEY NOT NULL,
      title text NOT NULL,
      body text NOT NULL,
      kind text NOT NULL DEFAULT 'announcement',
      requires_participation integer NOT NULL DEFAULT 0,
      related_type text,
      related_id text,
      created_by_id text,
      starts_at integer,
      ends_at integer,
      status text NOT NULL DEFAULT 'published',
      created_at integer NOT NULL
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS chat_conversations (
      id text PRIMARY KEY NOT NULL,
      kind text NOT NULL,
      pair_key text,
      created_by_id text,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      FOREIGN KEY (created_by_id) REFERENCES people(id)
    )
  `);
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_pair_key_unique ON chat_conversations(pair_key)");
  await client.execute(`
    CREATE TABLE IF NOT EXISTS chat_participants (
      id text PRIMARY KEY NOT NULL,
      conversation_id text NOT NULL,
      person_id text NOT NULL,
      last_read_at integer,
      created_at integer NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id),
      FOREIGN KEY (person_id) REFERENCES people(id)
    )
  `);
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS chat_participants_unique ON chat_participants(conversation_id, person_id)");
  await client.execute(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id text PRIMARY KEY NOT NULL,
      conversation_id text NOT NULL,
      author_id text NOT NULL,
      body text NOT NULL,
      created_at integer NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id),
      FOREIGN KEY (author_id) REFERENCES people(id)
    )
  `);
  await client.execute("CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, created_at)");
  const chatColumns: Record<string, { name: string; sql: string }[]> = {
    chat_conversations: [
      { name: "title", sql: "ALTER TABLE chat_conversations ADD COLUMN title text" },
      { name: "deleted_at", sql: "ALTER TABLE chat_conversations ADD COLUMN deleted_at integer" },
    ],
    chat_participants: [
      { name: "pinned", sql: "ALTER TABLE chat_participants ADD COLUMN pinned integer DEFAULT 0 NOT NULL" },
      { name: "hidden_at", sql: "ALTER TABLE chat_participants ADD COLUMN hidden_at integer" },
      { name: "left_at", sql: "ALTER TABLE chat_participants ADD COLUMN left_at integer" },
    ],
    chat_messages: [
      { name: "file_id", sql: "ALTER TABLE chat_messages ADD COLUMN file_id text" },
      { name: "deleted_at", sql: "ALTER TABLE chat_messages ADD COLUMN deleted_at integer" },
      { name: "pinned_at", sql: "ALTER TABLE chat_messages ADD COLUMN pinned_at integer" },
    ],
  };
  for (const [table, columns] of Object.entries(chatColumns)) {
    const info = await client.execute(`PRAGMA table_info(${table})`);
    const have = new Set(info.rows.map((row) => String(row.name)));
    for (const column of columns) {
      if (have.has(column.name)) continue;
      try {
        await client.execute(column.sql);
        console.log("Added", table + "." + column.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("duplicate column")) throw error;
      }
    }
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS chat_stars (
      id text PRIMARY KEY NOT NULL,
      message_id text NOT NULL,
      person_id text NOT NULL,
      created_at integer NOT NULL,
      FOREIGN KEY (message_id) REFERENCES chat_messages(id),
      FOREIGN KEY (person_id) REFERENCES people(id)
    )
  `);
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS chat_stars_unique ON chat_stars(message_id, person_id)");

  await client.execute(`
    CREATE TABLE IF NOT EXISTS calendar_event_people (
      id text PRIMARY KEY NOT NULL,
      event_id text NOT NULL,
      person_id text NOT NULL,
      FOREIGN KEY (event_id) REFERENCES calendar_events(id),
      FOREIGN KEY (person_id) REFERENCES people(id)
    )
  `);
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS calendar_event_people_unique ON calendar_event_people(event_id, person_id)");
  await client.execute(`
    CREATE TABLE IF NOT EXISTS issues (
      id text PRIMARY KEY NOT NULL,
      reporter_id text,
      title text NOT NULL,
      body text NOT NULL,
      status text NOT NULL DEFAULT 'new',
      response text,
      handled_by_id text,
      is_demo integer NOT NULL DEFAULT 0,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      FOREIGN KEY (reporter_id) REFERENCES people(id),
      FOREIGN KEY (handled_by_id) REFERENCES people(id)
    )
  `);

  // Completions handed in before reviews existed wait for a decision. Marked so they can be accepted together.
  const backfilled = await client.execute(`
    INSERT INTO approvals (id, type, related_type, related_id, requester_id, status, details, created_at)
    SELECT lower(hex(randomblob(16))), 'task_completion', 'completion', c.id, c.completed_by_id, 'pending', 'backfilled', c.created_at
    FROM task_completions c
    JOIN tasks t ON t.id = c.task_id
    WHERE t.status = 'submitted'
      AND c.id = (SELECT c2.id FROM task_completions c2 WHERE c2.task_id = c.task_id ORDER BY c2.created_at DESC LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM approvals a WHERE a.type = 'task_completion' AND a.related_id = c.id)
  `);
  console.log("Completion reviews opened for earlier submissions:", backfilled.rowsAffected);

  const tasks = await client.execute("PRAGMA table_info(tasks)");
  console.log(
    "tasks columns:",
    tasks.rows.map((row) => row.name).join(", "),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
