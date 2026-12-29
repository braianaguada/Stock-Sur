import { describe, expect, it } from "vitest";
import { optionalPurchaseCostFields, purchaseCostFields } from "./purchase-cost";
import type { StockMovementForm } from "./types";

const form: StockMovementForm = { item_id: "item", type: "IN", adjustment_direction: "ADD", quantity: "10", reference: "" };
describe("purchase cost snapshots", () => {
  it("preserves independent receipt costs, decimal comma, and supplier without changing sale price", () => {
    expect(purchaseCostFields({ ...form, unit_cost_ars: "550,50", purchase_supplier: " A " })).toEqual({ unit_cost_ars: 550.5, purchase_supplier: "A" });
    expect(purchaseCostFields({ ...form, type: "ADJUSTMENT", unit_cost_ars: "450" }).unit_cost_ars).toBe(450);
  });
  it("distinguishes unknown, empty, deliberate free purchase and supplier-only traceability", () => {
    expect(optionalPurchaseCostFields({...form,unit_cost_ars:" "})).toEqual({});
    expect(optionalPurchaseCostFields({...form,unit_cost_ars:"0"})).toEqual({unit_cost_ars:0,purchase_supplier:null});
    expect(optionalPurchaseCostFields({...form,purchase_supplier:"A"})).toEqual({unit_cost_ars:null,purchase_supplier:"A"});
  });
  it.each(["-1","NaN","Infinity","abc","1,000.25","1e3"])("rejects invalid or ambiguous cost %s", value => {
    expect(() => purchaseCostFields({...form,unit_cost_ars:value})).toThrow(/costo unitario/);
  });
  it.each(["OUT","ADJUSTMENT"] as const)("never submits stale costs for removals (%s)",type=>{
    const remove={...form,type,adjustment_direction:"REMOVE" as const,unit_cost_ars:"550",purchase_supplier:"A"};
    expect(purchaseCostFields(remove)).toEqual({unit_cost_ars:null,purchase_supplier:null});
    expect(optionalPurchaseCostFields(remove)).toEqual({});
  });
});
