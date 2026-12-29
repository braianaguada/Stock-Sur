import { BarChart3, PackageSearch, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { lazy, Suspense } from "react";
import { MetricCard, MetricGrid } from "@/components/common/VisualSystem";
import { buildItemDisplayName } from "@/lib/item-display";
import { record, records, number, type PeriodPayload, hasVerifiedMetrics, periodSummary } from "../dashboard-period";

const PeriodChart = lazy(() => import("./DashboardPeriodChart"));
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const quantity = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });
const pct = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

export function DashboardPeriodInsights({ data, loading }: { data: PeriodPayload | undefined; loading: boolean }) {
  const products = record(data?.products);
  const topItems = records(products.topItems);
  const buckets = records(record(data?.timeseries).buckets);
  if (!data || !hasVerifiedMetrics(data)) return <p role="status" className="text-sm text-muted-foreground">Indicadores de rentabilidad no disponibles. Requieren el cálculo actualizado.</p>;
  const summary = periodSummary(data);
  const hasKnownCost = summary.lineCount === 0 || summary.knownCostLines > 0;
  const costLabel = hasKnownCost ? money.format(summary.knownCost) : "Sin información";
  const profitLabel = hasKnownCost ? money.format(summary.profit) : "Sin información";

  return (
    <div className="grid items-start gap-4 xl:grid-cols-12" aria-busy={loading}>
      <Card className="shadow-none xl:col-span-5">
        <div className="flex items-center gap-3 border-b p-4"><TrendingUp className="h-5 w-5" aria-hidden="true" /><div><h2 className="font-semibold">Resultado del período</h2><p className="text-xs text-muted-foreground">Remitos emitidos menos devoluciones, sin IVA</p></div></div>
        <div className="p-4"><MetricGrid columns={2}>
          <MetricCard label="Venta neta" format="plain" value={money.format(summary.revenue)} />
          <MetricCard label="Costo conocido" format="plain" value={costLabel} />
          <MetricCard label="Ganancia con costo conocido" format="plain" value={profitLabel} />
          <MetricCard label="Margen sobre ingresos con costo" format="plain" value={summary.margin === null ? "—" : `${pct.format(summary.margin)}%`} />
        </MetricGrid>
        <p className="mt-3 text-sm text-muted-foreground">{summary.coverage === null ? "Sin líneas emitidas en el período." : `Costo conocido en ${summary.knownCostLines} de ${summary.lineCount} líneas (${pct.format(summary.coverage)}%).`}</p>
        {summary.coverage !== null && summary.coverage < 100 ? <p className="mt-1 text-sm text-warning" role="status">La ganancia es parcial: faltan costos históricos. No se estima un costo de cero.</p> : null}
        </div>
        <div className="space-y-3 border-t p-4">
          <h3 className="text-sm font-medium">Evolución de venta neta</h3>
          {buckets.some(bucket => number(bucket.documentCount) > 0) ? <Suspense fallback={<p role="status">Cargando gráfico…</p>}><PeriodChart buckets={buckets} /></Suspense> : <p className="text-sm text-muted-foreground">Sin movimientos en el período.</p>}
        </div>
      </Card>
      <Card className="shadow-none xl:col-span-7">
        <div className="flex items-center gap-3 border-b p-4"><BarChart3 className="h-5 w-5" aria-hidden="true" /><div><h2 className="font-semibold">Productos por venta neta</h2><p className="text-xs text-muted-foreground">Hasta 10, descontando devoluciones; cada cantidad conserva su unidad</p></div></div>
        <div data-table-id="dashboard-top-products" data-table-pattern="ledger" data-table-layout="ranked-list" className="divide-y px-3">
          {topItems.length ? topItems.map((item) => {
            const known = number(item.knownCostLines), total = number(item.lineCount);
            const cost = known ? money.format(number(item.cost)) : "—";
            const profit = known ? money.format(number(item.grossProfit)) : "—";
            return <div key={JSON.stringify([item.itemId, item.name, item.sku, item.unit, item.brand, item.model, item.attributes])} className="stock-list-row grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
              <div className="min-w-0"><p className="break-words text-sm font-semibold">{buildItemDisplayName({ name: String(item.name ?? "Producto"), brand: typeof item.brand === "string" ? item.brand : null, model: typeof item.model === "string" ? item.model : null, attributes: typeof item.attributes === "string" ? item.attributes : null })}</p><p className="text-xs text-muted-foreground">{String(item.sku ?? "Sin SKU")}</p></div>
              <div className="grid grid-cols-2 gap-3 text-right text-xs [&>span]:min-w-0 [&_b]:break-words"><span><small className="block text-muted-foreground">Cantidad vendida</small><b>{quantity.format(number(item.quantity))} {String(item.unit ?? "un")}</b></span><span><small className="block text-muted-foreground">Venta neta</small><b>{money.format(number(item.revenue))}</b></span><span><small className="block text-muted-foreground">Costo conocido</small><b>{cost}</b></span><span><small className="block text-muted-foreground">Ganancia conocida</small><b>{profit}</b></span>{known < total ? <span className="col-span-2 text-warning">Costos: {known}/{total} líneas</span> : null}</div>
            </div>;
          }) : <div className="flex min-h-32 flex-col items-center justify-center text-center"><PackageSearch className="h-7 w-7 text-muted-foreground" aria-hidden="true" /><p className="mt-3 text-sm text-muted-foreground">No hay productos vendidos en el período.</p></div>}
        </div>
      </Card>
    </div>
  );
}
