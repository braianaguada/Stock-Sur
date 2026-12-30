import { summarizeStockCostLots, type StockCostLot } from "./cost-lots";

type PurchaseCostPoint = {
  id: string;
  date: string;
  supplier: string | null;
  unitCost: number;
  received: number;
};

/** Only explicitly costed PURCHASE lots are comparable. A zero-cost purchase is
 * real, but a percentage change from zero is undefined. Unknown/opening balances
 * and shortages never become purchases or contribute fictitious prices. */
export function analyzePurchaseCosts(lots: StockCostLot[]) {
  const totals = summarizeStockCostLots(lots);
  const points: PurchaseCostPoint[] = lots
    .filter(lot => (lot.kind === "PURCHASE" || !!lot.valuation_revision) && lot.received_quantity > 0 && lot.unit_cost_ars !== null && lot.manual_cost_source!=="ESTIMATED")
    .map(lot => ({ id: lot.id, date: lot.acquired_at, supplier: lot.supplier,
      unitCost: lot.net_unit_cost_ars??lot.unit_cost_ars!, received: lot.received_quantity }))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id));
  const latest = points.at(-1) ?? null;
  const previous = points.at(-2) ?? null;
  const positiveQuantity = totals.knownQuantity + totals.estimatedQuantity + totals.unvaluedQuantity;
  return {
    ...totals, points, latest, previous,
    averageKnownCost: totals.knownQuantity > 0 ? totals.knownValue / totals.knownQuantity : null,
    confirmedCoverage: positiveQuantity > 0 ? totals.knownQuantity / positiveQuantity * 100 : null,
    variationPct: latest && previous && previous.unitCost > 0
      ? (latest.unitCost - previous.unitCost) / previous.unitCost * 100 : null,
  };
}
