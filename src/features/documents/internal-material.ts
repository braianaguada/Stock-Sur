import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { serviceDb } from "@/features/services/db";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { normalizedCharacteristicRows } from "@/features/items/characteristics";

const capSchema=z.object({can_read:z.boolean(),can_create:z.boolean(),can_edit:z.boolean(),can_issue:z.boolean(),can_link:z.boolean()});
const contextSchema=z.object({
 destination:z.string().nullable(),service_id:z.string().nullable(),service_title:z.string().nullable(),
 job_id:z.string().nullable(),job_title:z.string().nullable(),linked:z.boolean(),
 technician_id:z.string(),origin_document_id:z.string(),historical:z.boolean(),
});
const legacyItemSchema=z.object({id:z.string(),name:z.string(),sku:z.string(),unit:z.string().nullable(),brand:z.string().nullable().optional(),model:z.string().nullable().optional(),attributes:z.string().nullable().optional(),stock:z.coerce.number().nullable()});
const itemSchema=legacyItemSchema.extend({characteristics_v2:z.unknown().transform(value=>normalizedCharacteristicRows(value))});
const draftLineSchema=z.object({item_id:z.string(),description:z.string(),sku:z.string(),unit:z.string().nullable(),quantity:z.coerce.number(),stock:z.coerce.number().nullable(),active:z.boolean()});
const draftSchema=z.object({document_id:z.string(),status:z.enum(["BORRADOR","EMITIDO","ANULADO"]),point_of_sale:z.number(),context:contextSchema,lines:z.array(draftLineSchema)});
const serviceSchema=z.array(z.object({id:z.string(),title:z.string(),job_id:z.string(),job_title:z.string()}));
export type InternalDocumentContext=z.infer<typeof contextSchema>;
export type InternalMaterialDraft=z.infer<typeof draftSchema>;
export type InternalMaterialItem=z.infer<typeof itemSchema>;
export type InternalDraftLine={itemId:string;sku:string;description:string;unit:string|null;quantity:string;stock:number|null;active:boolean};
export type InternalForm={technicianId:string;destination:string;serviceId:string;serviceTitle:string;lines:InternalDraftLine[]};
export const EMPTY_INTERNAL_FORM:InternalForm={technicianId:"",destination:"",serviceId:"",serviceTitle:"",lines:[]};

async function rpc(fn:string,args:Record<string,unknown>){
 const {data,error}=await serviceDb.rpc(fn,args);
 if(error)throw error;
 return data;
}
export async function fetchInternalMaterialContext(companyId:string,documentId:string){
 return contextSchema.nullable().parse(await rpc("get_internal_material_context",{p_company_id:companyId,p_document_id:documentId}));
}
export function useInternalMaterialCapability(companyId:string|null,scope:string){
 return useQuery({queryKey:["internal-material-capability",companyId,scope],enabled:Boolean(companyId),retry:false,queryFn:async()=>capSchema.parse(await rpc("get_internal_material_capability",{p_company_id:companyId!}))});
}
export async function fetchInternalMaterialDraft(companyId:string,documentId:string){
 return draftSchema.nullable().parse(await rpc("get_internal_material_draft",{p_company_id:companyId,p_document_id:documentId}));
}
export async function searchInternalMaterialItems(companyId:string,query:string){
 const args={p_company_id:companyId,p_query:query,p_limit:20};
 let result:unknown;
 try{result=await rpc("search_internal_material_items_v2",args);}
 catch(error){
  // Rollout compatibility only. A permission, malformed payload or network failure
  // must never silently fall back to a different catalog representation.
  if(!(error&&typeof error==="object"&&"code" in error&&error.code==="PGRST202"))throw error;
  return z.array(legacyItemSchema).parse(await rpc("search_internal_material_items",args)).map(row=>({...row,characteristics_v2:null}));
 }
 return z.array(itemSchema).parse(result);
}
export async function searchInternalMaterialServices(companyId:string,technicianId:string,search:string){
 return serviceSchema.parse(await rpc("search_internal_material_services",{p_company_id:companyId,p_technician_id:technicianId,p_search:search,p_limit:50}));
}
export const quantityValue=(value:string)=>value.trim()===""?NaN:Number(value.replace(",","."));
export function validateInternalForm(form:InternalForm){
 if(!form.technicianId)return "Seleccioná el técnico responsable.";
 if(!form.destination.trim()||form.destination.trim().length>500)return "Indicá el servicio o destino de hasta 500 caracteres.";
 if(!form.lines.length||form.lines.length>200)return "Agregá de 1 a 200 materiales.";
 if(new Set(form.lines.map(line=>line.itemId)).size!==form.lines.length)return "No repitas materiales.";
 for(const line of form.lines){
  const q=quantityValue(line.quantity);
  if(!line.active)return "Revisá los materiales inactivos o con unidad modificada.";
  if(!Number.isFinite(q)||q<=0||q>1e9||Math.abs(q-Number(q.toFixed(3)))>1e-8||(normalizeSaleUnit(line.unit)==="un"&&!Number.isInteger(q)))return "Revisá cantidades y unidades.";
 }
 return null;
}
export function formFromInternalDraft(draft:InternalMaterialDraft):InternalForm{
 return {technicianId:draft.context.technician_id,destination:draft.context.destination??"",serviceId:draft.context.service_id??"",serviceTitle:[draft.context.job_title,draft.context.service_title].filter(Boolean).join(" / "),lines:draft.lines.map(line=>({itemId:line.item_id,sku:line.sku,description:line.description,unit:line.unit,quantity:String(line.quantity),stock:line.stock,active:line.active}))};
}
export async function saveInternalMaterial({companyId,requestId,documentId,pointOfSale,form}:{companyId:string;requestId:string;documentId:string|null;pointOfSale:number;form:InternalForm}){
 const error=validateInternalForm(form);if(error)throw new Error(error);
 const lines=form.lines.map(line=>({item_id:line.itemId,quantity:quantityValue(line.quantity),unit:line.unit}));
 const data=documentId?await rpc("update_internal_material_withdrawal",{p_company_id:companyId,p_document_id:documentId,p_destination:form.destination.trim(),p_lines:lines})
 :await rpc("create_internal_material_withdrawal",{p_company_id:companyId,p_request_id:requestId,p_technician_id:form.technicianId,p_destination:form.destination.trim(),p_service_id:form.serviceId||null,p_point_of_sale:pointOfSale,p_lines:lines});
 if(typeof data!=="string"||!data)throw new Error("No se pudo verificar el borrador.");
 return data;
}
export async function issueInternalMaterial(documentId:string){
 await rpc("issue_document",{p_document_id:documentId});
}
