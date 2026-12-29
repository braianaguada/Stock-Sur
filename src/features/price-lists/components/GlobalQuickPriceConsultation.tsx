import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { ServerQuickPriceConsultation } from "@/features/price-lists/components/ServerQuickPriceConsultation";
import type { PriceListSummary } from "@/features/price-lists/types";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { cn } from "@/lib/utils";

const QUICK_PRICE_LIST_KEY = "price-lists:quick-list";

type PriceListRow = Omit<PriceListSummary, "status" | "pending_items_count" | "total_items_count"> & {
  status: string;
};

export function GlobalQuickPriceConsultation({ placement = "floating" }: { placement?: "floating" | "header" }) {
  const { currentCompany, user } = useAuth();
  const { settings } = useCompanyBrand();
  const [open, setOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const storageKey = currentCompany && user
    ? `${QUICK_PRICE_LIST_KEY}:${user.id}:${currentCompany.id}`
    : null;

  const listsQuery = useQuery({
    queryKey: queryKeys.pricing.lists(currentCompany?.id ?? null),
    enabled: Boolean(open && currentCompany && settings.quick_price_floating_enabled),
    queryFn: async () => {
      const data = await fetchAllPages(() => supabase
        .from("price_lists")
        .select("id, name, description, flete_pct, utilidad_pct, impuesto_pct, status, last_recalculated_at, last_recalculated_by, updated_at, updated_by, created_at, created_by")
        .eq("company_id", currentCompany!.id)
        .order("name"));
      return data as PriceListRow[];
    },
  });

  const priceLists = useMemo<PriceListSummary[]>(() => (listsQuery.data ?? []).map((row) => ({
    ...row,
    status: row.status === "UPDATED" ? "UPDATED" : "PENDING",
    pending_items_count: 0,
    total_items_count: 0,
  })), [listsQuery.data]);

  useEffect(() => {
    if (!storageKey || priceLists.length === 0) {
      setSelectedListId(null);
      return;
    }
    let savedListId: string | null = null;
    try { savedListId = window.localStorage.getItem(storageKey); } catch { /* privacy mode: use the first list */ }
    setSelectedListId((current) => {
      if (current && priceLists.some((list) => list.id === current)) return current;
      if (savedListId && priceLists.some((list) => list.id === savedListId)) return savedListId;
      return priceLists[0].id;
    });
  }, [priceLists, storageKey]);

  if (!currentCompany || !settings.quick_price_floating_enabled) return null;

  const handleSelectedListIdChange = (priceListId: string) => {
    setSelectedListId(priceListId);
    if (storageKey) { try { window.localStorage.setItem(storageKey, priceListId); } catch { /* storage is optional */ } }
  };

  return (
    <>
      <Button
        type="button"
        size={placement === "header" ? "sm" : "icon"}
        variant={placement === "header" ? "ghost" : "default"}
        className={cn(placement === "header" ? "h-11 w-11 shrink-0 gap-1.5 rounded-md px-0 lg:h-9 lg:w-auto lg:px-2" : "fixed bottom-5 right-5 z-40 h-11 w-11 rounded-full shadow-lg sm:bottom-6 sm:right-6")}
        onClick={() => setOpen(true)}
        aria-label="Abrir consulta rápida de precios"
        title="Consulta rápida de precios"
      >
        <Tags aria-hidden="true" />
        {placement === "header" ? <span className="hidden lg:inline">Consulta rápida</span> : null}
      </Button>
      <ServerQuickPriceConsultation
        open={open}
        isLoading={listsQuery.isLoading}
        listsError={listsQuery.error ? getErrorMessage(listsQuery.error) : null}
        onRetryLists={() => void listsQuery.refetch()}
        priceLists={priceLists}
        selectedListId={priceLists.some(list => list.id === selectedListId) ? selectedListId : null}
        priceRoundingConfig={{ enabled: settings.price_rounding_enabled, increment: settings.price_rounding_increment }}
        onOpenChange={setOpen}
        onSelectedListIdChange={handleSelectedListIdChange}
      />
    </>
  );
}
