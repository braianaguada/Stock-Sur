import {z} from "zod";
import {supabase} from "@/integrations/supabase/client";
import {evidenceSha256,purchaseEvidenceMime} from "./intake-ocr";

const candidateSchema=z.object({id:z.string(),item_id:z.string(),sku:z.string(),name:z.string(),unit:z.string(),stock_quantity:z.number(),
 original_unit_cost:z.number().nullable(),received_at:z.string(),reference:z.string().nullable(),receipt_id:z.string(),intake_id:z.string().nullable(),
 order_number:z.number().nullable(),lot_id:z.string(),remaining_qty:z.number(),invoice_id:z.string().nullable(),
 invoice_number:z.string().nullable(),current_revision:z.number().nullable(),net_unit_cost:z.number().nullable(),landed_unit_cost:z.number().nullable(),
 valuation_event_id:z.string().nullable(),base_cost:z.number().nullable(),is_latest_purchase:z.boolean()});
export type CostCandidate=z.infer<typeof candidateSchema>;
const evidenceSchema=z.object({id:z.string(),company_id:z.string(),supplier_id:z.string(),source_path:z.string(),file_name:z.string(),file_confirmed:z.boolean()});
const reservationSchema=z.object({receipt_intake_id:z.string().nullable(),evidence:evidenceSchema.nullable(),replayed:z.boolean()});
export type InvoiceSource={receiptIntakeId:string|null;costEvidenceId:string|null;fileName:string;path:string};
const expenseSchema=z.object({reference:z.string(),payee:z.string(),category:z.string(),amount_ars:z.number(),tax_ars:z.number().optional()});
export type CostExpense=z.infer<typeof expenseSchema>;
const lineSchema=z.object({receipt_line_id:z.string(),net_ars:z.number(),supplier_charges_ars:z.number(),outside_charges_ars:z.number(),received_qty:z.number(),balance_at_confirmation:z.number(),previous_unit_cost:z.number().nullable(),net_unit_cost:z.number(),landed_unit_cost:z.number()});
const historySchema=z.object({invoice:z.object({id:z.string(),invoice_number:z.string(),current_revision:z.number(),receipt_intake_id:z.string().nullable(),cost_evidence_id:z.string().nullable()}),
 source_path:z.string(),events:z.array(z.object({id:z.string(),revision:z.number(),issue_date:z.string(),currency:z.enum(["ARS","USD"]),exchange_rate:z.number(),
 source_net:z.number(),source_vat:z.number(),source_supplier_charges:z.number(),net_ars:z.number(),vat_ars:z.number(),supplier_charges_ars:z.number(),
 outside_charges_ars:z.number(),expenses:z.array(expenseSchema),correction_reason:z.string().nullable(),lines:z.array(lineSchema)}))});
export type InvoiceHistory=z.infer<typeof historySchema>;
export type CostAllocation={receipt_line_id:string;net_ars:number;supplier_charges_ars:number;outside_charges_ars:number};
export type InvoiceInput={companyId:string;supplierId:string;source:InvoiceSource;number:string;date:string;currency:"ARS"|"USD";rate:number;net:number;vat:number;supplierCharges:number;expenses:CostExpense[];lines:CostAllocation[];revision:number;reason:string};
const resultSchema=z.object({invoice_id:z.string(),event_id:z.string(),revision:z.number(),replayed:z.boolean()});
type Result<T>=PromiseLike<{data:T|null;error:{message:string;code?:string}|null}>;
const rpcClient=supabase as unknown as {rpc:<T>(name:string,args:Record<string,unknown>)=>Result<T>};
async function call<S extends z.ZodTypeAny>(name:string,args:Record<string,unknown>,schema:S):Promise<z.infer<S>>{
 const {data,error}=await rpcClient.rpc<unknown>(name,args);if(error)throw new Error(error.message);return schema.parse(data);
}
export const costInvoiceKeys={all:(company:string)=>["purchase-invoice-costs",company] as const,list:(company:string,supplier:string,page:number)=>["purchase-invoice-costs",company,supplier,page] as const};
export const listCostCandidates=(company:string,supplier:string,page:number,invoiceId:string|null=null)=>call("list_purchase_cost_candidates",{p_company_id:company,p_supplier_id:supplier,p_page:page,p_limit:20,p_invoice_id:invoiceId},z.object({total:z.number(),rows:z.array(candidateSchema)}));
export const getInvoiceCostHistory=(company:string,id:string)=>call("get_purchase_cost_invoice",{p_company_id:company,p_invoice_id:id},historySchema);
export async function uploadInvoiceEvidence(company:string,supplier:string,file:File):Promise<InvoiceSource>{
 const mime=purchaseEvidenceMime(file),sha=await evidenceSha256(file),key="purchase-cost-evidence:"+company+":"+sha;
 const saved=sessionStorage.getItem(key),id=saved&&z.string().uuid().safeParse(saved).success?saved:crypto.randomUUID();sessionStorage.setItem(key,id);
 const r=await call("create_purchase_cost_evidence",{p_company_id:company,p_id:id,p_supplier_id:supplier,p_name:file.name,p_mime:mime,p_size:file.size,p_sha:sha},reservationSchema);
 if(r.receipt_intake_id){sessionStorage.removeItem(key);return {receiptIntakeId:r.receipt_intake_id,costEvidenceId:null,fileName:file.name,path:""};}
 if(!r.evidence)throw new Error("No se reservó el archivo.");
 let e=r.evidence;
 if(!e.file_confirmed){
  const {error}=await supabase.storage.from("purchase-evidence").upload(e.source_path,file,{contentType:mime,upsert:false});
  try{e=await call("confirm_purchase_cost_evidence",{p_company_id:company,p_id:e.id},evidenceSchema);}catch(err){if(error)throw new Error("No se verificó la carga. Reintentá con el mismo archivo.");throw err;}
 }
 sessionStorage.removeItem(key);return {receiptIntakeId:null,costEvidenceId:e.id,fileName:e.file_name,path:e.source_path};
}
export async function postInvoiceCost(input:InvoiceInput){
 const args={p_company_id:input.companyId,p_supplier_id:input.supplierId,p_receipt_intake_id:input.source.receiptIntakeId,p_cost_evidence_id:input.source.costEvidenceId,
 p_number:input.number,p_issue_date:input.date,p_currency:input.currency,p_rate:input.rate,p_net:input.net,p_vat:input.vat,p_supplier_charges:input.supplierCharges,
 p_expenses:input.expenses,p_lines:input.lines,p_expected_revision:input.revision,p_correction_reason:input.reason.trim()||null};
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(args)));
 const hash=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,"0")).join("");
 const key="purchase-cost-confirmation:"+input.companyId+":"+hash;
 const saved=sessionStorage.getItem(key),id=saved&&z.string().uuid().safeParse(saved).success?saved:crypto.randomUUID();sessionStorage.setItem(key,id);
 const r=await call("post_purchase_cost_invoice",{...args,p_request_id:id},resultSchema);sessionStorage.removeItem(key);return r;
}
export const applyInvoiceBaseCost=(company:string,item:string,event:string,expected:number|null)=>call("apply_confirmed_purchase_base_cost",{p_company_id:company,p_item_id:item,p_event_id:event,p_expected_cost:expected},z.object({item_id:z.string(),previous_cost:z.number().nullable(),base_cost:z.number(),event_id:z.string()}));
export async function openInvoiceSource(path:string){const {data,error}=await supabase.storage.from("purchase-evidence").createSignedUrl(path,120);if(error||!data?.signedUrl)throw new Error("No se pudo abrir el original.");return data.signedUrl;}
