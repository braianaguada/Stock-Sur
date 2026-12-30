import { buildStockInsights, type StockInsight } from "./insights";
import type { DemandProfile, StockRow } from "./types";
import { matchesNaturalItemSearch } from "@/features/items/search";

export type StockAttentionPriority = "negative" | "urgent" | "soon" | "opportunity" | "signal";
export type StockSummaryFilter = StockAttentionPriority | "all" | "other";
export type StockSummaryEntry = {
  row: StockRow;
  priority: StockAttentionPriority;
  primary: StockInsight;
  reasons: StockInsight[];
};

export const STOCK_REASONS: Record<StockInsight["kind"], string> = {
  STOCK_NEGATIVE: "Verificar movimientos",
  STOCKOUT: "Reponer",
  LOW_COVERAGE: "Revisar reposición",
  DEMAND_SPIKE: "Revisar demanda",
  OVERSTOCK: "Revisar compras",
  DORMANT_STOCK: "Revisar continuidad",
  NO_SIGNAL: "Revisar demanda estimada",
};

const rank: Record<StockAttentionPriority, number> = {
  negative: 0, urgent: 1, soon: 2, opportunity: 3, signal: 4,
};
const severityRank = { RED: 0, YELLOW: 1, BLUE: 2, GRAY: 3 } as const;

function withoutSignal(row: StockRow) {
  return row.total === 0 && [row.avg_daily_out_30d, row.avg_daily_out_90d, row.avg_daily_out_365d].every(value => value === 0);
}

function primaryPriority(alert: StockInsight): StockAttentionPriority {
  if (alert.kind === "STOCK_NEGATIVE") return "negative";
  if (alert.tone === "RED") return "urgent";
  if (alert.tone === "YELLOW") return "soon";
  return "opportunity";
}

/** Products are unique, reasons retained, and the strongest tone wins over lower-severity secondary reasons. */
export function buildStockSummary(rows: StockRow[], alerts = buildStockInsights(rows)) {
  const byId = new Map(rows.map(row => [row.item_id, row]));
  const reasonMap = new Map<string, StockInsight[]>();
  for (const alert of alerts) {
    if (!byId.has(alert.itemId) || alert.kind === "NO_SIGNAL") continue;
    const reasons = reasonMap.get(alert.itemId) ?? [];
    if (!reasons.some(reason => reason.id === alert.id)) reasons.push(alert);
    reasonMap.set(alert.itemId, reasons);
  }
  const entries: StockSummaryEntry[] = [];
  const counts = { negative: 0, urgent: 0, soon: 0, opportunity: 0, signal: 0 };
  for (const row of byId.values()) {
    const reasons = (reasonMap.get(row.item_id) ?? []).sort((a, b) =>
      severityRank[a.tone] - severityRank[b.tone] || b.priority - a.priority);
    let entry: StockSummaryEntry | undefined;
    if (reasons.length) {
      entry = { row, primary: reasons[0], priority: primaryPriority(reasons[0]), reasons };
    } else if (withoutSignal(row)) {
      const primary: StockInsight = {
        id: `no-signal-${row.item_id}`, itemId: row.item_id, itemName: row.item_name,
        kind: "NO_SIGNAL", tone: "GRAY", priority: 0,
        title: "Sin señal", detail: "No hay saldo ni salidas en los últimos 365 días. La cobertura no se puede estimar con consumo real.",
        suggestedAction: "Revisar si el producto sigue activo y si corresponde cargar una estimación manual de demanda.",
      };
      entry = { row, primary, priority: "signal", reasons: [primary] };
    }
    if (entry) {
      counts[entry.priority]++;
      entries.push(entry);
    }
  }
  entries.sort((a, b) => rank[a.priority] - rank[b.priority] ||
    b.primary.priority - a.primary.priority || a.row.item_name.localeCompare(b.row.item_name, "es-AR") ||
    a.row.item_sku.localeCompare(b.row.item_sku, "es-AR") || a.row.item_id.localeCompare(b.row.item_id));
  const total = byId.size;
  const withStock = [...byId.values()].filter(row => row.total > 0).length;
  const alertCount = counts.negative + counts.urgent + counts.soon + counts.opportunity;
  return {
    entries, counts, total, withStock, alertCount, withoutAlerts: total - alertCount,
    stockoutCount: entries.filter(entry => entry.priority === "urgent" && entry.primary.kind === "STOCKOUT").length,
    urgentCoverageCount: entries.filter(entry => entry.priority === "urgent" && entry.primary.kind === "LOW_COVERAGE").length,
  };
}

export type StockSummaryCriteria = {
  priority: StockSummaryFilter;
  search: string;
  kind: StockInsight["kind"] | "ALL";
  demand: DemandProfile | "ALL";
};
export const DEFAULT_SUMMARY_CRITERIA: StockSummaryCriteria = { priority: "all", search: "", kind: "ALL", demand: "ALL" };

export function filterStockSummary(entries: StockSummaryEntry[], criteria: StockSummaryCriteria) {
  const search = criteria.search.trim();
  return entries.filter(entry => {
    const { row } = entry;
    const matchesPriority = criteria.priority === "all" ? entry.priority !== "signal"
      : criteria.priority === "other" ? entry.priority === "soon" || entry.priority === "opportunity"
      : entry.priority === criteria.priority;
    return matchesPriority &&
      (criteria.kind === "ALL" || entry.reasons.some(reason => reason.kind === criteria.kind)) &&
      (criteria.demand === "ALL" || row.demand_profile === criteria.demand) &&
      (!search || matchesNaturalItemSearch({
        id: row.item_id, name: [row.item_name,row.item_legacy_name].filter(Boolean).join(" "), sku: row.item_sku, brand: row.item_brand,
        model: row.item_model, supplier: row.item_supplier, attributes: row.item_attributes, characteristics_v2:row.item_characteristics_v2,
        category: row.item_category, unit: row.item_unit,
      }, search));
  });
}

export function formatSummaryCoverage(row: StockRow): string {
  if (row.total < 0) return "No aplica";
  const value = row.low_rotation ? row.months_of_cover_low_rotation : row.days_of_cover;
  if (value === null || !Number.isFinite(value)) return "Sin consumo";
  const unit = row.low_rotation ? "meses" : "días";
  if (value > 0 && value < 0.1) return `<0,1 ${unit}`;
  return `${Math.max(0, value).toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${unit}`;
}
