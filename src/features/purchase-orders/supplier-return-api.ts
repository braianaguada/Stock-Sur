import {z} from "zod";
import {supabase} from "@/integrations/supabase/client";

const lineSchema=z.object({id:z.string(),receipt_line_id:z.string(),item_id:z.string(),sku:z.string(),item_name:z.string(),stock_unit:z.string(),quantity:z.number(),effective_unit_cost:z.number().nullable()});
const noteSchema=z.object({id:z.string(),reference:z.string(),currency:z.string(),amount:z.number(),cancelled_at:z.string().nullable()});
const returnSchema=z.object({id:z.string(),reference:z.string(),return_date:z.string(),reason:z.string(),status:z.enum(["ISSUED","CANCELLED"]),cancel_reason:z.string().nullable(),lines:z.array(lineSchema).optional(),credits:z.array(noteSchema).optional()});
export type SupplierReturn=z.infer<typeof returnSchema>;
const eligibleCreditSchema=z.array(z.object({id:z.string(),credit_reference:z.string(),credit_date:z.string(),currency:z.string(),amount:z.number(),invoice_number:z.string()}));
type Result<T>=PromiseLike<{data:T|null;error:{message:string;code?:string}|null}>;
const client=supabase as unknown as {rpc:<T>(name:string,args:Record<string,unknown>)=>Result<T>};
export class SupplierReturnError extends Error {constructor(message:string,public readonly definite:boolean){super(message);}}
async function call<S extends z.ZodTypeAny>(name:string,args:Record<string,unknown>,schema:S):Promise<z.infer<S>>{const {data,error}=await client.rpc<unknown>(name,args);if(error)throw new SupplierReturnError(error.message,/^[0-9A-Z]{5}$/.test(error.code??""));return schema.parse(data);}
export const supplierReturnsKeys={all:(company:string)=>["purchase-supplier-returns",company] as const,list:(company:string,supplier:string,page:number)=>["purchase-supplier-returns",company,supplier,page] as const};
export const listSupplierReturns=(company:string,supplier:string,page:number)=>call("list_supplier_purchase_returns",{p_company_id:company,p_supplier_id:supplier,p_page:page,p_size:20},z.object({total:z.number(),rows:z.array(returnSchema)}));
export const listEligibleCredits=(company:string,returnId:string)=>call("list_supplier_return_credit_candidates",{p_company_id:company,p_return_id:returnId},eligibleCreditSchema);
export const linkSupplierReturnCredit=(company:string,returnId:string,creditId:string)=>call("link_supplier_return_credit",{p_company_id:company,p_return_id:returnId,p_credit_id:creditId},z.object({return_id:z.string(),credit_id:z.string()}));
export const cancelSupplierReturn=(company:string,returnId:string,reason:string)=>call("cancel_purchase_supplier_return",{p_company_id:company,p_return_id:returnId,p_reason:reason},returnSchema);
export async function issueSupplierReturn(company:string,supplier:string,reference:string,date:string,reason:string,lines:Array<{receipt_line_id:string;quantity:number}>){
 const args={p_company_id:company,p_supplier_id:supplier,p_reference:reference,p_date:date,p_reason:reason,p_lines:lines};
 const bits=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(args)));
 const hash=Array.from(new Uint8Array(bits)).map(x=>x.toString(16).padStart(2,"0")).join("");
 const key="supplier-return:"+company+":"+hash,saved=sessionStorage.getItem(key),id=saved&&z.string().uuid().safeParse(saved).success?saved:crypto.randomUUID();sessionStorage.setItem(key,id);
 const result=await call("issue_purchase_supplier_return",{...args,p_id:id},z.object({return:returnSchema,replayed:z.boolean()}));sessionStorage.removeItem(key);return result;
}
