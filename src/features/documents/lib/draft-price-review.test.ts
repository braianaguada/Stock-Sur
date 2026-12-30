import { describe, expect, it } from "vitest";
import { applyDraftPriceChoice, hasVerifiedCatalogPrice, inspectDraftPricing } from "./draft-price-review";
import type { LineDraft, PriceListItemRow } from "../types";
import { EMPTY_LINE } from "../constants";

const line=(id:string,price:number, mode:LineDraft["pricing_mode"]="LIST_PRICE"):LineDraft=>({...EMPTY_LINE,item_id:id,sku_snapshot:id,description:`Histórico ${id}`,unit:"m",quantity:1,unit_price:price,suggested_unit_price:price,pricing_mode:mode});
const row=(id:string,calculated_price:number, extra:Partial<PriceListItemRow&{needs_recalculation:boolean}>={}):PriceListItemRow&{needs_recalculation?:boolean}=>({item_id:id,is_active:true,base_cost:100,calculated_price,flete_pct:10,utilidad_pct:55,impuesto_pct:21,manual_price_enabled:false,final_price_override:null,manual_price_note:null,...extra});
const items=new Map(["a","b","c"].map(id=>[id,{id,sku:id,name:`Nombre nuevo ${id}`,unit:"m"}]));
const rounding={enabled:true,increment:100};

describe("explicit document price review",()=>{
 it("detects each changed line even when grand total stays identical and retains product snapshots",()=>{
  const lines=[line("a",200),line("b",300),line("c",55,"MANUAL_PRICE"),{...EMPTY_LINE,description:"Libre",unit_price:121}];
  const prices=new Map([["a",row("a",301)],["b",row("b",199)],["c",row("c",999)]]);
  const review=inspectDraftPricing({lines,items,prices,rounding,ready:true});
  expect(review.changes.map(change=>change.index)).toEqual([0,1]);
  expect(review.beforeTotal).toBe(review.currentTotal);
  expect(lines[0].unit_price).toBe(200);
  const updated=applyDraftPriceChoice(lines,review,"update","actor","2026-12-29");
  expect(updated.map(l=>l.unit_price)).toEqual([300,200,55,121]);
  expect(updated[0].description).toBe("Histórico a");
  const kept=applyDraftPriceChoice(lines,review,"keep","actor","2026-12-29");
  expect(kept.map(l=>l.unit_price)).toEqual([200,300,55,121]);
  expect(kept[0]).toMatchObject({pricing_mode:"MANUAL_PRICE",suggested_unit_price:300,price_overridden_by:"actor"});
  expect(inspectDraftPricing({lines:kept,items,prices,rounding,ready:true}).changes).toEqual([]);
 });
 it("fails closed on missing company/price data, pending formulas and changed sale units",()=>{
  const lines=[line("a",200),line("b",300)];
  const pending=new Map([["a",row("a",301,{needs_recalculation:true})]]);
  expect(inspectDraftPricing({lines,items,prices:pending,rounding,ready:false}).blocked).toHaveLength(1);
  const reviewed=inspectDraftPricing({lines,items,prices:pending,rounding,ready:true});
  expect(reviewed.blocked).toHaveLength(2);
  expect(applyDraftPriceChoice(lines,reviewed,"update",undefined,"")).toBe(lines);
  expect(inspectDraftPricing({lines:[line("a",200)],items:new Map([["a",{id:"a",sku:"a",name:"A",unit:"kg"}]]),prices:new Map([["a",row("a",200)]]),rounding,ready:true}).blocked[0]).toMatch(/unidad/);
 });
 it("keeps a valid override independent from a pending formula and never rounds it",()=>{
  const override=row("a",199,{manual_price_enabled:true,final_price_override:157,needs_recalculation:true});
  expect(hasVerifiedCatalogPrice(override)).toBe(true);
  const review=inspectDraftPricing({lines:[line("a",200)],items,prices:new Map([["a",override]]),rounding,ready:true});
  expect(review.changes[0].current.unit_price).toBe(157);
  expect(hasVerifiedCatalogPrice(row("a",0,{manual_price_enabled:true,final_price_override:0}))).toBe(true);
  expect(hasVerifiedCatalogPrice(row("a",0,{base_cost:null}))).toBe(false);
  expect(hasVerifiedCatalogPrice(row("a",0,{base_cost:0}))).toBe(true);
  expect(hasVerifiedCatalogPrice(row("a",100,{manual_price_enabled:true,final_price_override:null}))).toBe(false);
  const unknown=row("a",0,{base_cost:null,manual_price_enabled:true,final_price_override:157});
  expect(hasVerifiedCatalogPrice(unknown)).toBe(true);
  expect(inspectDraftPricing({lines:[line("a",157,"MANUAL_MARGIN")],items,prices:new Map([["a",unknown]]),rounding,ready:true}).blocked).toHaveLength(1);
 });
});
