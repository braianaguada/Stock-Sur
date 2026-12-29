import {supabase} from "@/integrations/supabase/client";
import type {Json} from "@/integrations/supabase/types";
import {normalizedCharacteristicRows,type ProductCharacteristic} from "./characteristics";

export type NormalizationRow={id:string;sku:string;name:string;attributes:string|null;structured_attributes:Record<string,string>|null;category:string|null;characteristics_v2:ProductCharacteristic[]|null;updated_at:string};
export type NormalizationChange={item_id:string;expected_updated_at:string;name:string;characteristics_v2:ProductCharacteristic[];accepted:true};
export type NormalizationReceipt={operation_id:string;applied:number;items:{item_id:string;event_id:string;updated_at:string}[]};
export type NormalizationEvent={id:string;item_id:string;created_at:string;before_name:string;after_name:string;before_characteristics:ProductCharacteristic[]|null;after_characteristics:ProductCharacteristic[]|null;after_updated_at:string;reverted:boolean;reverts_event_id:string|null};
export type NormalizationAttempt={companyId:string;actorId:string;operationId:string;rows:NormalizationChange[]};
const storageKey=(companyId:string,actorId:string)=>"item-normalization-attempt:"+companyId+":"+actorId;
export function readNormalizationAttempt(companyId:string,actorId:string):NormalizationAttempt|null {
 try {
  const a=JSON.parse(sessionStorage.getItem(storageKey(companyId,actorId))??"null") as NormalizationAttempt|null;
  if(!a||a.companyId!==companyId||a.actorId!==actorId||!a.operationId||!Array.isArray(a.rows)||a.rows.length<1||a.rows.length>100||a.rows.some(r=>r.accepted!==true))return null;
  return a;
 }catch{return null;}
}
export function persistNormalizationAttempt(a:NormalizationAttempt) {sessionStorage.setItem(storageKey(a.companyId,a.actorId),JSON.stringify(a));}
export function clearNormalizationAttempt(companyId:string,actorId:string){sessionStorage.removeItem(storageKey(companyId,actorId));}
type Page<T>={rows:T[];page:number;total:number};
const parsePage=<T>(value:unknown):Page<T>=>{
 const r=value as Page<T>;
 if(!r||!Array.isArray(r.rows)||!Number.isFinite(r.total)||!Number.isFinite(r.page))throw new Error("Respuesta inválida del catálogo");
 return r;
};
export async function listNormalizationCandidates(companyId:string,search:string,page:number) {
 const {data,error}=await supabase.rpc("list_item_normalization_candidates",{p_company_id:companyId,p_search:search,p_page:page,p_page_size:25});
 if(error)throw error;
 const payload=parsePage<NormalizationRow>(data);
 return {...payload,rows:payload.rows.map(r=>({...r,characteristics_v2:normalizedCharacteristicRows(r.characteristics_v2)}))};
}
export async function applyNormalization(a:NormalizationAttempt) {
 const {data,error}=await supabase.rpc("apply_reviewed_item_normalization",{p_company_id:a.companyId,p_operation_id:a.operationId,p_rows:a.rows as unknown as Json});
 if(error)throw error;
 const r=data as unknown as NormalizationReceipt;
 if(!r||r.operation_id!==a.operationId||!Number.isInteger(r.applied)||r.applied<0||r.applied>a.rows.length||!Array.isArray(r.items)||r.items.length!==r.applied||new Set(r.items.map(x=>x.item_id)).size!==r.items.length||r.items.some(x=>!a.rows.some(row=>row.item_id===x.item_id)||typeof x.event_id!=="string"||typeof x.updated_at!=="string"))throw new Error("No se pudo confirmar la normalización. Verificá el intento.");
 return r;
}
export async function listNormalizationEvents(companyId:string,page:number){
 const {data,error}=await supabase.rpc("list_item_normalization_events",{p_company_id:companyId,p_page:page,p_page_size:25});
 if(error)throw error;
 return parsePage<NormalizationEvent>(data);
}
export async function revertNormalization(companyId:string,event:NormalizationEvent) {
 const {error}=await supabase.rpc("revert_item_normalization",{p_company_id:companyId,p_event_id:event.id,p_expected_updated_at:event.after_updated_at});
 if(error)throw error;
}

