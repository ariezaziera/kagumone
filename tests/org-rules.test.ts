import { describe, expect, it } from "vitest";
import { wouldCreateCycle } from "@/lib/org-rules";

const edges = [
  { personId: "staff", superiorId: "lead" },
  { personId: "lead", superiorId: "boss" },
];

describe("reporting loops", () => {
  it("blocks reporting to oneself", () => {
    expect(wouldCreateCycle([], "a", "a")).toBe(true);
  });
  it("blocks a direct and a longer loop", () => {
    expect(wouldCreateCycle(edges, "lead", "staff")).toBe(true);
    expect(wouldCreateCycle(edges, "boss", "staff")).toBe(true);
  });
  it("allows a second superior and unrelated people", () => {
    expect(wouldCreateCycle(edges, "staff", "boss")).toBe(false);
    expect(wouldCreateCycle(edges, "intern", "lead")).toBe(false);
  });
  it("terminates on data that already loops", () => {
    const loop = [{ personId: "a", superiorId: "b" }, { personId: "b", superiorId: "a" }];
    expect(wouldCreateCycle(loop, "c", "a")).toBe(false);
  });
});
