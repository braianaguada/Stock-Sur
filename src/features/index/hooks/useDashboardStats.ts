import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EMPTY_DASHBOARD, mergeDashboardInsights, normalizeDashboardInsights } from "@/features/index/dashboard-insights";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { periodError } from "../dashboard-period";

type UseDashboardStatsOptions = {
  companyId: string | null | undefined;
  legacyCashPermission?: boolean;
  scope?: string;
  closureDate?: string;
  comparison?: { granularity: "day" | "week" | "month"; from: string; to: string };
  period?: { granularity: "day" | "week" | "month"; from: string; to: string };
};

export function useDashboardStats({ companyId, period, comparison, scope = "", closureDate, legacyCashPermission = false }: UseDashboardStatsOptions) {
  const queryClient = useQueryClient();
  const overviewQuery = useQuery({
    queryKey: [...queryKeys.dashboard.overview(companyId ?? null), scope],
    enabled: Boolean(companyId),
    staleTime: 60_000,
    queryFn: async () => {
      const [overview, business] = await Promise.all([
        supabase.rpc("get_dashboard_operational_overview", { p_company_id: companyId! }),
        supabase.rpc("get_dashboard_business_insights", { p_company_id: companyId! }),
      ]);

      if (overview.error) throw overview.error;
      if (business.error) throw business.error;
      return mergeDashboardInsights(normalizeDashboardInsights(overview.data), business.data);
    },
  });

  const canViewPeriod = !!overviewQuery.data
    && (overviewQuery.data.capabilities.cash ?? legacyCashPermission);
  const validPeriod = Boolean(companyId && period && canViewPeriod && !periodError(period.from, period.to));
  const validComparison = Boolean(companyId && comparison && canViewPeriod && !periodError(comparison.from, comparison.to));
  const periodQuery = useQuery({
    queryKey: [...queryKeys.dashboard.period(companyId ?? null, period?.granularity, period?.from, period?.to), scope],
    enabled: validPeriod,
    staleTime: 60_000,
    queryFn: () => fetchPeriod(companyId!, period!),
  });
  const comparisonQuery = useQuery({
    queryKey: ["dashboard", "comparison", companyId ?? "no-company", comparison?.granularity, comparison?.from, comparison?.to, scope],
    enabled: validComparison,
    staleTime: 60_000,
    queryFn: () => fetchPeriod(companyId!, comparison!),
  });

  const validClosure = Boolean(companyId && canViewPeriod && closureDate);
  const closureQuery = useQuery({
    queryKey: ["dashboard", "closure", companyId ?? "no-company", closureDate, scope],
    enabled: validClosure,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("cash_closures").select("status").eq("company_id", companyId!).eq("business_date", closureDate!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  return {
    closureData: validClosure ? closureQuery.data : undefined,
    closureError: validClosure ? closureQuery.error : null,
    closureLoading: validClosure && closureQuery.isLoading,
    dashboard: overviewQuery.data ?? EMPTY_DASHBOARD,
    isLoading: overviewQuery.isLoading,
    isFetching: overviewQuery.isFetching,
    error: overviewQuery.error,
    hasData: overviewQuery.data !== undefined,
    dataUpdatedAt: overviewQuery.dataUpdatedAt,
    refetch: () => Promise.all([overviewQuery.refetch(), ...(validPeriod ? [periodQuery.refetch()] : []),
      ...(validComparison ? [comparisonQuery.refetch()] : []), ...(validClosure ? [closureQuery.refetch()] : []),
      queryClient.invalidateQueries({ queryKey: ["dashboard", "analysis", companyId ?? "no-company"] })]),
    refetchPeriod: () => periodQuery.refetch(),
    refetchComparison: () => comparisonQuery.refetch(),
    comparisonData: validComparison ? comparisonQuery.data : undefined,
    isComparisonLoading: validComparison && comparisonQuery.isLoading,
    comparisonError: validComparison ? comparisonQuery.error : null,
    periodData: periodQuery.data,
    isPeriodLoading: periodQuery.isLoading,
    periodError: periodQuery.error,
    isPeriodFetching: periodQuery.isFetching,
  };
}

async function fetchPeriod(companyId: string, period: NonNullable<UseDashboardStatsOptions["period"]>) {
  const rpc = supabase.rpc as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: Error | null }>;
  const [timeseries, products] = await Promise.all([
    rpc("get_dashboard_timeseries", { p_company_id: companyId, p_granularity: period.granularity, p_from: period.from, p_to: period.to }),
    rpc("get_dashboard_period_product_insights", { p_company_id: companyId, p_from: period.from, p_to: period.to }),
  ]);
  if (timeseries.error) throw timeseries.error;
  if (products.error) throw products.error;
  return { timeseries: timeseries.data, products: products.data };
}
