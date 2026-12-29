import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { supabase } from "@/integrations/supabase/client";
import { stockCostLotsSchema } from "../cost-lots";

export function useStockCostLots(companyId: string, itemId: string) {
  return useQuery({
    queryKey: queryKeys.stock.costLots(companyId, itemId),
    enabled: Boolean(companyId && itemId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_stock_cost_lots", {
        p_company_id: companyId, p_item_id: itemId,
      });
      if (error) throw error;
      return stockCostLotsSchema.parse(data);
    },
  });
}
