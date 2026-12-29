import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { MetricCard, MetricGrid } from "@/components/common/VisualSystem";
import { formatDashboardPaymentMethod } from "../payment-method-label";
import { record, records, type PeriodPayload } from "../dashboard-period";
import { moneyOrUnknown, numeric, sumBucketField } from "../analysis-model";
import { AnalysisTrend } from "./AnalysisTrend";
import { makeTrend } from "../analysis-model";

export function AnalysisCash({ data, comparison }: { data: PeriodPayload; comparison?: PeriodPayload }) {
  const total = sumBucketField(data, "sales");
  const registered = sumBucketField(data, "registeredSales");
  const adjustment = sumBucketField(data, "adjustments");
  const physical = sumBucketField(data, "physicalCash");
  const expected = sumBucketField(data, "physicalCashExpected");
  const expenses = sumBucketField(data, "expenses");
  const physicalExpenses = physical !== null && expected !== null ? physical - expected : null;
  const otherExpenses = expenses !== null && physicalExpenses !== null ? expenses - physicalExpenses : null;
  const result = sumBucketField(data, "cashNet");
  const methods = records(record(data.timeseries).paymentMethods).flatMap(row => typeof row.method === "string" && numeric(row.total) !== null ? [{ method: row.method, total: numeric(row.total)! }] : []);
  const max = Math.max(1, ...methods.map(row => Math.abs(row.total)));
  return <div className="space-y-4">
    <MetricGrid columns={4}>
      <MetricCard label="Ventas y ajustes" format="plain" value={moneyOrUnknown(total)} helper="Movimientos registrados por fecha operativa" />
      <MetricCard label="Ventas con cobro registrado" format="plain" value={moneyOrUnknown(sumBucketField(data, "collectedSales"))} helper="No acredita depósito bancario" />
      <MetricCard label="Efectivo esperado" format="plain" value={moneyOrUnknown(expected)} helper="Efectivo ingresado menos gastos efectivo" />
      <MetricCard label="Resultado de movimientos" format="plain" value={moneyOrUnknown(result)} helper="No es efectivo disponible ni ganancia" />
    </MetricGrid>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card className="min-w-0 shadow-none border-border/70"><div className="border-b p-4"><h2 className="font-semibold">Medios de pago</h2><p className="text-xs text-muted-foreground">Ventas y ajustes registrados · ARS. Los ajustes se incluyen en Servicios / remito según la clasificación vigente.</p></div>
        <div className="space-y-3 p-4">{methods.length ? methods.map(method => <div key={method.method}><div className="flex items-center justify-between gap-2 text-sm"><span>{formatDashboardPaymentMethod(method.method)}{method.method === "SERVICIOS_REMITO" ? " y ajustes" : ""}</span><b className="shrink-0 tabular-nums">{moneyOrUnknown(method.total)}</b></div><div className="mt-1.5 h-1.5 rounded-full bg-muted"><div className={`h-full rounded-full ${method.total < 0 ? "bg-destructive/60" : "bg-primary/65"}`} style={{ width: `${Math.abs(method.total) / max * 100}%` }} /></div></div>) : <p className="text-sm text-muted-foreground">Sin movimientos por medio en el período.</p>}
          <div className="flex justify-between border-t pt-3 text-sm"><b>Total registrado y ajustes</b><strong className="tabular-nums">{moneyOrUnknown(total)}</strong></div>
        </div>
      </Card>
      <Card className="min-w-0 shadow-none border-border/70"><div className="border-b p-4"><h2 className="font-semibold">Conciliación del período</h2><p className="text-xs text-muted-foreground">No reemplaza el cierre de cada jornada ni Rendiciones</p></div><dl className="divide-y px-4 text-sm">
        {[
          ["Ventas registradas", registered],
          ["Ajustes por devolución", adjustment],
          ["Gastos en efectivo", physicalExpenses === null ? null : -physicalExpenses],
          ["Gastos no efectivos", otherExpenses === null ? null : -otherExpenses],
          ["Resultado de movimientos", result],
        ].map(([label, amount]) => <div key={String(label)} className="flex justify-between gap-3 py-3"><dt>{label}</dt><dd className="font-semibold tabular-nums">{moneyOrUnknown(amount as number | null)}</dd></div>)}
      </dl><div className="flex flex-wrap gap-2 border-t px-4 py-3 text-xs text-primary"><Link className="inline-flex min-h-9 items-center gap-1" to="/cash-totals">Totales de Caja <ArrowRight className="h-4 w-4" /></Link><Link className="ml-auto inline-flex min-h-9 items-center gap-1" to="/cash?tab=history">Historial de cierres <ArrowRight className="h-4 w-4" /></Link></div></Card>
    </div>
    <AnalysisTrend title="Evolución de ventas y ajustes de Caja" subtitle="Fecha operativa; separado de las ventas documentadas sin IVA" points={makeTrend(records(record(data.timeseries).buckets), comparison ? records(record(comparison.timeseries).buckets) : undefined, "sales")} />
  </div>;
}
