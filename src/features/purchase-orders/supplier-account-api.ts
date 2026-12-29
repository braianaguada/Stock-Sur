import {z} from "zod";
import {supabase} from "@/integrations/supabase/client";

const invoiceSchema=z.object({invoice_id:z.string(),invoice_number:z.string(),issue_date:z.string(),currency:z.enum(["ARS","USD"]),gross:z.number(),paid:z.number(),credits:z.number(),balance:z.number(),revision:z.number()});
export type PayableInvoice=z.infer<typeof invoiceSchema>;
const expenseSchema=z.object({invoice_id:z.string(),invoice_number:z.string(),expense_key:z.string(),reference:z.string(),payee:z.string(),category:z.string(),gross_ars:z.number(),paid_ars:z.number(),balance_ars:z.number(),revision:z.number()});
export type PayableExpense=z.infer<typeof expenseSchema>;
const paymentSchema=z.object({id:z.string(),company_id:z.string(),supplier_id:z.string(),party_kind:z.enum(["SUPPLIER","EXTERNAL_EXPENSE"]),payee_snapshot:z.string(),payment_date:z.string(),method:z.enum(["EFECTIVO_CAJA","TRANSFERENCIA","OTRO"]),payment_currency:z.enum(["ARS","USD"]),payment_amount:z.number(),balance_currency:z.enum(["ARS","USD"]),balance_amount:z.number(),exchange_rate:z.number(),reference:z.string(),cash_expense_id:z.string().nullable(),cash_link_origin:z.enum(["CREATED","LINKED"]).nullable(),cancelled_at:z.string().nullable(),cancel_reason:z.string().nullable(),allocations:z.array(z.object({invoice_id:z.string(),invoice_number:z.string(),amount:z.number(),expense_key:z.string().nullable()})).optional()});
export type PurchasePayment=z.infer<typeof paymentSchema>;
const creditSchema=z.object({id:z.string(),invoice_id:z.string(),credit_reference:z.string(),credit_date:z.string(),currency:z.enum(["ARS","USD"]),amount:z.number(),note:z.string().nullable(),cancelled_at:z.string().nullable(),cancel_reason:z.string().nullable()});
export type SupplierCredit=z.infer<typeof creditSchema>;
const accountSchema=z.object({summary:z.array(z.object({currency:z.enum(["ARS","USD"]),gross:z.number(),paid:z.number(),credits:z.number(),due:z.number(),credit_balance:z.number()})),
 invoices:z.array(invoiceSchema),invoice_count:z.number(),external:z.array(expenseSchema),external_count:z.number(),external_due_ars:z.number(),external_credit_ars:z.number(),
 payments:z.array(paymentSchema),payment_count:z.number(),credits:z.array(creditSchema),credit_count:z.number()});
const cashMatchSchema=z.array(z.object({id:z.string(),business_date:z.string(),spent_at:z.string(),amount_total:z.number(),description:z.string(),receipt_reference:z.string().nullable()}));
type Result<T>=PromiseLike<{data:T|null;error:{message:string;code?:string}|null}>;
const rpcClient=supabase as unknown as {rpc:<T>(name:string,args:Record<string,unknown>)=>Result<T>};
export class PurchaseAccountRpcError extends Error {constructor(message:string,public readonly definite:boolean){super(message);}}
async function call<S extends z.ZodTypeAny>(name:string,args:Record<string,unknown>,schema:S):Promise<z.infer<S>>{const {data,error}=await rpcClient.rpc<unknown>(name,args);if(error)throw new PurchaseAccountRpcError(error.message,/^[0-9A-Z]{5}$/.test(error.code??""));return schema.parse(data);}
export const supplierAccountKeys={all:(company:string)=>["supplier-purchase-account",company] as const,detail:(company:string,supplier:string,page:number)=>["supplier-purchase-account",company,supplier,page] as const};
export const fetchSupplierPurchaseAccount=(company:string,supplier:string,page:number)=>call("get_supplier_purchase_account",{p_company_id:company,p_supplier_id:supplier,p_page:page,p_size:20},accountSchema);
export const findExistingPurchaseExpense=(company:string,date:string,value:number)=>call("list_purchase_cash_payment_candidates",{p_company_id:company,p_date:date,p_amount:value},cashMatchSchema);
export type PaymentInput={company:string;supplier:string;date:string;method:PurchasePayment["method"];currency:"ARS"|"USD";paid:number;rate:number;reference:string;allocations:Array<{invoice_id:string;amount:number;revision:number}>;party:"SUPPLIER"|"EXTERNAL_EXPENSE";expenseKey:string|null;existingCash:string|null};
async function idempotent<S extends z.ZodTypeAny>(company:string,kind:string,rpc:string,args:Record<string,unknown>,schema:S):Promise<z.infer<S>>{
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(args)));
 const key="purchase-account:"+kind+":"+company+":"+Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,"0")).join("");
 const saved=sessionStorage.getItem(key),id=saved&&z.string().uuid().safeParse(saved).success?saved:crypto.randomUUID();sessionStorage.setItem(key,id);
 const result=await call(rpc,{...args,p_id:id},schema);sessionStorage.removeItem(key);return result;
}
export const registerSupplierPayment=(input:PaymentInput)=>idempotent(input.company,"payment","register_purchase_payment",{p_company_id:input.company,p_supplier_id:input.supplier,p_date:input.date,p_method:input.method,p_payment_currency:input.currency,p_payment_amount:input.paid,p_rate:input.rate,p_reference:input.reference,p_allocations:input.allocations,p_party_kind:input.party,p_expense_key:input.expenseKey,p_existing_cash_expense:input.existingCash},z.object({payment:paymentSchema,replayed:z.boolean()}));
export const cancelSupplierPayment=(company:string,id:string,reason:string)=>call("cancel_purchase_payment",{p_company_id:company,p_payment_id:id,p_reason:reason},paymentSchema);
export const registerSupplierCredit=(company:string,supplier:string,invoice:PayableInvoice,reference:string,date:string,value:number,note:string)=>idempotent(company,"credit","register_purchase_credit_note",{p_company_id:company,p_supplier_id:supplier,p_invoice_id:invoice.invoice_id,p_reference:reference,p_date:date,p_amount:value,p_revision:invoice.revision,p_note:note},creditSchema);
export const cancelSupplierCredit=(company:string,id:string,reason:string)=>call("cancel_purchase_credit_note",{p_company_id:company,p_id:id,p_reason:reason},creditSchema);
