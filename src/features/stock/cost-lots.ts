import { z } from "zod";

const lotSchema = z.object({
  id: z.string(),
  acquired_at: z.string().refine(value => Number.isFinite(Date.parse(value))),
  kind: z.enum(["PURCHASE", "UNVALUED", "OPENING", "SHORTAGE"]),
  supplier: z.string().nullable(),
  unit_cost_ars: z.number().finite().nonnegative().nullable(),
  original_unit_cost_ars:z.number().nullable().optional(),
  net_unit_cost_ars:z.number().nullable().optional(),
  valuation_revision:z.number().nullable().optional(),
  valuation_event_id:z.string().nullable().optional(),
  received_quantity: z.number().finite(),
  remaining_quantity: z.number().finite(),
  remaining_value_ars: z.number().finite().nullable(),
});

export const stockCostLotsSchema = z.array(lotSchema);
export type StockCostLot = z.infer<typeof lotSchema>;

/** Only available, explicitly valued units contribute to known inventory value.
 * An unknown cost, zero-cost receipt and negative balance are different facts.
 */
export function summarizeStockCostLots(lots: StockCostLot[]) {
  return lots.reduce((total, lot) => {
    const available = Math.max(0, lot.remaining_quantity);
    const hasCost = lot.unit_cost_ars !== null && lot.remaining_value_ars !== null;
    return {
      remainingQuantity: total.remainingQuantity + lot.remaining_quantity,
      knownQuantity: total.knownQuantity + (hasCost ? available : 0),
      knownValue: total.knownValue + (hasCost && available > 0 ? lot.remaining_value_ars! : 0),
      unvaluedQuantity: total.unvaluedQuantity + (!hasCost ? available : 0),
      shortageQuantity: total.shortageQuantity + Math.max(0, -lot.remaining_quantity),
    };
  }, { remainingQuantity: 0, knownQuantity: 0, knownValue: 0, unvaluedQuantity: 0, shortageQuantity: 0 });
}
