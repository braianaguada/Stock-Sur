import { ChevronDown } from "lucide-react";
import { AmountDisplay, MetricCard, StatusBadge } from "@/components/common/VisualSystem";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/formatters";
import type { CashSummary } from "../types";

type CashSummaryCardsProps = {
  summary: CashSummary;
  movementCount?: number;
  pendingCount?: number;
  closureCut?: string;
  returnTotal?: number;
  onReviewPending?: () => void;
};
export function CashOverviewPanel({summary,movementCount=0,pendingCount=summary.pendientes,closureCut,returnTotal,onReviewPending}: CashSummaryCardsProps) {
  const breakdown = [
    {label:"Efectivo remito",value:summary.efectivoRemito, cash:true},
    {label:"Efectivo facturable",value:summary.efectivoFacturable,cash:true},
    {label:returnTotal==null?"Servicios / remito (neto de ajustes)":"Servicios / remito (ventas)",value:summary.serviciosRemito-(returnTotal??0)},
    ...(returnTotal==null?[]:[{label:"Ajustes comerciales por devolución",value:returnTotal}]),
    {label:"Point / Mercado Pago",value:summary.point},
    {label:"Transferencias",value:summary.transferencia},
    {label:"Cuenta corriente",value:summary.cuentaCorriente},
  ];
  const breakdownRows = <div className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">{breakdown.map(({label,value,cash})=><div key={label} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-2.5"><span className={cash?"text-success text-sm font-medium":"text-sm text-muted-foreground"}>{label}</span><AmountDisplay value={value} size="sm" allowHorizontalScroll/></div>)}</div>;
  return <section className="space-y-3" aria-labelledby="cash-overview-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="cash-overview-title" className="text-base font-semibold">{closureCut ? "Importes al corte del cierre" : "Panorama de la jornada"}</h2><span className="text-xs text-muted-foreground">{closureCut ? `Corte: ${closureCut} · no incluye movimientos posteriores` : "Jornada completa · no cambia con los filtros"} </span></div>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <MetricCard label="Efectivo esperado" value={summary.efectivoNetoEsperado} tone="success" helper="Ingresos efectivo − gastos efectivo"/>
      <MetricCard label="Ventas − devoluciones" value={summary.total} tone="info" helper="No incluye anuladas"/>
      <MetricCard label="Gastos en efectivo" value={summary.gastosEfectivo} tone={summary.gastosEfectivo>0?"danger":"muted"} helper={`Fuera de caja: ${formatMoney(summary.gastosNoEfectivo)}`}/>
      <MetricCard label={closureCut?"Pendientes actuales de comprobante":"Pendientes de comprobante"} value={pendingCount} format="plain" tone={pendingCount>0?"warning":"muted"} helper={`${movementCount} movimientos en el día`}/>
    </div>
    <Card className="min-w-0 border-border/70 shadow-none">
      <CardContent className="space-y-2 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Composición {closureCut?"al corte":"de la jornada"}</h3>{returnTotal != null && <span className="text-xs text-muted-foreground">Incluye ajustes comerciales, sin atribución de medio</span>}</div>
        <div className="hidden sm:block">{breakdownRows}</div>
        <details className="sm:hidden"><summary className="flex min-h-10 cursor-pointer items-center justify-between gap-2 text-sm font-semibold">Ver desglose de ventas y ajustes <ChevronDown className="size-4"/></summary>{breakdownRows}</details>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Efectivo bruto {formatMoney(summary.efectivoAntesGastos)}. Solo los dos medios de efectivo ingresan al efectivo a rendir. Los ajustes por devolución reducen ventas comerciales, no atribuyen medio ni salida física. Cuenta corriente no equivale a cobro.</p>
          {pendingCount>0 && <div className="flex gap-2 items-center"><StatusBadge tone="warning">Sin comprobante</StatusBadge><span className="text-xs tabular-nums">{pendingCount}</span>{onReviewPending&&<Button type="button" variant="ghost" size="sm" onClick={onReviewPending}>Ver pendientes</Button>}</div>}
        </div>
      </CardContent>
    </Card>
  </section>;
}
