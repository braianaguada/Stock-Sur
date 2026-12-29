import { describe, it, expect } from "vitest";
import { equivalentPeriod, numeric, sumBucketField, ratioChange, baseProducts, parseProduct, csvRanking, isMissingAnalysisRpc, readRange } from "./analysis-model";

describe("analysis period and data boundaries", () => {
  it("compares month-to-date against equal prior calendar days", () => {
    expect(equivalentPeriod({ from: "2026-12-01", to: "2026-12-29" }, "month")).toEqual({ from: "2026-11-01", to: "2026-11-29" });
    expect(equivalentPeriod({ from: "2026-01-01", to: "2026-01-05" }, "month")).toEqual({ from: "2025-12-01", to: "2025-12-05" });
  });
  it("uses equally long preceding dates when the prior month is shorter; validates custom", () => {
    expect(equivalentPeriod({ from: "2026-03-01", to: "2026-03-31" }, "month")).toEqual({ from: "2026-01-29", to: "2026-02-28" });
    expect(equivalentPeriod({ from: "2024-03-01", to: "2024-03-29" }, "month")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(equivalentPeriod({ from: "2026-12-29", to: "2026-12-29" }, "day")).toEqual({ from: "2026-12-28", to: "2026-12-28" });
    expect(equivalentPeriod({ from: "2026-02-30", to: "2026-03-01" }, "custom")).toBeUndefined();
    expect(readRange(new URLSearchParams("period=custom&from=2026-01-02&to=2026-01-04"))).toEqual({ from: "2026-01-02", to: "2026-01-04", granularity: "day" });
  });
  it("does not treat missing data, empty strings, or nonpositive base as a comparative zero", () => {
    expect(numeric(null)).toBeNull(); expect(numeric("")).toBeNull(); expect(numeric("0")).toBe(0);
    expect(ratioChange(100, 0)).toBeNull(); expect(ratioChange(100, -10)).toBeNull();
    expect(ratioChange(0, 200)).toBe(-100); expect(ratioChange(120, 100)).toBe(20);
    expect(sumBucketField({ products: {}, timeseries: { buckets: [{ netRevenue: 4 }, {}] } }, "netRevenue")).toBeNull();
    expect(sumBucketField({ products: {}, timeseries: { buckets: [{ netRevenue: 4 }, { netRevenue: -4 }] } }, "netRevenue")).toBe(0);
  });
  it("uses only supplied v2 top revenue rows and preserves unit, partial cost and signed share", () => {
    const data = { timeseries: {}, products: { totals: { revenue: 80 }, topItems: [
      { itemId: "a", name: "Caño", sku: "1", unit: "m", revenue: 100, quantity: 4, knownCostLines: 1, lineCount: 2, cost: 30 },
      { itemId: "b", name: "Válvula", sku: "2", unit: "un", revenue: -20, quantity: -1, knownCostLines: 0, lineCount: 2, cost: 0 },
    ] } };
    expect(baseProducts(data)).toEqual([expect.objectContaining({ unit: "m", revenue: 100, sharePct: 125, cost: 30 }), expect.objectContaining({ unit: "un", quantity: -1, sharePct: -25, cost: null })]);
  });
  it("keeps SKU with mixed units grouped without synthetic quantity and exposes only known cost", () => {
    const row = parseProduct({ name: "Caño", itemId: "id", unit: null, quantity: null, unitBreakdown: [{ unit: "m", quantity: 3.25 }, { unit: "un", quantity: 7 }], cost: null, knownCost: 20, grossProfit: null, knownGrossProfit: 30, knownCostLines: 1, lineCount: 2 });
    expect(row).toMatchObject({ unit: "Varias unidades", unitFilter: null, quantity: null, unitBreakdown: [{ unit: "m", quantity: 3.25 }, { unit: "un", quantity: 7 }], cost: 20, grossProfit: 30 });
  });
  it("only falls back for explicitly missing RPC and guards CSV formulas", () => {
    expect(isMissingAnalysisRpc({ code: "PGRST202" })).toBe(true);
    expect(isMissingAnalysisRpc({ code: "42883", message: "function get_dashboard_analysis_products(uuid) does not exist" })).toBe(true);
    expect(isMissingAnalysisRpc({ code: "42883", message: "function missing_helper() does not exist" })).toBe(false);
    expect(isMissingAnalysisRpc({ code: "42501" })).toBe(false);
    expect(isMissingAnalysisRpc({ code: "503" })).toBe(false);
    const csv = csvRanking([parseProduct({ name: "=HYPERLINK()", sku: "@example", unit: "un", quantity: -2 })]);
    expect(csv).toContain(`"'=HYPERLINK()"`); expect(csv).toContain(`"'@example"`); expect(csv).toContain('"-2"');
  });
});
