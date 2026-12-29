import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AlertCase = {id:string;label:string;detail:string;href:string};
export type AlertGroup = {key:string;count:number;cases:AlertCase[]};

export function useOperationalAlertDetails(companyId?:string|null){
 return useQuery({
   queryKey:["operational-alert-details",companyId],
   enabled:!!companyId,
   refetchInterval:60_000,
   staleTime:20_000,
   queryFn:async()=>{
      const {data,error}=await supabase.rpc("operational_workspace_alerts",{p_company_id:companyId!});
      if(error) throw error;
      if(!Array.isArray(data))throw new Error("Respuesta de alertas incompleta");
      return data as unknown as AlertGroup[];
   },
 });
}
