import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const valuationSchema=z.object({known_value:z.number(),unreconciled_value:z.number(),estimated_value:z.number().optional(),estimated_items:z.number().optional(),known_items:z.number(),unvalued_items:z.number(),unreconciled_items:z.number(),negative_items:z.number(),positive_items:z.number(),by_unit:z.array(z.object({unit:z.string(),known_qty:z.number(),unknown_qty:z.number(),estimated_qty:z.number().optional()}))});
export function useStockPurchaseValuation(companyId:string,enabled=true,scope="") {
 return useQuery({queryKey:["stock-current",companyId,"purchase-valuation",scope],enabled:!!companyId&&enabled,queryFn:async()=>{
  const {data,error}=await supabase.rpc("get_stock_purchase_valuation",{p_company_id:companyId});if(error)throw error;return valuationSchema.parse(data);
 }});
}
