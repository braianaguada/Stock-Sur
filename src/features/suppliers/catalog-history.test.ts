import {describe,it,expect} from "vitest";
import {previousComparableOffers} from "./catalog-history";
import type {CatalogLine} from "./types";
const line=(id:string,props:Partial<CatalogLine>={}):CatalogLine=>({id,supplier_code:"C1",raw_description:"Manguera cristal",cost:100,currency:"ARS",tax_treatment:"EXCLUDED",presentation_raw:"Rollo de 50 m",content_value:50,content_unit:"M",...props});
describe("comparison of supplier list versions",()=>{
  it("keeps old list prices separate and computes variation only for a unique equivalent offer",()=>{
    expect(previousComparableOffers([line("new",{cost:120})],[line("old")]).get("new")).toEqual({cost:100,change:expect.closeTo(20)});
  });
  it("does not compare a changed package, unknown fiscal basis, currency or ambiguous code",()=>{
    for(const old of [[line("a",{presentation_raw:"Rollo de 100 m",content_value:100})],[line("b",{currency:"USD"})],[line("a"),line("b")],[line("c",{tax_treatment:"UNKNOWN"})]])expect(previousComparableOffers([line("new",{cost:120})],old).size).toBe(0);
  });
});