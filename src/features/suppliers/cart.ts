import type { SupplierComparisonOffer } from "./comparison/domain";

export type CartEntry = SupplierComparisonOffer & { quantity: number };
export type PricingRates = { vat_rate?: number | null; freight_rate?: number | null };

export function validQuantity(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

export function putCartEntry(entries: CartEntry[], offer: SupplierComparisonOffer, quantity = 1) {
  if (!validQuantity(quantity) || !Number.isFinite(offer.cost) || offer.cost <= 0) return entries;
  const found = entries.find(row => row.id === offer.id);
  if (!found) return [...entries, { ...offer, quantity }];
  // Re-selecting a comparison offer cannot increment silently.
  return entries;
}

export function cartTotals(entries: CartEntry[], rates: PricingRates) {
  const vat = rates.vat_rate, freight = rates.freight_rate;
  if (vat == null || freight == null || !Number.isFinite(vat) || !Number.isFinite(freight) || vat < 0 || freight < 0 || vat > 100 || freight > 100) return null;
  const byCurrency: Partial<Record<"ARS" | "USD", { net: number; vat: number; freight: number; total: number }>> = {};
  for (const row of entries) {
    if (!validQuantity(row.quantity) || !Number.isFinite(row.cost) || row.cost <= 0 || row.taxTreatment === "UNKNOWN") return null;
    const net = row.quantity * (row.taxTreatment === "INCLUDED" ? row.cost / (1 + vat / 100) : row.cost);
    const sum = byCurrency[row.currency] ?? { net: 0, vat: 0, freight: 0, total: 0 };
    sum.net += net; sum.vat += net * vat / 100; sum.freight += net * freight / 100;
    sum.total = sum.net + sum.vat + sum.freight;
    if (!Number.isFinite(sum.total)) return null;
    byCurrency[row.currency] = sum;
  }
  return byCurrency;
}

export function supplierCartGroups(entries: CartEntry[]) {
  const groups = new Map<string, CartEntry[]>();
  for (const row of entries) groups.set(row.supplierId, [...(groups.get(row.supplierId) ?? []), row]);
  return [...groups.values()];
}

export function supplierMoney(value: number, currency: string, precision = 2) {
  if(value>0&&value<0.000001)return `< ${currency} 0,000001`;
  return `${currency} ${value.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: value>0&&value<0.01?6:precision })}`;
}
