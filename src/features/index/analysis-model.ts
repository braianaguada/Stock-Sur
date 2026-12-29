import { dashboardPeriod, periodError, record, records, type PeriodPayload, type PeriodPreset } from "./dashboard-period";
import { buildItemDisplayName } from "@/lib/item-display";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";

export type DateRange = { from: string; to: string };
export type RankingMode = "revenue" | "quantity";
export type AnalysisSection = "summary" | "products" | "cash";
const dayMs = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dateMs = (date: string) => Date.parse(date + "T00:00:00Z");

export function equivalentPeriod(range: DateRange, preset: PeriodPreset): DateRange | undefined {
  if (periodError(range.from, range.to)) return undefined;
  const first = dateMs(range.from), last = dateMs(range.to), duration = last - first + dayMs;
  if (preset === "month" || preset === "previous-month") {
    const previous = new Date(first);
    previous.setUTCDate(1);
    previous.setUTCMonth(previous.getUTCMonth() - 1);
    const previousFrom = previous.getTime(), previousTo = previousFrom + duration - dayMs;
    if (previousTo < first) return { from: iso(previousFrom), to: iso(previousTo) };
  }
  // A shorter prior calendar month cannot be a like-for-like comparison.
  return { from: iso(first - duration), to: iso(first - dayMs) };
}
export function periodLabel(range: DateRange) {
  return range.from === range.to ? formatBusinessDate(range.from) : `${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)}`;
}
export const presets: { value: PeriodPreset; label: string }[] = [
  { value: "day", label: "Hoy" }, { value: "week", label: "Esta semana" },
  { value: "month", label: "Este mes" }, { value: "previous-month", label: "Mes anterior" },
  { value: "custom", label: "Personalizado" },
];
export function readPreset(value: string | null): PeriodPreset {
  return presets.some(p => p.value === value) ? value as PeriodPreset : "month";
}
export function readRange(params: URLSearchParams): ReturnType<typeof dashboardPeriod> {
  const preset = readPreset(params.get("period"));
  const initial = dashboardPeriod("month", "", "");
  return dashboardPeriod(preset, params.get("from") ?? (preset === "custom" ? initial.from : ""), params.get("to") ?? (preset === "custom" ? initial.to : ""));
}
export function numeric(value: unknown): number | null {
  return ((typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value))) ? Number(value) : null;
}
export function sumBucketField(payload: PeriodPayload | undefined, key: string): number | null {
  const buckets = records(record(payload?.timeseries).buckets);
  if (!buckets.length) return null;
  let result = 0;
  for (const bucket of buckets) {
    const value = numeric(bucket[key]);
    if (value === null) return null;
    result += value;
  }
  return result;
}
export function ratioChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return (current - previous) / previous * 100;
}
const pct = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
export const percentage = (value: number | null) => value === null ? "—" : `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 }).format(value)}%`;
export const changeLabel = (value: number | null) => value === null ? "No comparable" : `${pct.format(value)}% vs. comparación`;
export const moneyOrUnknown = (value: number | null) => value === null ? "Sin información" : formatMoney(value);
export const qtyLabel = (value: number | null, unit: string) => value === null ? "—" : `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(value)} ${unit}`;
export const intLabel = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(value);
export function isMissingAnalysisRpc(error: unknown, rpcName = "get_dashboard_analysis_products") {
  const value = record(error);
  const code = String(value.code ?? "");
  if (code === "PGRST202") return true;
  // Undefined internal helpers are not evidence that the requested endpoint is absent.
  return code === "42883" && typeof value.message === "string" && value.message.includes(rpcName + "(") && /does not exist|no existe/i.test(value.message);
}

export type ProductRankRow = {
  itemId: string | null; name: string; sku: string; unit: string; category: string | null;
  quantity: number | null; quantityIssued: number | null; quantityReturned: number | null;
  revenue: number | null; issuedRevenue: number | null; returnedRevenue: number | null;
  cost: number | null; grossProfit: number | null; knownNetRevenue: number | null;
  knownCostLines: number | null; lineCount: number | null;
  previousRevenue: number | null; previousQuantity: number | null;
  sharePct: number | null;
  unitFilter: string | null;
  unitBreakdown: { unit: string; quantity: number | null }[];
};
export const textValue = (value: unknown) => typeof value === "string" && value.trim() ? value : null;
export function parseProduct(row: Record<string, unknown>): ProductRankRow {
  const known = numeric(row.knownCostLines);
  return {
    itemId: textValue(row.itemId), name: buildItemDisplayName({ name: textValue(row.name) ?? "Producto", brand: textValue(row.brand), model: textValue(row.model), attributes: textValue(row.attributes) }),
    sku: textValue(row.sku) ?? "Sin SKU", unit: textValue(row.unit) ?? (records(row.unitBreakdown).length > 1 ? "Varias unidades" : "Sin unidad"), unitFilter: textValue(row.unit), unitBreakdown: records(row.unitBreakdown).flatMap(unit => textValue(unit.unit) ? [{ unit: String(unit.unit), quantity: numeric(unit.quantity) }] : []), category: textValue(row.category),
    quantity: numeric(row.quantity), quantityIssued: numeric(row.quantityIssued), quantityReturned: numeric(row.quantityReturned),
    revenue: numeric(row.revenue), issuedRevenue: numeric(row.issuedRevenue), returnedRevenue: numeric(row.returnedRevenue),
    cost: known !== null && known > 0 ? numeric("knownCost" in row ? row.knownCost : row.cost) : null,
    grossProfit: known !== null && known > 0 ? numeric("knownGrossProfit" in row ? row.knownGrossProfit : row.grossProfit) : null,
    knownNetRevenue: known !== null && known > 0 ? numeric(row.knownNetRevenue) : null,
    knownCostLines: known, lineCount: numeric(row.lineCount),
    previousRevenue: numeric(row.previousRevenue), previousQuantity: numeric(row.previousQuantity), sharePct: numeric(row.sharePct),
  };
}
export function baseProducts(payload?: PeriodPayload) {
  const products = record(payload?.products);
  const total = numeric(record(products.totals).revenue);
  return records(products.topItems).map(parseProduct).map(row => ({ ...row,
    sharePct: total !== null && total > 0 && row.revenue !== null ? row.revenue / total * 100 : null,
  }));
}
export function csvRanking(rows: ProductRankRow[]) {
  const safe = (value: string | number | null) => {
    if (value === null) return "";
    let text = String(value);
    if (typeof value === "string" && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  return ["Producto;SKU;Unidad;Cantidad neta;Ingreso neto ARS sin IVA;Participación %;Costo histórico conocido ARS;Líneas con costo;Líneas totales",
    ...rows.map(row => [row.name, row.sku, row.unit, row.quantity, row.revenue, row.sharePct, row.cost, row.knownCostLines, row.lineCount].map(safe).join(";")),
  ].join("\r\n");
}
export function downloadRanking(rows: ProductRankRow[], range: DateRange) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csvRanking(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `stock-sur-ranking-visible-${range.from}-${range.to}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
}

export type TrendPoint = { date: string; value: number; previous?: number; previousDate?: string };

export function makeTrend(current: Record<string, unknown>[], comparison: Record<string, unknown>[] | undefined, key: string): TrendPoint[] {
  const aligned = comparison?.length === current.length;
  return current.flatMap((row, i) => {
    const value = numeric(row[key]);
    if (value === null || typeof row.periodStart !== "string") return [];
    const previous = aligned ? numeric(comparison?.[i]?.[key]) : numeric(row.previousRevenue);
    return [{ date: row.periodStart, value, ...(previous !== null ? { previous, previousDate: aligned && typeof comparison?.[i]?.periodStart === "string" ? comparison[i].periodStart as string : undefined } : {}) }];
  });
}
