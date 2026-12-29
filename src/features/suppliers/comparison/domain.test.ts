import { describe, expect, it } from "vitest";
import { buildSupplierComparisonGroups, estimateComparablePurchase, groupComparisonSelectionBySupplier, normalizeComparisonDescription, normalizeComparisonSearch, suggestedEquivalence, type SupplierComparisonOffer } from "@/features/suppliers/comparison/domain";

const offer = (overrides: Partial<SupplierComparisonOffer> & Pick<SupplierComparisonOffer, "id" | "cost" | "currency">): SupplierComparisonOffer => ({
  versionId: "version-1", supplierId: "supplier-1", supplierName: "Proveedor", listName: "Lista",
  description: "Compresor Embraco 1/3 R134", normalizedDescription: null, supplierCode: null, matchedItemId: null,
  taxTreatment: "EXCLUDED", vatRate: 21,
  ...overrides,
});

describe("supplier comparison domain", () => {
  it("normaliza de forma estable pero solo agrupa coincidencias exactas", () => {
    expect(normalizeComparisonDescription("  Caño cobre, 1/2 ” ")).toBe("CANO COBRE 1 2");
    const groups = buildSupplierComparisonGroups([
      offer({ id: "a", cost: 100, currency: "USD", description: "Compresor Émbraco" }),
      offer({ id: "b", cost: 90, currency: "USD", description: "COMPRESOR EMBRACO" }),
      offer({ id: "c", cost: 80, currency: "USD", description: "Compresor Embraco 1/3" }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.find((group) => group.offers.length === 2)?.matchKind).toBe("NORMALIZED_EXACT");
  });

  it("prioriza matched_item_id sin fingir similitud textual", () => {
    const groups = buildSupplierComparisonGroups([
      offer({ id: "a", cost: 100, currency: "ARS", description: "Texto A", matchedItemId: "item-1" }),
      offer({ id: "b", cost: 120, currency: "ARS", description: "Texto B", matchedItemId: "item-1" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].matchKind).toBe("MATCHED_ITEM");
  });

  it("calcula ranking y diferencia por moneda sin FX", () => {
    const [group] = buildSupplierComparisonGroups([
      offer({ id: "ars-low", cost: 100, currency: "ARS" }),
      offer({ id: "ars-high", cost: 125, currency: "ARS" }),
      offer({ id: "usd", cost: 1, currency: "USD" }),
    ], null, { "ars-low": {unit:"M",quantityPerPrice:1}, "ars-high": {unit:"M",quantityPerPrice:1}, usd: {unit:"M",quantityPerPrice:1} });
    expect(group.offers.find((row) => row.id === "ars-low")?.rank).toBe(1);
    expect(group.offers.find((row) => row.id === "ars-high")?.differencePercent).toBe(25);
    expect(group.offers.find((row) => row.id === "usd")?.rank).toBeNull();
    expect(group.offers.find((row) => row.id === "usd")?.arsReference).toBeNull();
  });

  it("agrega una referencia ARS con FX sin alterar precio ni ranking original", () => {
    const [group] = buildSupplierComparisonGroups([
      offer({ id: "ars", cost: 1500, currency: "ARS" }),
      offer({ id: "usd", cost: 1, currency: "USD" }),
    ], 1400, {ars:{unit:"M",quantityPerPrice:1},usd:{unit:"M",quantityPerPrice:1}});
    const usd = group.offers.find((row) => row.id === "usd");
    expect(usd?.cost).toBe(1);
    expect(usd?.arsReference).toBe(1400);
    expect(usd?.rank).toBeNull();
    expect(usd?.referenceRank).toBe(1);
    expect(group.offers.find((row) => row.id === "ars")?.referenceDifferencePercent).toBeCloseTo(7.1428, 3);
  });

  it("normaliza la búsqueda antes de enviarla al filtro de base", () => {
    expect(normalizeComparisonSearch("  Caño 1/2, frío  ")).toBe("CANO 1 2 FRIO");
    expect(normalizeComparisonSearch("a")).toBe("A");
  });

  it("agrupa la bandeja por proveedor y totaliza cada moneda sin convertir", () => {
    const groups = groupComparisonSelectionBySupplier([
      offer({ id: "a", supplierId: "supplier-a", supplierName: "Proveedor A", cost: 100, currency: "ARS" }),
      offer({ id: "b", supplierId: "supplier-a", supplierName: "Proveedor A", cost: 25, currency: "ARS" }),
      offer({ id: "c", supplierId: "supplier-b", supplierName: "Proveedor B", cost: 2, currency: "USD" }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].totals).toEqual({ ARS: 125 });
    expect(groups[1].totals).toEqual({ USD: 2 });
  });

  it("exige IVA conocido y normaliza bases distintas con una tasa válida", () => {
    const [unknown] = buildSupplierComparisonGroups([
      offer({ id: "a", cost: 100, currency: "ARS", taxTreatment: "UNKNOWN" }),
    ]);
    const [mixed] = buildSupplierComparisonGroups([
      offer({ id: "a", cost: 100, currency: "ARS", taxTreatment: "INCLUDED" }),
      offer({ id: "b", cost: 90, currency: "ARS", taxTreatment: "EXCLUDED" }),
    ]);
    expect(unknown.taxComparable).toBe(false);
    expect(mixed.taxComparable).toBe(true); // mixed fiscal labels can be converted to a known net amount
  });
  it("does not rank unconfirmed packages even when the matched SKU and price look comparable", () => {
    const [group] = buildSupplierComparisonGroups([
      offer({id:"roll",cost:100,currency:"ARS",matchedItemId:"one",importedContentUnit:"M",importedContentValue:50}),
      offer({id:"meter",cost:3,currency:"ARS",matchedItemId:"one"}),
    ], 1400);
    expect(group.offers.every(row => row.rank === null && row.referenceRank === null && row.reviewReason === "UNIT")).toBe(true);
    expect(suggestedEquivalence(group.offers.find(row=>row.id==="roll")!)).toEqual({unit:"M",quantityPerPrice:50});
  });
  it("compares net cost per explicitly confirmed unit with different packages and IVA", () => {
    const [group] = buildSupplierComparisonGroups([
      offer({id:"roll",cost:121,currency:"ARS",taxTreatment:"INCLUDED",matchedItemId:"one"}),
      offer({id:"meter",cost:3,currency:"ARS",matchedItemId:"one"}),
      offer({id:"wrong-unit",cost:1,currency:"ARS",matchedItemId:"one"}),
      offer({id:"unknown-tax",cost:.01,currency:"ARS",taxTreatment:"UNKNOWN",matchedItemId:"one"}),
    ], null, {roll:{unit:"M",quantityPerPrice:50},meter:{unit:"M",quantityPerPrice:1},"wrong-unit":{unit:"UNIT",quantityPerPrice:1},"unknown-tax":{unit:"M",quantityPerPrice:1}});
    expect(group.offers.find(row=>row.id==="roll")?.netPerUnit).toBeCloseTo(2);
    expect(group.offers.find(row=>row.id==="roll")?.rank).toBe(1);
    expect(group.offers.find(row=>row.id==="meter")?.differencePercent).toBeCloseTo(50);
    expect(group.offers.find(row=>row.id==="wrong-unit")?.rank).toBeNull();
    expect(group.offers.find(row=>row.id==="unknown-tax")?.reviewReason).toBe("TAX");
  });
  it("does not assume a missing supplier IVA rate or unsafe factor", () => {
    const [group] = buildSupplierComparisonGroups([
      offer({id:"unknown-vat",cost:1,currency:"ARS",vatRate:null}),
      offer({id:"zero-factor",cost:1,currency:"ARS"}),
    ], null, {"unknown-vat":{unit:"UNIT",quantityPerPrice:1},"zero-factor":{unit:"M",quantityPerPrice:0}});
    expect(group.offers.find(row=>row.id==="unknown-vat")?.reviewReason).toBe("VAT");
    expect(group.offers.find(row=>row.id==="zero-factor")?.reviewReason).toBe("UNIT");
  });
});

describe("estimated purchase by complete supplier presentations",()=>{
  it("accounts for extra material from package rounding; a cheaper net unit may cost more at checkout",()=>{
    const [group]=buildSupplierComparisonGroups([
      offer({id:"roll",cost:100,currency:"ARS",matchedItemId:"item"}),
      offer({id:"meter",cost:3,currency:"ARS",matchedItemId:"item"}),
    ],null,{roll:{unit:"M",quantityPerPrice:50},meter:{unit:"M",quantityPerPrice:1}});
    const estimate=estimateComparablePurchase(group.offers,"M",51,"ARS",null);
    expect(estimate.map(row=>[row.id,row.presentations,row.outlay])).toEqual([["meter",51,153],["roll",2,200]]);
    expect(estimate[1].covered).toBe(100);
    expect(estimateComparablePurchase(group.offers,"M",51,"USD",null)).toEqual([]);
  });
});
