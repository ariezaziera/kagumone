import { afterAll, describe, expect, it } from "vitest";
import { register } from "@/instrumentation";

const original = process.env.TZ;
afterAll(() => {
  process.env.TZ = original;
});

describe("server timezone", () => {
  it("reads form times as Malaysia time on a UTC host", () => {
    process.env.TZ = "UTC";
    expect(new Date("2026-12-14T09:00").toISOString()).toBe("2026-12-14T09:00:00.000Z");
    register();
    expect(new Date("2026-12-14T09:00").toISOString()).toBe("2026-12-14T01:00:00.000Z");
    expect(new Date("2026-12-14T00:00:00+08:00").getDate()).toBe(14);
  });
});
