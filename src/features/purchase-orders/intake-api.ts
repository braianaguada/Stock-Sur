import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { evidenceSha256, purchaseEvidenceMime } from "./intake-ocr";

const reviewRowSchema=z.object({
 source_line_id:z.string().uuid(),order_line_id:z.string().uuid().nullable().optional(),item_id:z.string().uuid().nullable().optional(),
 new_item:z.object({name:z.string(),unit:z.string(),sku:z.string(),category:z.string().nullable().optional(),brand:z.string().nullable().optional()}).nullable().optional(),
 supplier_code:z.string().nullable().optional(),description:z.string(),quantity:z.number().nullable(),conversion_factor:z.number().nullable(),
 stock_unit:z.string().nullable().optional(),sku:z.string().nullable().optional(),currency:z.enum(["ARS","USD"]),
 net_cost_per_order_unit:z.number().nullable(),exchange_rate:z.number().nullable(),source_page:z.number().int().nullable().optional(),
 verified:z.boolean(),save_alias:z.boolean().optional(),unknown_confirmed:z.boolean().optional(),
});
export type IntakeReviewRow=z.infer<typeof reviewRowSchema>;
const summarySchema=z.object({id:z.string().uuid(),supplier_id:z.string().uuid(),purchase_order_id:z.string().uuid().nullable(),
 status:z.enum(["DRAFT","RECEIVED","CANCELLED"]),revision:z.number().int(),file_name:z.string(),file_mime:z.string(),file_size:z.number(),
 file_confirmed:z.boolean(),document_type:z.enum(["REMITO","FACTURA","OTRO"]).nullable(),document_number:z.string().nullable(),document_date:z.string().nullable(),
 receipt_id:z.string().uuid().nullable(),created_at:z.string(),updated_at:z.string(),received_at:z.string().nullable()});
const intakeSchema=summarySchema.extend({company_id:z.string().uuid(),source_path:z.string(),file_sha256:z.string(),
 extracted_text:z.string().nullable(),extraction_complete:z.boolean(),reviewed_lines:z.array(reviewRowSchema)});
export type PurchaseIntake=z.infer<typeof intakeSchema>;
const reservationSchema=z.object({intake:intakeSchema,replayed:z.boolean(),same_context:z.boolean()});
const confirmationSchema=z.object({intake:intakeSchema,replayed:z.boolean()});
const listSchema=z.object({rows:z.array(summarySchema),total:z.number().int()});
const suggestionSchema=z.array(z.object({code:z.string(),item_id:z.string().uuid(),sku:z.string(),name:z.string(),unit:z.string()}));
type Result<T> = PromiseLike<{data:T|null;error:{message:string;code?:string}|null}>;
const client=supabase as unknown as {rpc:<T>(name:string,args:Record<string,unknown>)=>Result<T>};

export class PurchaseIntakeError extends Error {constructor(message:string,public readonly code?:string){super(message);}}
async function call<S extends z.ZodTypeAny>(name:string,args:Record<string,unknown>,schema:S):Promise<z.infer<S>>{
 const {data,error}=await client.rpc<unknown>(name,args);
 if(error)throw new PurchaseIntakeError(error.message,error.code);
 return schema.parse(data);
}
export const intakeKeys={list:(company:string,order:string|null,supplier:string|null,page:number)=>["purchase-intakes",company,order,supplier,page] as const,
 all:(company:string)=>["purchase-intakes",company] as const};
export const listPurchaseIntakes=(companyId:string,orderId:string|null,supplierId:string|null,page:number)=>call("list_purchase_intakes",{p_company_id:companyId,p_order_id:orderId,p_supplier_id:supplierId,p_page:page,p_page_size:20},listSchema);
export const getPurchaseIntake=(companyId:string,id:string)=>call("get_purchase_intake",{p_company_id:companyId,p_intake_id:id},intakeSchema);
export const suggestPurchaseItems=(companyId:string,supplierId:string,codes:string[])=>call("suggest_purchase_intake_items",{p_company_id:companyId,p_supplier_id:supplierId,p_codes:[...new Set(codes)].slice(0,500)},suggestionSchema);
export async function reserveAndUploadPurchaseEvidence(companyId:string,supplierId:string,orderId:string|null,file:File){
 const type=purchaseEvidenceMime(file),sha=await evidenceSha256(file);
 const key=`purchase-evidence:${companyId}:${sha}`;
 // Persist the reservation identity before the request; server also deduplicates the file SHA.
 const existing=sessionStorage.getItem(key);
 const id=existing&&z.string().uuid().safeParse(existing).success?existing:crypto.randomUUID();
 sessionStorage.setItem(key,id);
 const result=await call("create_purchase_intake",{p_company_id:companyId,p_intake_id:id,p_supplier_id:supplierId,p_order_id:orderId,p_file_name:file.name,p_mime:type,p_size:file.size,p_sha256:sha},reservationSchema);
 if(!result.same_context)throw new PurchaseIntakeError("El archivo ya está vinculado a otra compra. Revisá los comprobantes guardados.");
 if(result.intake.file_confirmed){sessionStorage.removeItem(key);return result.intake;}
 const {error}=await supabase.storage.from("purchase-evidence").upload(result.intake.source_path,file,{contentType:type,upsert:false});
 // The upload may have completed despite a lost response. Verify its existing object.
 try {
  const confirmed=await call("confirm_purchase_evidence",{p_company_id:companyId,p_intake_id:result.intake.id},intakeSchema);
  sessionStorage.removeItem(key);return confirmed;
 }catch(confirmError){if(error)throw new PurchaseIntakeError("No se pudo verificar la carga. Elegí el mismo archivo para reintentar sin duplicarlo.");throw confirmError;}
}
export function savePurchaseReview(intake:PurchaseIntake,values:{documentType:"REMITO"|"FACTURA"|"OTRO";documentNumber:string;documentDate:string;text:string;extractionComplete:boolean;lines:IntakeReviewRow[]}){
 return call("save_purchase_intake_review",{p_company_id:intake.company_id,p_intake_id:intake.id,p_revision:intake.revision,p_document_type:values.documentType,
  p_document_number:values.documentNumber,p_document_date:values.documentDate||null,p_extracted_text:values.text,p_extraction_complete:values.extractionComplete,p_lines:values.lines},intakeSchema);
}
export function confirmPurchaseIntake(intake:PurchaseIntake){return call("confirm_purchase_intake",{p_company_id:intake.company_id,p_intake_id:intake.id,p_revision:intake.revision},confirmationSchema);}
export function changeIntakeStatus(intake:PurchaseIntake,reopen:boolean){return call("change_purchase_intake_draft_status",{p_company_id:intake.company_id,p_intake_id:intake.id,p_revision:intake.revision,p_reopen:reopen},intakeSchema);}
export async function originalPurchaseEvidence(intake:PurchaseIntake){
 const {data,error}=await supabase.storage.from("purchase-evidence").createSignedUrl(intake.source_path,120);
 if(error||!data?.signedUrl)throw new PurchaseIntakeError("No se pudo abrir el archivo original.");
 return data.signedUrl;
}
