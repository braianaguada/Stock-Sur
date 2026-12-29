import { supabase } from "@/integrations/supabase/client";
export type ImportKind = "PRICE_ARCHIVE" | "LEGACY_CATALOG" | "SUPPLIER_ARCHIVE" | "APPLY_COSTS";
export type Scope = {companyId:string;actorId:string;kind:ImportKind;partition?:string};
type Attempt = {id:string;fingerprint:string};
type RpcResult<T> = {data:T|null;error:unknown};
const rpc=supabase.rpc as unknown as (name:string,params:Record<string,unknown>)=>PromiseLike<RpcResult<unknown>>;
export async function reviewedImportRpc<T>(name:string,params:Record<string,unknown>):Promise<T>{
  const {data,error}=await rpc(name,params);
  if(error)throw error;
  return data as T;
}
function key(scope:Scope){return `stock-sur:reviewed-import:v1:${scope.companyId}:${scope.actorId}:${scope.kind}:${scope.partition??"default"}`;}
export function readImportAttempt(scope:Scope):Attempt|null{
  try{const value=JSON.parse(localStorage.getItem(key(scope))??"null");return value&&typeof value.id==="string"&&typeof value.fingerprint==="string"?value:null;}catch{return null;}
}
export function clearImportAttempt(scope:Scope){localStorage.removeItem(key(scope));}
export async function prepareImportAttempt(scope:Scope,payload:unknown){
  if(!scope.companyId||!scope.actorId)throw new Error("Falta empresa o usuario de la operación");
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
  const prior=readImportAttempt(scope);
  if(prior){if(prior.fingerprint!==fingerprint)throw new Error("Hay un intento pendiente con otros datos. Consultalo antes de iniciar otra carga.");return prior.id;}
  const id=crypto.randomUUID();
  // Persist only a scoped UUID and checksum, never the file, rows, costs or customer data.
  localStorage.setItem(key(scope),JSON.stringify({id,fingerprint}));
  return id;
}
export async function getImportReceipt<T>(scope:Scope):Promise<T|null>{
  const attempt=readImportAttempt(scope);if(!attempt)return null;
  return reviewedImportRpc<T|null>("get_reviewed_import_receipt",{p_company_id:scope.companyId,p_kind:scope.kind,p_operation_id:attempt.id});
}
export type ReviewRow={row_index:number;supplier_code:string|null;raw_description:string;price:number;previous_price:number|null;change:"DUPLICATE"|"CONFLICT"|"UNCHANGED"|"UPDATED"|"NEW"|"NO_HISTORY";match:"MATCHED"|"PENDING"|"CONFLICT";item_id:string|null;item_name:string|null};
export type Review={previous_version_id:string|null;rows:ReviewRow[];token:string};
export type ArchiveResult={version_id:string;total:number;matched:number;rejected:number;operation_id:string;semantics:"ARCHIVE"|"ARCHIVE_NET"|"ARCHIVE_GROSS"|"NET_COST_PER_STOCK_UNIT";currency:"ARS"|"USD"};
export type CostRow={line_id:string;item_id:string;name:string;unit:string;current_cost:number;updated_at:string;new_cost:number;protected_prices:number;affected_lists:number;prices:Array<{list_id:string;list_name:string;freight:number;margin:number;tax:number;manual:boolean;override:number|null;current:number;projected:number}>};

export const excludedReviewRow=(row:ReviewRow)=>row.change==="DUPLICATE"||row.change==="CONFLICT"||row.match==="CONFLICT";
