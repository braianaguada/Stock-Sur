
import type { ContentUnit, TaxTreatment } from "@/lib/importers/catalogImporter";

export type ComparisonCurrency = "ARS" | "USD";

export interface SupplierComparisonOffer {
  id: string;
  versionId: string;
  supplierId: string;
  supplierName: string;
  listName: string;
  description: string;
  normalizedDescription: string | null;
  supplierCode: string | null;
  matchedItemId: string | null;
  cost: number;
  currency: ComparisonCurrency;
  taxTreatment: TaxTreatment;
  vatRate?: number | null;
  presentation?: string | null;
  importedContentValue?: number | null;
  importedContentUnit?: ContentUnit | null;
}

export type ComparisonUnit = "UNIT" | "KG" | "L" | "M" | "M2" | "M3";
export const COMPARISON_UNIT_LABELS: Record<ComparisonUnit, string> = {
  UNIT: "unidad", KG: "kg", L: "l", M: "m", M2: "m²", M3: "m³",
};

/** Explicit review of one offer's product identity and the amount covered by its listed price. */
export interface OfferEquivalence { unit: ComparisonUnit; quantityPerPrice: number }
export type EquivalenceMap = Record<string, OfferEquivalence>;
export function validEquivalence(value: unknown): value is OfferEquivalence {
  if (!value || typeof value !== "object") return false;
  const row = value as OfferEquivalence;
  return Object.prototype.hasOwnProperty.call(COMPARISON_UNIT_LABELS, row.unit) &&
    Number.isFinite(row.quantityPerPrice) && row.quantityPerPrice > 0 && row.quantityPerPrice <= 1e9;
}

/** Imported package hints are not evidence of a price basis; users must confirm. */
export function suggestedEquivalence(offer: SupplierComparisonOffer): OfferEquivalence | null {
  const quantity = offer.importedContentValue, unit = offer.importedContentUnit;
  if (quantity == null || !unit || !Number.isFinite(quantity) || quantity <= 0) return null;
  const conversions: Record<ContentUnit, [ComparisonUnit, number]> = {
    UNIT: ["UNIT", 1], MG: ["KG", 1e-6], G: ["KG", .001], KG: ["KG", 1],
    ML: ["L", .001], CC: ["L", .001], L: ["L", 1], M: ["M", 1], M2: ["M2", 1], M3: ["M3", 1],
  };
  const conversion = conversions[unit];
  if (!conversion) return null;
  const row = { unit: conversion[0], quantityPerPrice: quantity * conversion[1] };
  return validEquivalence(row) ? row : null;
}

export type ComparisonMatchKind = "MATCHED_ITEM" | "NORMALIZED_EXACT";
export type ReviewReason = "UNIT" | "TAX" | "VAT" | "PRICE";

export interface RankedComparisonOffer extends SupplierComparisonOffer {
  equivalence: OfferEquivalence | null;
  reviewReason: ReviewReason | null;
  netPerUnit: number | null;
  rank: number | null;
  differencePercent: number | null;
  arsReference: number | null;
  referenceRank: number | null;
  referenceDifferencePercent: number | null;
}

export interface SupplierComparisonGroup {
  id: string;
  title: string;
  matchKind: ComparisonMatchKind;
  offers: RankedComparisonOffer[];
  taxComparable: boolean;
}

export interface SupplierComparisonTrayGroup {
  supplierId: string;
  supplierName: string;
  offers: SupplierComparisonOffer[];
  totals: Partial<Record<ComparisonCurrency, number>>;
}

export function normalizeComparisonDescription(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleUpperCase("es-AR")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
export function normalizeComparisonSearch(value: string) {
  return normalizeComparisonDescription(value).slice(0, 120);
}

export function groupComparisonSelectionBySupplier(offers: SupplierComparisonOffer[]): SupplierComparisonTrayGroup[] {
  const groups = new Map<string, SupplierComparisonTrayGroup>();
  for (const offer of offers) {
    const current = groups.get(offer.supplierId) ?? {
      supplierId: offer.supplierId, supplierName: offer.supplierName, offers: [], totals: {},
    };
    current.offers.push(offer);
    current.totals[offer.currency] = (current.totals[offer.currency] ?? 0) + offer.cost;
    groups.set(offer.supplierId, current);
  }
  return [...groups.values()].sort((a,b) => a.supplierName.localeCompare(b.supplierName, "es-AR"));
}

function validVat(offer: SupplierComparisonOffer) {
  const rate = offer.vatRate;
  return rate != null && Number.isFinite(rate) && rate >= 0 && rate <= 100;
}
function reviewReason(offer: SupplierComparisonOffer, equivalence: OfferEquivalence | null): ReviewReason | null {
  if (!equivalence) return "UNIT";
  if (offer.taxTreatment === "UNKNOWN") return "TAX";
  if (!validVat(offer)) return "VAT";
  if (!Number.isFinite(offer.cost) || offer.cost <= 0) return "PRICE";
  return null;
}

function rankOffers(offers: SupplierComparisonOffer[], usdToArs: number | null, equivalences: EquivalenceMap) {
  const fx = usdToArs != null && Number.isFinite(usdToArs) && usdToArs > 0 ? usdToArs : null;
  const rows = offers.map<RankedComparisonOffer>(offer => {
    const equivalence = validEquivalence(equivalences[offer.id]) ? equivalences[offer.id] : null;
    const reason = reviewReason(offer, equivalence);
    const net = reason ? null : (offer.taxTreatment === "INCLUDED" ? offer.cost / (1 + offer.vatRate! / 100) : offer.cost) / equivalence!.quantityPerPrice;
    const netPerUnit = net != null && Number.isFinite(net) && net > 0 ? net : null;
    const reference = netPerUnit === null ? null : offer.currency === "ARS" ? netPerUnit : fx === null ? null : netPerUnit * fx;
    return { ...offer, equivalence, reviewReason: reason ?? (netPerUnit === null ? "PRICE" : null), netPerUnit,
      rank: null, differencePercent: null, arsReference: reference != null && Number.isFinite(reference) ? reference : null,
      referenceRank: null, referenceDifferencePercent: null };
  });

  // Only compare explicitly confirmed, same canonical unit and fiscal net amounts.
  // Single valid offer has no "best price" claim; ties share the same rank.
  const valid = rows.filter(row => row.netPerUnit !== null);
  const ranks = (bucket: RankedComparisonOffer[], reference: boolean) => {
    if (bucket.length < 2) return;
    const price = (row: RankedComparisonOffer) => reference ? row.arsReference! : row.netPerUnit!;
    const sorted = [...bucket].sort((a,b)=>price(a)-price(b) || a.id.localeCompare(b.id));
    const lowest = price(sorted[0]);
    for (const [index,row] of sorted.entries()) {
      const equal = (other: RankedComparisonOffer) => Math.abs(price(other)-price(row)) <= 1e-9 * Math.max(1, price(row));
      const rank = sorted.findIndex(equal) + 1 || index + 1;
      const percent = 100*(price(row)-lowest)/lowest;
      if (reference) { row.referenceRank = rank; row.referenceDifferencePercent = percent; }
      else { row.rank = rank; row.differencePercent = percent; }
    }
  };
  for (const unit of Object.keys(COMPARISON_UNIT_LABELS)) {
    const sameUnit = valid.filter(row=>row.equivalence?.unit === unit);
    for (const currency of ["ARS", "USD"] as const) ranks(sameUnit.filter(row=>row.currency===currency), false);
    if (fx !== null) ranks(sameUnit.filter(row=>row.arsReference !== null), true);
  }
  return rows.sort((a,b) => {
    if (Boolean(a.reviewReason)!==Boolean(b.reviewReason)) return a.reviewReason ? 1 : -1;
    const unit = (a.equivalence?.unit ?? "").localeCompare(b.equivalence?.unit ?? "");
    if (unit) return unit;
    if (fx && a.arsReference!==null && b.arsReference!==null) return a.arsReference-b.arsReference;
    if (a.currency!==b.currency) return a.currency.localeCompare(b.currency);
    if (a.netPerUnit!==null && b.netPerUnit!==null) return a.netPerUnit-b.netPerUnit;
    return a.supplierName.localeCompare(b.supplierName,"es-AR") || a.id.localeCompare(b.id);
  });
}

export function buildSupplierComparisonGroups(offers: SupplierComparisonOffer[], usdToArs: number | null = null, equivalences: EquivalenceMap = {}): SupplierComparisonGroup[] {
  const groups = new Map<string, { matchKind: ComparisonMatchKind; title: string; offers: SupplierComparisonOffer[] }>();
  for (const offer of offers) {
    const normalized = normalizeComparisonDescription(offer.normalizedDescription || offer.description);
    if (!normalized) continue;
    const matchKind: ComparisonMatchKind = offer.matchedItemId ? "MATCHED_ITEM" : "NORMALIZED_EXACT";
    const key = offer.matchedItemId ? `item:${offer.matchedItemId}` : `description:${normalized}`;
    const current = groups.get(key);
    if (current) current.offers.push(offer);
    else groups.set(key, { matchKind, title: offer.description, offers: [offer] });
  }
  return [...groups.entries()].map(([id,group])=>({
    id, matchKind: group.matchKind, title: group.title,
    offers: rankOffers(group.offers,usdToArs,equivalences),
    taxComparable: group.offers.every(offer=>offer.taxTreatment!=="UNKNOWN" && validVat(offer)),
  })).sort((a,b)=>a.title.localeCompare(b.title,"es-AR"));
}

/** Estimate the net outlay for a requested base quantity, rounding UP to full
 * supplier presentations. Historical list offers remain estimates, never stock cost. */
export function estimateComparablePurchase(offers: RankedComparisonOffer[], unit: ComparisonUnit, required: number, currency: ComparisonCurrency, fx: number|null) {
  if(!Number.isFinite(required)||required<=0||required>1e9)return [];
  const validFx=fx!=null&&Number.isFinite(fx)&&fx>0?fx:null;
  const result=offers.flatMap(row=>{
    if(row.netPerUnit===null||!row.equivalence||row.equivalence.unit!==unit)return [];
    const factor=row.equivalence.quantityPerPrice;
    const presentations=Math.max(1,Math.ceil(required/factor-1e-10));
    if(!Number.isSafeInteger(presentations)||presentations>2147483647)return [];
    const covered=presentations*factor;
    const source=covered*row.netPerUnit;
    const outlay=row.currency===currency?source:validFx===null?null:currency==="ARS"?source*validFx:source/validFx;
    if(outlay===null||!Number.isFinite(outlay))return [];
    return [{id:row.id,supplierName:row.supplierName,presentations,covered,outlay}];
  }).sort((a,b)=>a.outlay-b.outlay||a.id.localeCompare(b.id));
  return result.length>=2?result:[];
}
