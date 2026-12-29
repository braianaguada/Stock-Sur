import { supabaseAuth, IMPERSONATION_ACCESS_TOKEN_STORAGE_KEY } from "@/integrations/supabase/client";

export async function callArcaApi<T>(body:{action:"diagnostics"|"preflight"|"authorize"|"reconcile"|"retry_reserved";companyId:string;billingDocumentId?:string}):Promise<T>{
  if(sessionStorage.getItem(IMPERSONATION_ACCESS_TOKEN_STORAGE_KEY))throw new Error("Facturación no disponible durante suplantación.");
  const {data}=await supabaseAuth.auth.getSession();
  if(!data.session?.access_token)throw new Error("Tu sesión venció.");
  const response=await fetch("/api/billing-arca",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session.access_token}`},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(typeof result?.error==="string"?result.error:"ARCA no respondió de forma verificable. Consultá antes de emitir.");
  return result as T;
}
