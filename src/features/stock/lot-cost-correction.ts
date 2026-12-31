import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { manualCostEventSchema,manualCostSourceSchema,type ManualCostSource } from "./cost-lots";
import { parsePriceDraft } from "@/features/price-lists/utils";

const attemptSchema=z.object({id:z.string(),companyId:z.string(),actorId:z.string(),lotId:z.string(),unitCostArs:z.number().finite().nonnegative().max(1e15),costSource:manualCostSourceSchema,reason:z.string().min(1),reference:z.string().min(1),expectedRevisionId:z.string().nullable(),expectedRemainingQuantity:z.number().finite().positive()});
const resultSchema=manualCostEventSchema.extend({company_id:z.string(),lot_id:z.string(),actor_id:z.string(),replayed:z.boolean()});
export type LotCostCorrectionAttempt=z.infer<typeof attemptSchema>;
export type LotCostCorrectionDraft={cost:string;costSource:ManualCostSource|"";reason:string;reference:string};
export const stockLotCorrectionKey=(companyId:string,actorId:string,lotId:string)=>"stock-lot-correction:"+companyId+":"+actorId+":"+lotId;
export function recoverLotCostCorrection(raw:string|null,scope:{companyId:string;actorId:string;lotId:string}){
 if(!raw)return null;
 const candidate=attemptSchema.parse(JSON.parse(raw));
 if(candidate.companyId!==scope.companyId||candidate.actorId!==scope.actorId||candidate.lotId!==scope.lotId)throw new Error("El intento no corresponde a la partida actual.");
 return candidate;
}
export function validateLotCostCorrectionDraft(draft:LotCostCorrectionDraft){
 const cost=parsePriceDraft(draft.cost);
 if(cost===null||cost>1e15)return "Ingresá un costo real válido, incluso $0 si corresponde.";
 if(draft.costSource!=="DOCUMENTED"&&draft.costSource!=="ESTIMATED")return "Elegí si el valor está documentado o es una estimación.";
 if(!draft.reason.trim()||!draft.reference.trim())return "Indicá el motivo y la evidencia o método de estimación.";
 return null;
}
export async function correctLotCost(attempt:LotCostCorrectionAttempt){
 const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
 const args={p_company_id:attempt.companyId,p_lot_id:attempt.lotId,p_unit_cost_ars:attempt.unitCostArs,p_reason:attempt.reason,p_reference:attempt.reference,p_cost_source:attempt.costSource,p_expected_revision_id:attempt.expectedRevisionId,p_expected_remaining_quantity:attempt.expectedRemainingQuantity,p_operation_id:attempt.id};
 const {data,error}=await rpc("correct_stock_lot_unit_cost",args);
 if(error)throw error;
 const event=resultSchema.parse(data);
 if(event.id!==attempt.id||event.company_id!==attempt.companyId||event.actor_id!==attempt.actorId||event.lot_id!==attempt.lotId||event.unit_cost_ars!==attempt.unitCostArs||event.cost_source!==attempt.costSource||event.balance_at_confirmation!==attempt.expectedRemainingQuantity)throw new Error("No se pudo comprobar la corrección guardada. Reintentá con el mismo identificador.");
 return event;
}
export function definiteCorrectionRejection(error:unknown){
 if(!error||typeof error!=="object"||!("code" in error)||typeof error.code!=="string")return false;
 return /^(22|23)/.test(error.code)||["42501","40001","PGRST202"].includes(error.code);
}
