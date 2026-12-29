import { describe, expect, it } from "vitest";
import { cartTotals, putCartEntry, supplierCartGroups, validQuantity, supplierMoney } from "./cart";
import type { SupplierComparisonOffer } from "./comparison/domain";
const offer: SupplierComparisonOffer = {id:"a", versionId:"v1",supplierId:"s1",supplierName:"Demo",listName:"Lista",description:"Caño",normalizedDescription:null,supplierCode:null,matchedItemId:null,cost:121,currency:"ARS",taxTreatment:"INCLUDED"};

describe("Carrito de proveedores",()=>{
  it("desglosa desde neto: IVA y flete independientemente, con cantidad",()=>{
    expect(cartTotals(putCartEntry([],offer,2),{vat_rate:21,freight_rate:10})).toEqual({ARS:{net:200,vat:42,freight:20,total:262}});
  });
  it("conserva moneda original y agrupa por proveedor/version",()=>{
    const a=putCartEntry([],offer);
    const b=putCartEntry(a,{...offer,id:"b",versionId:"v2",currency:"USD",taxTreatment:"EXCLUDED",cost:100});
    const c=putCartEntry(b,{...offer,id:"c",supplierId:"s2"});
    expect(supplierCartGroups(c).map(g=>g.length)).toEqual([2,1]);
    expect(cartTotals(b,{vat_rate:21,freight_rate:10})?.USD?.total).toBe(131);
    expect(putCartEntry(c,offer)).toEqual(c);
  });
  it("bloquea moneda/costo/IVA inválido o configuración ausente",()=>{
    expect(cartTotals(putCartEntry([],{...offer,taxTreatment:"UNKNOWN"}),{vat_rate:21,freight_rate:0})).toBeNull();
    expect(cartTotals(putCartEntry([],offer),{})).toBeNull();
    expect(cartTotals(putCartEntry([],offer),{vat_rate:21,freight_rate:101})).toBeNull();
    expect(validQuantity(0)).toBe(false);expect(validQuantity(2.5)).toBe(false);
  });
});
it("never displays a positive sub-cent offer as zero",()=>{
  expect(supplierMoney(.003,"USD")).toBe("USD 0,003");
  expect(supplierMoney(.0000001,"USD")).toBe("< USD 0,000001");
});