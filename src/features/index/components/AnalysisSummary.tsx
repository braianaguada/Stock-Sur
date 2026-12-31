import { ArrowRight, PackageSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { type PeriodPayload, record, records } from "../dashboard-period";
import { baseProducts, changeLabel, intLabel, moneyOrUnknown, percentage, ratioChange, sumBucketField, qtyLabel } from "../analysis-model";
import { useDashboardRanking } from "../hooks/useDashboardAnalysis";
import { parseProduct, type DateRange } from "../analysis-model";
import { AnalysisTrend } from "./AnalysisTrend";
import { makeTrend } from "../analysis-model";

function coverageData(data: PeriodPayload) {
  const known = sumBucketField(data, "knownCostLines"), count = sumBucketField(data, "lineCount");
  const coverage = known !== null && count !== null && count > 0 ? known / count * 100 : null;
  const revenue = known !== null && known > 0 ? sumBucketField(data, "knownNetRevenue") : null;
  const cost = known !== null && known > 0 ? sumBucketField(data, "knownCost") : null;
  const profit = known !== null && known > 0 ? sumBucketField(data, "grossProfit") : null;
  const margin = revenue !== null && revenue > 0 && profit !== null ? profit / revenue * 100 : null;
  return { known, count, coverage, revenue, cost, profit, margin };
}
export function AnalysisSummary({ data, comparison, compareEnabled, onProducts, onCash, ctx }: { data: PeriodPayload; comparison?: PeriodPayload; compareEnabled: boolean; ctx: { companyId: string; period: DateRange; comparison?: DateRange; allowed: boolean; scope: string }; onProducts: () => void; onCash: () => void }) {
  const revenue = sumBucketField(data, "netRevenue"), sales = sumBucketField(data, "sales");
  const collected = sumBucketField(data, "collectedSales"), salesCount = sumBucketField(data, "salesCount");
  const { known, count, coverage, revenue: knownRevenue, cost, profit, margin } = coverageData(data);
  const previousRevenue = sumBucketField(comparison, "netRevenue");
  const ranking = useDashboardRanking(ctx, { rank: "revenue", unit: null, category: null, page: 1 });
  const fallback = ranking.data?.kind === "unavailable";
  const top = (ranking.data?.kind === "v3" ? records(ranking.data.data.rows).map(parseProduct) : fallback ? baseProducts(data) : []).slice(0, 5);
  const buckets = records(record(data.timeseries).buckets);
  const prevBuckets = comparison ? records(record(comparison.timeseries).buckets) : undefined;
  return <div className="space-y-4">
    <MetricGrid columns={4}>
      <MetricCard label="Venta documentada neta" value={moneyOrUnknown(revenue)} format="plain" helper={`Sin IVA · remitos comerciales netos${compareEnabled ? " · " + changeLabel(ratioChange(revenue, previousRevenue)) : ""}`} />
      <MetricCard label="Ventas y ajustes de Caja" value={moneyOrUnknown(sales)} format="plain" helper={`Movimientos · ${intLabel(salesCount)} operaciones`} />
      <MetricCard label="Ventas con cobro registrado" value={moneyOrUnknown(collected)} format="plain" helper="Efectivo y medios electrónicos; no acredita depósito" />
      <MetricCard label="Ganancia bruta conocida" value={moneyOrUnknown(profit)} format="plain" helper={margin === null ? "Costo base al emitir no verificable" : `${percentage(margin)} según costo base al emitir; no FIFO`} />
    </MetricGrid>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
      <AnalysisTrend title="Evolución de ventas documentadas" subtitle="Sin IVA · remitos emitidos menos devoluciones; fecha de emisión" points={makeTrend(buckets, prevBuckets, "netRevenue")} />
      <Card className="min-w-0 shadow-none border-border/70">
        <div className="border-b px-4 py-3"><h2 className="font-semibold">Productos destacados</h2><p className="text-xs text-muted-foreground">Por ingreso neto · hasta cinco de los principales{fallback ? " · ranking base por producto/unidad" : ""}</p></div>
        <div className="divide-y px-3 sm:px-4">
          {ranking.error ? <div role="alert" className="py-3 text-xs text-warning">No se pudo actualizar el ranking. {top.length ? "Última consulta disponible." : ""} <button onClick={() => void ranking.refetch()} className="text-primary underline">Reintentar</button></div> : null}{ranking.isLoading ? <p role="status" className="py-3 text-xs text-muted-foreground">Cargando ranking…</p> : null}{top.length ? top.map((item, i) => <div key={`${item.itemId ?? item.sku}-${item.unit}-${i}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-3">
            <span className="text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span><div className="min-w-0"><p className="break-words text-sm font-semibold">{item.name}</p><p className="text-xs text-muted-foreground">{item.sku} · {(item.quantity === null && item.unitBreakdown.length ? item.unitBreakdown.map(part => qtyLabel(part.quantity, part.unit)).join(" · ") : qtyLabel(item.quantity, item.unit))} netos</p>{item.revenue !== null && item.revenue > 0 ? <div className="mt-1.5 h-1 rounded-full bg-muted"><div className="h-full rounded-full bg-primary/55" style={{ width: `${item.revenue / Math.max(1, ...top.map(r => r.revenue ?? 0)) * 100}%` }} /></div> : null}</div><b className="text-right text-xs tabular-nums sm:text-sm">{moneyOrUnknown(item.revenue)}</b>
          </div>) : !ranking.error && !ranking.isLoading ? <div className="py-5 text-center text-sm text-muted-foreground"><PackageSearch className="mx-auto mb-2 h-6 w-6" />No hay productos emitidos para este período.</div> : null}
        </div>
        <div className="flex justify-end border-t p-3"><Button variant="ghost" size="sm" onClick={onProducts}>Ver los 10 productos <ArrowRight className="ml-1 h-4 w-4" /></Button></div>
      </Card>
    </div>
    <h2 className="font-semibold">Qué merece atención</h2>
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="min-w-0 shadow-none border-border/70 p-4">
        <h2 className="font-semibold">Resultado del período</h2><p className="text-xs text-muted-foreground">Rentabilidad documentada con cobertura de costos</p>
        <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm"><div><b className="tabular-nums">{moneyOrUnknown(knownRevenue)}</b><p className="text-xs text-muted-foreground">Ingresos de líneas con costo histórico</p></div><div className="text-right"><StatusBadge tone={coverage === 100 ? "success" : coverage === null ? "default" : "warning"}>{coverage === 100 ? "Completo" : coverage === null ? "Sin información" : "Parcial"}</StatusBadge><p className="mt-1 text-xs text-muted-foreground">{coverage === null ? "—" : percentage(coverage)} · {intLabel(known)}/{intLabel(count)} líneas</p></div></div>
        {coverage !== null ? <div className="mt-2 h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, Math.max(0, coverage))}%` }} /></div> : null}
        <dl className="mt-3 space-y-2 border-t pt-3 text-sm"><div className="flex justify-between gap-2"><dt>Costo base al emitir (conocido)</dt><dd className="font-semibold tabular-nums">{moneyOrUnknown(cost)}</dd></div><div className="flex justify-between gap-2"><dt>Ganancia conocida</dt><dd className="font-semibold tabular-nums">{moneyOrUnknown(profit)}</dd></div></dl>
        {coverage !== null && coverage < 100 ? <p className="mt-3 rounded-md border border-warning/30 bg-warning/5 p-2.5 text-xs text-warning">Faltan costos históricos en {intLabel(count! - known!)} líneas. La ganancia es parcial; no se supone costo cero.</p> : null}
      </Card>
      <Card className="min-w-0 shadow-none border-border/70 p-4">
        <h2 className="font-semibold">Resultado de movimientos</h2><p className="text-xs text-muted-foreground">Caja del período · no es rentabilidad ni efectivo disponible</p>
        <dl className="mt-3 divide-y text-sm">{[["Efectivo esperado", "physicalCashExpected"], ["Ventas a cuenta corriente", "creditSales"], ["Ajustes por devolución", "adjustments"], ["Gastos registrados", "expenses"], ["Resultado de movimientos", "cashNet"]].map(([label, key]) => <div key={key} className="flex justify-between gap-3 py-2"><dt>{label}</dt><dd className="shrink-0 font-semibold tabular-nums">{moneyOrUnknown(sumBucketField(data, key))}</dd></div>)}</dl>
        <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={onCash}>Ver composición de Caja <ArrowRight className="ml-1 h-4 w-4" /></Button></div>
      </Card>
    </div>
  </div>;
}
