import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), signOut: vi.fn(), person: vi.fn(), reporting: vi.fn(),
  select: vi.fn(), refreshSession: vi.fn(), cookie: "remember_me",
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ cookie: mocks.cookie }) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession, signOut: mocks.signOut } } }));
vi.mock("@/lib/db", () => ({ db: {
  query: { people: { findFirst: mocks.person }, reportingRelationships: { findMany: mocks.reporting } },
  select: mocks.select,
  update: () => ({ set: () => ({ where: mocks.refreshSession }) }),
} }));

import { getAuthContext, hasPermission } from "@/lib/auth/context";

describe("auth context after login", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.cookie = "remember_me";
    mocks.getSession.mockResolvedValue({
      user: { id: "user-1", email: "test@example.test", name: "Test" },
      session: { createdAt: new Date(), token: "test-token" },
    });
    mocks.person.mockResolvedValue({ id: "person-1", mustChangePassword: false });
    mocks.reporting.mockResolvedValue([
      { superiorId: "person-1", personId: "report-1" },
      { superiorId: "manager-1", personId: "person-1" },
    ]);
    mocks.select.mockImplementation((fields: Record<string, unknown>) => {
      const builder = {
        from: () => builder,
        innerJoin: () => builder,
        where: async () => "perm" in fields
          ? [{ perm: "task:create" }, { perm: "task:create" }]
          : [{ key: "system_admin" }, { key: "role-with-no-permissions" }],
      };
      return builder;
    });
  });

  it("preserves explicit permissions, all roles and both reporting directions", async () => {
    const ctx = await getAuthContext();
    expect(ctx?.permissionKeys).toEqual(["task:create"]);
    expect(ctx?.roleKeys).toEqual(["system_admin", "role-with-no-permissions"]);
    expect(ctx?.subordinateIds).toEqual(["report-1"]);
    expect(ctx?.superiorIds).toEqual(["manager-1"]);
    expect(hasPermission(ctx!, "administration:manage")).toBe(false);
  });

  it("rejects a missing session without reading organization data", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect(await getAuthContext()).toBeNull();
    expect(mocks.person).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("still ends remembered sessions beyond the absolute cap", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "user-1" }, session: { createdAt: new Date(0), token: "test-token" },
    });
    expect(await getAuthContext()).toBeNull();
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.person).not.toHaveBeenCalled();
  });

  it("still refreshes the idle expiry for short sessions", async () => {
    mocks.cookie = "dont_remember=1";
    await getAuthContext();
    expect(mocks.refreshSession).toHaveBeenCalledOnce();
  });
});
