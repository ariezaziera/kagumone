import { describe, expect, it } from "vitest";
import { DEFAULT_KPI_THRESHOLDS, kpiPercent, kpiStatus, parseCategories, parseThresholds } from "@/lib/kpi-rules";

describe("kpi helpers", () => {
  it("computes a percent only when there is an actual and a positive target", () => {
    expect(kpiPercent(10, 7)).toBe(70);
    expect(kpiPercent(10, null)).toBeNull();
    expect(kpiPercent(0, 5)).toBeNull();
  });
  it("applies the thresholds", () => {
    const t = DEFAULT_KPI_THRESHOLDS;
    expect(kpiStatus(100, t)).toBe("on_track");
    expect(kpiStatus(99, t)).toBe("close");
    expect(kpiStatus(70, t)).toBe("close");
    expect(kpiStatus(69, t)).toBe("behind");
    expect(kpiStatus(null, t)).toBe("none");
  });
  it("falls back to the defaults for bad threshold settings", () => {
    expect(parseThresholds("nope")).toEqual(DEFAULT_KPI_THRESHOLDS);
    expect(parseThresholds(JSON.stringify({ onTrack: 50, close: 80 }))).toEqual(DEFAULT_KPI_THRESHOLDS);
    expect(parseThresholds(JSON.stringify({ onTrack: 90, close: 60 }))).toEqual({ onTrack: 90, close: 60 });
  });
  it("cleans a category list", () => {
    expect(parseCategories("Content, leads\n content ,, ")).toEqual(["content", "leads"]);
  });
});
