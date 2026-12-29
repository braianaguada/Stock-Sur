import type { DashboardInsights } from "./dashboard-insights";
import { businessDateFromTimestamp } from "@/lib/formatters";
import { buildDashboardViews, type DashboardView } from "./dashboard-view-model";

export type PeriodPreset = "day" | "week" | "month" | "previous-month" | "custom";
export type PeriodPayload = { timeseries: unknown; products: unknown };
export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function number(value: unknown) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
export function records(value: unknown) { return Array.isArray(value) ? value.map(record) : []; }

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function dashboardPeriod(preset: PeriodPreset, customFrom: string, customTo: string, today = new Date(`${businessDateFromTimestamp(new Date().toISOString())}T12:00:00`)) {
  const from = new Date(today);
  const to = new Date(today);
  if (preset === "week") from.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  if (preset === "month") from.setDate(1);
  if (preset === "previous-month") {
    from.setDate(1);
    from.setMonth(from.getMonth() - 1);
    to.setDate(0);
  }
  return { granularity: "day" as const, from: preset === "custom" ? customFrom : iso(from), to: preset === "custom" ? customTo : iso(to) };
}
export function periodError(from: string, to: string) {
  const dateValue = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date.getTime() : NaN;
  };
  const first = dateValue(from), last = dateValue(to);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return "Completá ambas fechas.";
  if (first > last) return "La fecha inicial debe ser anterior o igual a la final.";
  if ((last - first) / 86_400_000 + 1 > 366) return "Seleccioná un intervalo de hasta 366 días.";
  return null;
}

/** Temporal views use only the selected RPC period; stock remains a current snapshot. */
export function buildPeriodViews(dashboard: DashboardInsights, payload?: PeriodPayload): DashboardView[] {
  if (!payload) return buildDashboardViews(dashboard).filter(view => view.key === "inventory");
  const buckets = records(record(payload.timeseries).buckets);
  const sum = (key: string) => buckets.reduce((total, bucket) => total + number(bucket[key]), 0);
  const points = (key: string) => buckets.map(bucket => ({ label: String(bucket.periodStart), value: number(bucket[key]) }));
  return buildDashboardViews(dashboard).map(view => {
    if (view.key === "inventory") return view;
    if (view.key === "sales") return {
      ...view, description: "Operaciones registradas y ajustes del intervalo seleccionado", hasActivity: sum("salesCount") > 0,
      metrics: [
        { key: "period-sales", label: "Ventas y ajustes del período", value: sum("sales"), format: "currency" },
        { key: "period-count", label: "Operaciones de caja", value: sum("salesCount"), format: "number" },
        { key: "period-ticket", label: "Ticket registrado promedio", value: sum("salesCount") ? (sum("registeredSales") || sum("sales")) / sum("salesCount") : 0, format: "currency" },
      ],
      series: [{ key: "period-sales", label: "Ventas y ajustes", format: "currency", points: points("sales") }],
    };
    return {
      ...view, description: "Caja y margen del intervalo seleccionado",
      hasActivity: sum("salesCount") + sum("expenseCount") + sum("documentCount") > 0,
      metrics: [
        { key: "period-net", label: "Resultado de movimientos", value: sum("cashNet"), format: "currency" },
        { key: "period-profit", label: "Ganancia con costo conocido", value: sum("grossProfit"), format: "currency" },
        ...(sum("knownNetRevenue") > 0 ? [{ key: "period-margin", label: "Margen sobre ingresos con costo", value: sum("grossProfit") / sum("knownNetRevenue") * 100, format: "percent" as const }] : []),
      ],
      series: [
        { key: "period-net", label: "Resultado de caja", format: "currency", points: points("cashNet") },
        { key: "period-profit", label: "Ganancia bruta", format: "currency", points: points("grossProfit") },
      ],
    };
  });
}

/** v2 calculation contract; never label older/malformed responses as corrected figures. */
export function hasVerifiedMetrics(payload?: PeriodPayload) {
  const timeseries = record(payload?.timeseries);
  const products = record(payload?.products);
  return timeseries.metricVersion === 2 && timeseries.canViewCash === true
    && Array.isArray(timeseries.buckets) && timeseries.buckets.length > 0
    && products.metricVersion === 2 && "totals" in products;
}

export function periodSummary(payload: PeriodPayload) {
  const buckets = records(record(payload.timeseries).buckets);
  const sum = (key: string) => buckets.reduce((total, bucket) => total + number(bucket[key]), 0);
  const lineCount = sum("lineCount"), knownCostLines = sum("knownCostLines");
  return {
    sales: sum("sales"), credit: sum("creditSales"), collected: sum("collectedSales"),
    expectedCash: sum("physicalCashExpected"), cashNet: sum("cashNet"),
    adjustments: sum("adjustments"), salesCount: sum("salesCount"),
    revenue: sum("netRevenue"), profit: sum("grossProfit"), knownNetRevenue: sum("knownNetRevenue"),
    knownCost: sum("knownCost"), lineCount, knownCostLines,
    coverage: lineCount ? knownCostLines / lineCount * 100 : null,
    margin: sum("knownNetRevenue") > 0 ? sum("grossProfit") / sum("knownNetRevenue") * 100 : null,
  };
}

export function periodPayments(payload: PeriodPayload) {
  return records(record(payload.timeseries).paymentMethods).map(payment => ({
    method: String(payment.method ?? ""), total: number(payment.total), count: number(payment.count),
  }));
}

/** Legacy RPCs omit adjustments/cost coverage. Show only values they actually supply. */
export function legacyPeriodSummary(payload?: PeriodPayload) {
  const timeseries = record(payload?.timeseries);
  if (!payload || (timeseries.metricVersion !== undefined && timeseries.metricVersion !== 1)
    || timeseries.canViewCash === false || !Array.isArray(timeseries.buckets)
    || timeseries.buckets.length === 0 || !Array.isArray(timeseries.paymentMethods)) return null;
  const buckets = records(timeseries.buckets);
  const methods = records(timeseries.paymentMethods);
  const isNumeric = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value));
  if (buckets.some(bucket => !isNumeric(bucket.sales) || !isNumeric(bucket.salesCount))
    || methods.some(method => typeof method.method !== "string" || !isNumeric(method.total))) return null;
  const sales = buckets.reduce((total, bucket) => total + number(bucket.sales), 0);
  // No synthetic zero amounts if the breakdown doesn't reconcile.
  const methodsTotal = methods.reduce((total, method) => total + number(method.total), 0);
  if (Math.abs(methodsTotal - sales) > 0.01) return null;
  const sumMethods = (accepted: string[]) => methods.reduce((total, item) => total + (accepted.includes(String(item.method)) ? number(item.total) : 0), 0);
  return {
    sales, salesCount: buckets.reduce((total, bucket) => total + number(bucket.salesCount), 0),
    physical: sumMethods(["EFECTIVO","EFECTIVO_REMITO","EFECTIVO_FACTURABLE"]),
    credit: sumMethods(["CUENTA_CORRIENTE"]),
    electronic: sumMethods(["POINT","TRANSFERENCIA","TARJETA"]),
  };
}
