import { useMutation } from "@tanstack/react-query";
import type { DashboardInsights } from "@/features/index/dashboard-insights";

/** Readable local summary. No company name, financial or product data leaves the app. */
export function buildLocalDashboardSummary(dashboard: DashboardInsights) {
  const priorities = dashboard.actions
    .filter((action) => action.count > 0)
    .slice()
    .sort((a, b) => ["danger", "warning", "info", "default"].indexOf(a.tone) - ["danger", "warning", "info", "default"].indexOf(b.tone))
    .slice(0, 3)
    .map((action) => `${action.label} (${action.count})`);
  const priorityText = priorities.length
    ? `Revisá primero: ${priorities.join(", ")}.`
    : "No hay pendientes visibles en los módulos autorizados.";
  const stockText = dashboard.capabilities.stock && dashboard.metrics.itemsWithoutCost > 0
    ? ` Hay ${dashboard.metrics.itemsWithoutCost} ítems con stock sin costo base; su valor no está incluido en el inventario valorizado.`
    : "";
  return priorityText + stockText;
}

export function useDashboardAiSummary() {
  return useMutation({
    mutationFn: async ({ dashboard }: { companyName: string; dashboard: DashboardInsights }) => ({
      summary: buildLocalDashboardSummary(dashboard),
      fallback: false,
    }),
  });
}
