import { describe, expect, it, vi } from "vitest";
import { isActionFailure, readableError, safeAction, unwrap } from "@/lib/safe-action";

describe("safe actions", () => {
  it("returns a readable failure instead of throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const act = safeAction(async (_form: string) => {
      throw new Error("The end date must be after the start date.");
    });
    const result = await act("x");
    expect(isActionFailure(result) && result.error).toBe("The end date must be after the start date.");
  });
  it("passes a normal result through untouched", async () => {
    const act = safeAction(async (n: number) => ({ id: n }));
    expect(await act(3)).toEqual({ id: 3 });
  });
  it("does not leak database errors", () => {
    expect(readableError(new Error("SQLITE_CONSTRAINT: FOREIGN KEY constraint failed"))).toMatch(/Something went wrong/);
    expect(readableError("odd")).toMatch(/Something went wrong/);
  });
  it("reads the first zod message", () => {
    const zod = Object.assign(new Error("[ {...} ]"), { name: "ZodError", issues: [{ message: "Choose a start date." }] });
    expect(readableError(zod)).toBe("Choose a start date.");
  });
  it("lets redirects and not-found through", async () => {
    const act = safeAction(async () => {
      throw Object.assign(new Error("r"), { digest: "NEXT_REDIRECT;replace;/x" });
    });
    await expect(act()).rejects.toThrow();
  });
  it("unwrap turns a failure back into a throw", async () => {
    await expect(unwrap(Promise.resolve({ actionFailed: true as const, error: "No." }))).rejects.toThrow("No.");
    expect(await unwrap(Promise.resolve(5))).toBe(5);
  });
});
