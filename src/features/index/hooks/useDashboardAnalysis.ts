import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingAnalysisRpc, type DateRange, type RankingMode } from "../analysis-model";
import { periodError, record } from "../dashboard-period";

type AnalysisContext = { companyId: string; period: DateRange; comparison?: DateRange; allowed: boolean; scope: string };
export type RankOptions = { rank: RankingMode; unit: string | null; category: string | null; page: number };
const rpc = supabase.rpc as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const compareArgs = (range?: DateRange) => ({ p_compare_from: range?.from ?? null, p_compare_to: range?.to ?? null });
const dateArgs = (period: DateRange) => ({ p_from: period.from, p_to: period.to });
function validPayload(value: unknown, fields: string[], arrays: string[]) {
  const data = record(value);
  if (data.metricVersion !== 3 || fields.some(key => !(key in data)) || arrays.some(key => !Array.isArray(data[key])) || !data.capabilities || typeof data.capabilities !== "object" || Array.isArray(data.capabilities)) {
    throw new Error("La respuesta del análisis no tiene el formato actualizado.");
  }
  return data;
}
export function useDashboardRanking(ctx: AnalysisContext, options: RankOptions) {
  return useQuery({
    queryKey: ["dashboard", "analysis", ctx.companyId, ctx.scope, "ranking", ctx.period, ctx.comparison, options],
    enabled: ctx.allowed && Boolean(ctx.companyId) && !periodError(ctx.period.from, ctx.period.to) && (options.rank !== "quantity" || Boolean(options.unit)),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await rpc("get_dashboard_analysis_products", {
        p_company_id: ctx.companyId, ...dateArgs(ctx.period), ...compareArgs(ctx.comparison),
        p_rank_by: options.rank, p_unit: options.unit, p_category: options.category, p_limit: 10, p_offset: (options.page - 1) * 10,
      });
      if (error) {
        if (isMissingAnalysisRpc(error)) return { kind: "unavailable" as const };
        throw error;
      }
      return { kind: "v3" as const, data: validPayload(data, ["rows", "totals", "totalRows", "availableUnits", "availableCategories", "categories", "customers", "capabilities"], ["rows", "availableUnits", "availableCategories", "categories", "customers"]) };
    },
  });
}
export function useDashboardProductDetail(ctx: AnalysisContext, itemId: string, unit: string | null, page: number) {
  return useQuery({
    queryKey: ["dashboard", "analysis", ctx.companyId, ctx.scope, "product", ctx.period, ctx.comparison, itemId, unit, page],
    enabled: ctx.allowed && Boolean(ctx.companyId && itemId) && !periodError(ctx.period.from, ctx.period.to),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await rpc("get_dashboard_analysis_product_detail", {
        p_company_id: ctx.companyId, ...dateArgs(ctx.period), ...compareArgs(ctx.comparison),
        p_item_id: itemId, p_unit: unit, p_page: page, p_page_size: 10,
      });
      if (error) {
        if (isMissingAnalysisRpc(error, "get_dashboard_analysis_product_detail")) return { kind: "unavailable" as const };
        throw error;
      }
      return { kind: "v3" as const, data: validPayload(data, ["product", "buckets", "documents", "documentTotal", "capabilities"], ["buckets", "documents"]) };
    },
  });
}
