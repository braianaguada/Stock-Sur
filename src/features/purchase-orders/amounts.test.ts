import { describe, expect, it } from "vitest";
import { orderAmountBreakdown } from "./amounts";
describe("Totales de orden congelados",()=>{
  it("aplica IVA y flete independientemente sobre neto del RPC",()=>{
    expect(orderAmountBreakdown(200,{vat_rate_snapshot:21,freight_rate_snapshot:10})).toEqual({net:200,vat:42,freight:20,total:262,hasCharges:true});
  });
  it("preserva una orden histórica o manual sin porcentajes",()=>{
    expect(orderAmountBreakdown(262,{})).toEqual({net:262,vat:0,freight:0,total:262,hasCharges:false});
    expect(orderAmountBreakdown(262,{vat_rate_snapshot:0,freight_rate_snapshot:0}).total).toBe(262);
  });
});
