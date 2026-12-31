import { describe, expect, it } from "vitest";
import { analyzePurchaseCosts } from "./purchase-cost-insights";
import type { StockCostLot } from "./cost-lots";

const lot = (id: string, cost: number | null, qty: number, date: string, kind: StockCostLot["kind"] = "PURCHASE", remaining = qty): StockCostLot => ({
  id, kind, acquired_at: date, supplier: null, unit_cost_ars: cost,
  received_quantity: qty, remaining_quantity: remaining, remaining_value_ars: cost === null ? null : cost * Math.max(0, remaining),
});
describe("purchase cost insights", () => {
  it("keeps 500m at $1,000 and 400m at $1,200, rather than repricing old stock", () => {
    const a = lot("a", 1000, 500, "2026-10-12T12:00:00Z");
    const b = lot("b", 1200, 400, "2026-12-22T12:00:00Z");
    const result = analyzePurchaseCosts([b,a]);
    expect(result.remainingQuantity).toBe(900);
    expect(result.knownValue).toBe(980000);
    expect(result.averageKnownCost).toBeCloseTo(1088.888888889);
    expect(result.latest?.unitCost).toBe(1200);
    expect(result.variationPct).toBeCloseTo(20);
    const sold = analyzePurchaseCosts([{...a,remaining_quantity:0,remaining_value_ars:0},{...b,remaining_quantity:300,remaining_value_ars:360000}]);
    expect(sold.knownValue).toBe(360000);
    expect(sold.averageKnownCost).toBe(1200);
    expect(sold.points).toHaveLength(2);
  });
  it("excludes estimates from confirmed cost average and purchase history",()=>{
    const result=analyzePurchaseCosts([lot("real",1000,4,"2026-10-10T00:00:00Z"),{...lot("estimate",1200,2,"2026-10-11T00:00:00Z"),manual_cost_source:"ESTIMATED"}]);
    expect(result.averageKnownCost).toBe(1000);expect(result.estimatedValue).toBe(2400);expect(result.confirmedCoverage).toBeCloseTo(4/6*100);expect(result.points.map(p=>p.id)).toEqual(["real"]);
  });
  it("does not invent cost, average a shortage, or divide by zero", () => {
    const result = analyzePurchaseCosts([
      lot("a",0,1,"2026-10-10T00:00:00Z"),
      lot("b",800,1,"2026-10-11T00:00:00Z"),
      lot("old",null,8,"2026-10-01T00:00:00Z","OPENING"),
      lot("missing",null,-3,"2026-10-01T00:00:00Z","SHORTAGE"),
    ]);
    expect(result.averageKnownCost).toBe(400);
    expect(result.confirmedCoverage).toBe(20);
    expect(result.variationPct).toBeNull();
    expect(result.shortageQuantity).toBe(3);
    expect(result.unvaluedQuantity).toBe(8);
    expect(result.points.map(p=>p.id)).toEqual(["a","b"]);
  });
});
