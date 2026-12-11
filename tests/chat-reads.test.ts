import { beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";

vi.mock("@/lib/auth/context", () => ({ getAuthContext: async () => ({
  person: { id: "me", organizationalStatus: "active" },
}) }));
vi.mock("@/lib/services/demo-scope", () => ({ hideDemoWorkspace: async () => true }));
vi.mock("@/lib/services/records", () => ({ notify: vi.fn(), recordActivity: vi.fn(), recordAudit: vi.fn() }));
vi.mock("@/lib/integrations/storage", () => ({ storeFile: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  return { db: drizzle(createClient({ url: "file::memory:" })) };
});

import { db } from "@/lib/db";
import { loadChatPage, unreadChatCount } from "@/lib/services/chats";

beforeAll(async () => {
  const statements = [
    `CREATE TABLE people (id TEXT PRIMARY KEY, full_name TEXT, preferred_name TEXT, user_id TEXT, organizational_status TEXT, is_demo INTEGER)`,
    `CREATE TABLE chat_conversations (id TEXT PRIMARY KEY, kind TEXT, pair_key TEXT, title TEXT, created_by_id TEXT, deleted_at INTEGER, created_at INTEGER, updated_at INTEGER)`,
    `CREATE TABLE chat_participants (id TEXT PRIMARY KEY, conversation_id TEXT, person_id TEXT, last_read_at INTEGER, pinned INTEGER, hidden_at INTEGER, left_at INTEGER, created_at INTEGER)`,
    `CREATE TABLE chat_messages (id TEXT PRIMARY KEY, conversation_id TEXT, author_id TEXT, body TEXT, file_id TEXT, deleted_at INTEGER, pinned_at INTEGER, created_at INTEGER)`,
    `CREATE TABLE chat_stars (id TEXT PRIMARY KEY, message_id TEXT, person_id TEXT, created_at INTEGER)`,
    `INSERT INTO people VALUES ('me','Me',NULL,'u1','active',0),('other','Other',NULL,'u2','active',0),('demo','Demo',NULL,'u3','active',1)`,
    `INSERT INTO chat_conversations VALUES ('team','team','team',NULL,NULL,NULL,1,1),('direct','direct','me:other',NULL,'me',NULL,1,1),('private','direct','other:demo',NULL,'other',NULL,1,1),('left','group',NULL,'Left group','other',NULL,1,1),('demo','direct','me:demo',NULL,'me',NULL,1,1)`,
    `INSERT INTO chat_participants VALUES ('p1','direct','me',100,0,NULL,NULL,1),('p2','direct','other',NULL,0,NULL,NULL,1),('p3','private','other',NULL,0,NULL,NULL,1),('p4','left','me',NULL,0,NULL,200,1),('p5','demo','me',NULL,0,NULL,NULL,1),('p6','demo','demo',NULL,0,NULL,NULL,1)`,
    `INSERT INTO chat_messages VALUES ('a','direct','other','Already read',NULL,NULL,NULL,100),('b','direct','other','Unread',NULL,NULL,NULL,200),('c','direct','me','My reply',NULL,NULL,NULL,300),('d','direct','other','Deleted',NULL,500,NULL,400),('e','team','other','Team unread',NULL,NULL,NULL,200),('f','private','other','Private',NULL,NULL,NULL,200),('g','left','other','Left',NULL,NULL,NULL,200),('h','demo','demo','Demo',NULL,NULL,NULL,200)`,
  ];
  for (const statement of statements) await db.run(sql.raw(statement));
});

describe("batched chat reads", () => {
  it("counts only new, nondeleted messages from others in visible conversations", async () => {
    expect(await unreadChatCount()).toBe(2);
  });

  it("keeps previews and unread counts without exposing private, left or demo chats", async () => {
    const page = await loadChatPage(null);
    expect(page.items.map((item) => item.id).sort()).toEqual(["direct", "team"]);
    expect(page.items.find((item) => item.id === "direct")).toMatchObject({
      preview: "You: My reply", unread: 1,
    });
    expect(page.items.find((item) => item.id === "team")?.unread).toBe(1);
  });

  it("polling returns the authorized thread without loading sidebar summaries", async () => {
    const page = await loadChatPage("direct", true);
    expect(page.items).toEqual([]);
    expect(page.starred).toEqual([]);
    expect(page.thread?.messages).toHaveLength(4);
    expect(page.thread?.messages.at(-1)?.body).toBe("Message deleted");
    expect((await loadChatPage("private", true)).thread).toBeNull();
    expect((await loadChatPage("left", true)).thread).toBeNull();
    expect((await loadChatPage("demo", true)).thread).toBeNull();
  });
});
