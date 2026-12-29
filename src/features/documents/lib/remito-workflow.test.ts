import { describe, it, expect } from "vitest";
import { evaluateReturnSelection, initialReturnSelection, selectAllAvailable, isMissingRemitoRpc, type ReturnLineContext } from "./remito-workflow";

const row = (overrides: Partial<ReturnLineContext> = {}): ReturnLineContext => ({ originLineId: "line-1", itemId: "item-1", sku: "10001", description: "Caño", unit: "m", unitPrice: 12100, lineTotal: 151250, taxPct: 21, originalQty: 12.5, returnedQty: 2.5, availableQty: 10, selectedQty: 3.5, availableAmount: 121000, blockedReason: null, ...overrides });
describe("return selection from immutable historic lines", () => {
  it("starts a new return at zero, preserves saved draft quantity and only selects available", () => {
    const rows = [row(), row({originLineId:"line-2", blockedReason:"Histórico ambiguo", availableQty:0})];
    expect(initialReturnSelection(rows,false)).toEqual({"line-1":"0","line-2":"0"});
    expect(initialReturnSelection(rows,true)).toEqual({"line-1":"3.5","line-2":"3.5"});
    expect(selectAllAvailable(rows)).toEqual({"line-1":"10","line-2":"0"});
    expect(evaluateReturnSelection(rows,{"line-1":"0","line-2":"1"}).valid).toBe(false);
  });
  it("values the partial according to the line total and final available amount", () => {
    const report=evaluateReturnSelection([row()], {"line-1":"3,5"});
    expect(report).toMatchObject({valid:true,total:42350,subtotal:35000,tax:7350,remaining:121000,after:78650, quantities:[{origin_line_id:"line-1",quantity:3.5}]});
    expect(evaluateReturnSelection([row()], {"line-1":"10"})).toMatchObject({total:121000,after:0});
  });
  it("accounts for rounding residue on final partial with historical discount", () => {
    const report=evaluateReturnSelection([row({originalQty:3, returnedQty:2,availableQty:1,lineTotal:100,availableAmount:33.33,taxPct:21})], {"line-1":"1"});
    expect(report).toMatchObject({total:33.33, subtotal:27.54, tax:5.79, after:0, valid:true});
  });
  it("preserves units and blocks excess, fractional integer units, duplicates and malformed inputs", () => {
    expect(evaluateReturnSelection([row()],{"line-1":"10.001"}).valid).toBe(false);
    expect(evaluateReturnSelection([row({unit:"un"})],{"line-1":"1.5"}).valid).toBe(false);
    expect(evaluateReturnSelection([row(),row()],{"line-1":"1"}).valid).toBe(false);
    expect(evaluateReturnSelection([row()],{"line-1":"1e2"}).valid).toBe(false);
    expect(evaluateReturnSelection([row()],{"line-1":"0","stale":"1"}).valid).toBe(false);
    expect(evaluateReturnSelection([row(),row({originLineId:"line-2",unitPrice:500,lineTotal:605,originalQty:1,returnedQty:0,availableQty:1,availableAmount:605})],{"line-1":"2","line-2":"1"}).total).toBe(24805);
  });
  it("deliberately uses zero value for inventory-only returns", () => {
    expect(evaluateReturnSelection([row({taxPct:null})], {"line-1":"2"}, true)).toMatchObject({valid:true,total:0,subtotal:0,tax:0,after:0});
  });
  it("distinguishes missing RPC from permission and other failures", () => {
    expect(isMissingRemitoRpc({code:"PGRST202"},"get_remito_workflow_capability")).toBe(true);
    expect(isMissingRemitoRpc({code:"42883",message:"function missing_helper() does not exist"},"get_remito_workflow_capability")).toBe(false);
    expect(isMissingRemitoRpc({code:"42501"},"get_remito_workflow_capability")).toBe(false);
  });
});
