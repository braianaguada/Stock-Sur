import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { getErrorMessage } from "@/lib/errors";
import type { PriceListProductRow } from "@/features/price-lists/types";
import { QuickPriceConsultationDialog } from "./QuickPriceConsultationDialog";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof QuickPriceConsultationDialog>, "products" | "stockByItemId" | "searchValue" | "onSearchChange" | "page" | "hasMore" | "onPageChange">;
type Result = { items: (PriceListProductRow & { stock: number })[]; hasMore: boolean };

export function ServerQuickPriceConsultation(props: Props) {
  const { currentCompany } = useAuth();
  // Remount search state on company change or reopening; preserve search to compare lists.
  return <PriceSearch key={[currentCompany?.id, props.open].join(":")} {...props} companyId={currentCompany?.id ?? null} />;
}

function PriceSearch({ companyId, ...props }: Props & { companyId: string | null }) {
  const [search, setSearch] = useState("");
  const [pageState, setPageState] = useState({ listId: props.selectedListId, page: 1 });
  const page = pageState.listId === props.selectedListId ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ listId: props.selectedListId, page: next });
  useEffect(() => setPageState({ listId: props.selectedListId, page: 1 }), [props.selectedListId]);
  const [deferredSearch, setDeferredSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDeferredSearch(search.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [search]);
  const pendingSearch = search.trim() !== deferredSearch;
  const enabled = Boolean(props.open && companyId && props.selectedListId && deferredSearch && !pendingSearch);
  const query = useQuery({
    queryKey: [...queryKeys.pricing.quickSearchAll(), companyId, props.selectedListId, deferredSearch, page],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("search_quick_prices", {
        p_company_id: companyId!, p_price_list_id: props.selectedListId!, p_search: deferredSearch, p_page: page,
      });
      if (error) throw error;
      return data as unknown as Result;
    },
  });
  const rows = enabled && !pendingSearch ? query.data?.items ?? [] : [];
  return <QuickPriceConsultationDialog {...props}
    products={rows} stockByItemId={new Map(rows.map(row => [row.item_id, row.stock]))}
    searchValue={search} onSearchChange={value => { setSearch(value); setPage(1); }}
    resultsLoading={Boolean(search.trim()) && (pendingSearch || (enabled && query.isFetching))}
    resultsError={enabled && query.error ? getErrorMessage(query.error) : null}
    onRetry={() => { void query.refetch(); }} page={page} hasMore={enabled && !pendingSearch ? query.data?.hasMore ?? false : false} onPageChange={setPage}
  />;
}
