import { describe, expect, it } from "vitest";
import { summarizeStockCostLots, stockCostLotsSchema, type StockCostLot } from "./cost-lots";

const lot = (id: string, cost: number | null, qty: number, kind: StockCostLot["kind"]="PURCHASE"): StockCostLot => ({
  id, acquired_at:"2026-10-27T12:00:00Z",kind,supplier:null,unit_cost_ars:cost,
  received_quantity:10,remaining_quantity:qty,remaining_value_ars:cost===null?null:cost*qty,
});
describe("stock cost lot facts",()=>{
  it("preserves distinct snapshot prices, treats explicit zero as known, unknown separately and never sums negative value",()=>{
    const lots=[lot("a",550,3),lot("b",450,8),lot("c",null,2,"OPENING"),lot("d",0,4),lot("e",null,-1,"SHORTAGE"),lot("f",400,-2)];
    expect(summarizeStockCostLots(lots)).toEqual({knownValue:5250,knownQuantity:15,unvaluedQuantity:2,shortageQuantity:3,remainingQuantity:14});
  });
  it("accepts opening/shortage quantities and rejects malformed numeric data",()=>{
    expect(stockCostLotsSchema.parse([lot("a",null,-3,"OPENING")])[0].remaining_quantity).toBe(-3);
    expect(()=>stockCostLotsSchema.parse([{...lot("a",10,2),unit_cost_ars:-1}])).toThrow();
    expect(()=>stockCostLotsSchema.parse([{...lot("a",10,2),acquired_at:"invalid"}])).toThrow();
  });
});
