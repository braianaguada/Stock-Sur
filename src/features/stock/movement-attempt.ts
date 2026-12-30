import { requireStockEntryCapability, StockSchemaUnavailable } from "./entry-capabilities";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { validateSaleQuantity } from "@/lib/stock-quantity";
import { purchaseCostFields } from "./purchase-cost";
import type { SearchableItem, StockMovementForm } from "./types";

const uuid = z.string().uuid();
const movementType = z.enum(["IN","OUT","ADJUSTMENT"]);
const payloadSchema = z.object({
  id: uuid, company_id: uuid, item_id: uuid, type: movementType,
  quantity: z.number().finite().refine(n=>n!==0), reference: z.string().nullable(),
  created_by: uuid, unit_cost_ars: z.number().finite().nonnegative().nullable(),
  purchase_supplier: z.string().nullable(),
});
const formSchema = z.object({
  item_id: uuid, type: movementType, adjustment_direction: z.enum(["ADD","REMOVE"]),
  quantity: z.string(), reference: z.string(), unit_cost_ars:z.string().optional(),purchase_supplier:z.string().optional(),
});
const selectedSchema=z.object({id:uuid,name:z.string(),sku:z.string(),unit:z.string().nullable()}).passthrough();
const storedSchema=z.object({version:z.literal(1), payload:payloadSchema, fingerprint:z.string(),form:formSchema,selectedItem:selectedSchema});
export type MovementPayload={id:string;company_id:string;item_id:string;type:StockMovementForm["type"];quantity:number;reference:string|null;created_by:string;unit_cost_ars:number|null;purchase_supplier:string|null};
export type MovementAttempt={
  version:1; payload:MovementPayload; fingerprint:string;
  form:StockMovementForm; selectedItem:SearchableItem;
};
export type MovementAttemptScope={companyId:string;userId:string};
type StoragePort=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Result<T>={data:T|null;error:unknown};
export type MovementIO={
  insert: (payload:MovementPayload)=>PromiseLike<{error:unknown}>;
  read: (payload:MovementPayload)=>PromiseLike<Result<Record<string,unknown>>>;
};

export const movementAttemptKey=({userId,companyId}:MovementAttemptScope)=>`stock:pending-movement:${userId}:${companyId}`;
const fingerprint=(p:MovementPayload)=>JSON.stringify([p.id,p.company_id,p.item_id,p.type,p.quantity,p.reference,p.created_by,p.unit_cost_ars,p.purchase_supplier]);

export function buildMovementPayload(input:{scope:MovementAttemptScope;form:StockMovementForm;selected:SearchableItem;id:string}):MovementPayload {
  const {scope,form,selected,id}=input;
  if(selected.id!==form.item_id)throw new Error("El ítem seleccionado ya no está disponible.");
  const quantity=Number(form.quantity.trim().replace(",","."));
  if(!Number.isFinite(quantity)||quantity<=0)throw new Error("La cantidad debe ser mayor a 0.");
  validateSaleQuantity(quantity,selected.unit);
  return payloadSchema.parse({id,company_id:scope.companyId,item_id:form.item_id,type:form.type,
    quantity:form.type==="ADJUSTMENT"&&form.adjustment_direction==="REMOVE"?-quantity:quantity,
    reference:form.reference||null,created_by:scope.userId,...purchaseCostFields(form)}) as MovementPayload;
}

export function makeMovementAttempt(scope:MovementAttemptScope,form:StockMovementForm,selected:SearchableItem,id=crypto.randomUUID()):MovementAttempt {
  const payload=buildMovementPayload({scope,form,selected,id});
  return {version:1,payload,fingerprint:fingerprint(payload),form:{...form},selectedItem:{...selected}};
}

export function readMovementAttempt(scope:MovementAttemptScope,storage:StoragePort=localStorage):MovementAttempt|null {
  const raw=storage.getItem(movementAttemptKey(scope));
  if(raw===null)return null;
  try {
    const stored=storedSchema.parse(JSON.parse(raw)) as unknown as MovementAttempt;
    const selected=stored.selectedItem as SearchableItem;
    const expected=buildMovementPayload({scope,form:stored.form,selected,id:stored.payload.id});
    if(stored.fingerprint!==fingerprint(stored.payload)||stored.fingerprint!==fingerprint(expected))throw new Error("Fingerprint inválido");
    return {...stored,selectedItem:selected};
  } catch {
    // A malformed marker could represent an unconfirmed write. Never discard
    // it automatically or allow a second movement under a new UUID.
    throw new Error("No se pudo verificar una solicitud local de Stock. No se enviará otro movimiento hasta resolverla.");
  }
}

export function persistMovementAttempt(scope:MovementAttemptScope,attempt:MovementAttempt,storage:StoragePort=localStorage) {
  const previous=readMovementAttempt(scope,storage);
  if(previous&&previous.fingerprint!==attempt.fingerprint)throw new Error("Hay otro movimiento pendiente de confirmación.");
  if(!previous)storage.setItem(movementAttemptKey(scope),JSON.stringify(attempt));
  if(readMovementAttempt(scope,storage)?.fingerprint!==attempt.fingerprint)throw new Error("No se pudo conservar la solicitud. No se registró el movimiento.");
}

function clearMovementAttempt(scope:MovementAttemptScope,attempt:MovementAttempt,storage:StoragePort) {
  const previous=readMovementAttempt(scope,storage);
  if(previous&&previous.fingerprint!==attempt.fingerprint)throw new Error("Hay otra solicitud actual. No se eliminó su estado.");
  storage.removeItem(movementAttemptKey(scope));
  if(readMovementAttempt(scope,storage))throw new Error("No se pudo liberar la solicitud local.");
}

function sameNumeric(value:unknown,expected:number) {
  // Reject missing values, null, booleans and empty text; PostgREST may
  // serialize a numeric column as a number or a decimal string.
  return (typeof value==="number"||(typeof value==="string"&&value.trim()!==""))&&Number.isFinite(Number(value))&&Number(value)===expected;
}
export function exactMovementReadback(row:Record<string,unknown>,p:MovementPayload) {
  return row.id===p.id&&row.company_id===p.company_id&&row.item_id===p.item_id&&row.type===p.type&&
    sameNumeric(row.quantity,p.quantity)&&row.reference===p.reference&&row.created_by===p.created_by&&
    (p.unit_cost_ars===null?row.unit_cost_ars===null:sameNumeric(row.unit_cost_ars,p.unit_cost_ars))&&
    row.purchase_supplier===p.purchase_supplier;
}
const db:MovementIO={
  insert:async payload=>{await requireStockEntryCapability(payload.company_id,"manual"); return supabase.rpc("register_manual_stock_movement_atomic",{p_company_id:payload.company_id,p_item_id:payload.item_id,p_operation_id:payload.id,p_type:payload.type,p_quantity:payload.quantity,p_reference:payload.reference,p_unit_cost_ars:payload.unit_cost_ars,p_purchase_supplier:payload.purchase_supplier});},
  read:async payload=>{
    const {data,error}=await supabase.from("stock_movements")
      .select("id,company_id,item_id,type,quantity,reference,created_by,unit_cost_ars,purchase_supplier")
      .eq("company_id",payload.company_id).eq("id",payload.id).maybeSingle();
    return {data,error};
  },
};
export class MovementPendingError extends Error {
  constructor(message:string){super(message);this.name="MovementPendingError";}
}
function definiteRejection(error:unknown) {
  const code=typeof error==="object"&&error!==null&&"code" in error?String(error.code):"";
  return /^22[0-9]{3}$/.test(code)||["23502","23503","23514","42501","P0001"].includes(code);
}
async function readback(attempt:MovementAttempt,io:MovementIO) {
  try{
    const {data,error}=await io.read(attempt.payload);
    if(error)throw error;
    if(data===null)return false;
    if(!exactMovementReadback(data,attempt.payload))throw new MovementPendingError("El identificador existe con datos diferentes. No se realizará otro movimiento; requiere revisión.");
    return true;
  }catch(error){
    if(error instanceof MovementPendingError)throw error;
    throw new MovementPendingError("No se pudo consultar la confirmación. Conservamos la solicitud para verificarla o reintentarla sin duplicar.");
  }
}
function confirmed(scope:MovementAttemptScope,attempt:MovementAttempt,storage:StoragePort) {
  try{clearMovementAttempt(scope,attempt,storage);}
  catch{throw new MovementPendingError("El movimiento está confirmado, pero no se pudo liberar la solicitud local. Verificá el resultado antes de otro registro.");}
  return attempt;
}
export async function resolveMovementAttempt(scope:MovementAttemptScope,attempt:MovementAttempt,mode:"new"|"retry"|"verify",storage:StoragePort=localStorage,io:MovementIO=db) {
  // Recheck marker before every possible write; if another tab changed it,
  // do not send a mismatched operation.
  persistMovementAttempt(scope,attempt,storage);
  if(mode!=="new"){
    if(await readback(attempt,io))return confirmed(scope,attempt,storage);
    if(mode==="verify")throw new MovementPendingError("Todavía no aparece el movimiento. Podés verificar de nuevo o reintentar esta misma solicitud.");
  }
  let insertError:unknown;
  try{const response=await io.insert(attempt.payload);insertError=response.error;}
  catch(error){insertError=error;}
  if(insertError&&mode==="new"&&definiteRejection(insertError)){
    // Only the initial, definite DB rejection authorizes a corrected payload.
    // A later rejection cannot resolve an earlier uncertain response.
    try{clearMovementAttempt(scope,attempt,storage);}
    catch{throw new MovementPendingError("El servidor rechazó el registro, pero no se pudo liberar la solicitud local.");}
    throw new Error(getErrorMessage(insertError,"El servidor rechazó el movimiento."));
  }
  if(await readback(attempt,io))return confirmed(scope,attempt,storage);
  if(insertError instanceof StockSchemaUnavailable)throw new MovementPendingError(insertError.message);
  // A duplicate UUID is never success on its own. Only exact readback proves it.
  throw new MovementPendingError("No se pudo confirmar el movimiento. Conservamos el mismo identificador; verificá o reintentá la solicitud.");
}
