import { z } from "zod";

export const manualCostSourceSchema=z.enum(["DOCUMENTED","ESTIMATED"]);
export const manualCostEventSchema=z.object({id:z.string(),revision:z.number().int(),previous_revision_id:z.string().nullable(),previous_unit_cost:z.number().nullable(),unit_cost_ars:z.number().finite().nonnegative(),cost_source:manualCostSourceSchema,reason:z.string(),reference:z.string().nullable(),balance_at_confirmation:z.number().finite(),created_at:z.string()});
export type ManualCostSource=z.infer<typeof manualCostSourceSchema>;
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
  manual_revision_id:z.string().nullable().optional(),
  manual_cost_source:manualCostSourceSchema.nullable().optional(),
  manual_revision:z.number().int().nullable().optional(),
  can_correct_cost:z.boolean().optional(),
  cost_correction_block_reason:z.string().nullable().optional(),
  manual_cost_history:z.array(manualCostEventSchema).nullable().optional(),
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
    const estimated=hasCost&&lot.manual_cost_source==="ESTIMATED";
    const known=hasCost&&!estimated;
    return {
      remainingQuantity: total.remainingQuantity + lot.remaining_quantity,
      knownQuantity: total.knownQuantity + (known ? available : 0),
      knownValue: total.knownValue + (known && available > 0 ? lot.remaining_value_ars! : 0),
      estimatedQuantity:total.estimatedQuantity+(estimated?available:0),
      estimatedValue:total.estimatedValue+(estimated&&available>0?lot.remaining_value_ars!:0),
      unvaluedQuantity: total.unvaluedQuantity + (!hasCost ? available : 0),
      shortageQuantity: total.shortageQuantity + Math.max(0, -lot.remaining_quantity),
    };
  }, { remainingQuantity: 0, knownQuantity: 0, knownValue: 0, estimatedQuantity:0,estimatedValue:0,unvaluedQuantity: 0, shortageQuantity: 0 });
}
