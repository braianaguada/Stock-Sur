import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import type { AccountStatementFilters, AccountStatementRow, AccountStatementSummary } from "@/features/customer-account/lib/accountStatement";

type StatementPage = {
  rows: AccountStatementRow[];
  total: number;
  summary: AccountStatementSummary;
  filteredSummary: { debit: number; credit: number; outstanding: number };
};

export function useCustomerAccountStatement(companyId: string | null | undefined, filters: AccountStatementFilters, page = 1, pageSize = 25) {
  return useQuery({
    queryKey: [...queryKeys.customers.accountStatement(companyId ?? null, filters), page, pageSize],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("customer_account_statement_page", {
        p_company_id: companyId!, p_customer_id: filters.customerId ?? null,
        p_from: filters.from ?? null, p_to: filters.to ?? null,
        p_search: filters.search ?? "", p_status: filters.status ?? "all", p_page: page, p_page_size: pageSize,
      });
      if (error) throw error;
      if (!data || typeof data !== "object" || !("rows" in data) || !("summary" in data)) throw new Error("Estado de cuenta incompleto");
      return data as unknown as StatementPage;
    },
  });
}
