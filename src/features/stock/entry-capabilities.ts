import { supabase } from "@/integrations/supabase/client";
export async function loadStockEntryCapabilities(companyId:string) {
  const {data,error}=await supabase.rpc("stock_entry_capabilities",{p_company_id:companyId});
  if(error)throw error;
  const flags=data as {legacy?:boolean;v2?:boolean;manual?:boolean}|null;
  return {legacy:flags?.legacy===true,v2:flags?.v2===true,manual:flags?.manual===true};
}
export class StockSchemaUnavailable extends Error {
  constructor(){super("La versión de stock no está disponible en esta base. Los datos se conservaron; verificá disponibilidad antes de reintentar.");this.name="StockSchemaUnavailable";}
}
export async function requireStockEntryCapability(companyId:string,kind:"v2"|"manual") {
  try{if((await loadStockEntryCapabilities(companyId))[kind])return;}
  catch{/* Unknown capability is unavailable, not permission to write. */}
  throw new StockSchemaUnavailable();
}
