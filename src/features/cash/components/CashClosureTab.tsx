import { useState } from "react";
import { DataState } from "@/components/common/DataState";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountDisplay, StatusBadge } from "@/components/common/VisualSystem";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { parseCashExpenseAmount } from "../utils";
import type { CashClosureRow, CashClosureCounts } from "../types";

type CashClosureTabProps = {
  effectiveClosure: CashClosureRow | null;
  closureLoading: boolean;
  closureError: unknown;
  closeNotes: string;
  onCloseNotesChange: (value: string) => void;
  onRecalculate: () => void;
  onCloseClosure: (counts: CashClosureCounts) => void;
  onOpenSummary: (closureId: string) => void;
  closePending: boolean;
  canCloseCash: boolean;
  pendingCount?: number;
  onReviewPending?: ()=>void;
};
function DetailLine({label,value}:{label:string;value:number|null}) {
  return <div className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="text-sm text-muted-foreground">{label}</span>{value==null?<span className="text-xs text-muted-foreground">Sin dato</span>:<AmountDisplay size="sm" allowHorizontalScroll value={value} className="text-right"/>}</div>;
}
export function CashClosureTab({effectiveClosure,closureLoading,closureError,closeNotes,onCloseNotesChange,onRecalculate,onCloseClosure,onOpenSummary,closePending,canCloseCash,pendingCount=0,onReviewPending}:CashClosureTabProps) {
  const [countedCash,setCountedCash]=useState("");
  const [countedPoint,setCountedPoint]=useState("");
  const [countedTransfer,setCountedTransfer]=useState("");
  const parseCount=(value:string)=>value.trim()?parseCashExpenseAmount(value):null;
  const counts:CashClosureCounts={countedCashTotal:parseCount(countedCash),countedPointTotal:parseCount(countedPoint),countedTransferTotal:parseCount(countedTransfer)};
  const countsValid=Object.values(counts).every(value=>value===null||(Number.isFinite(value)&&value>=0));
  if(closureError) return <DataState variant="error" title="No se pudo cargar el cierre diario" description={getErrorMessage(closureError)} actionLabel="Reintentar" onAction={onRecalculate}/>;
  if(closureLoading) return <DataState variant="loading" title="Cargando cierre diario"/>;
  if(!effectiveClosure) return <DataState variant="empty" title="Sin cierre registrado"/>;
  const closure=effectiveClosure;
  const closed=closure.status==="CERRADO";
  const cashBeforeExpenses=Number(closure.expected_cash_remito_total??0)+Number(closure.expected_cash_facturable_total??0);
  const expectedCash=Number(closure.expected_cash_to_render);
  const cashDifference=counts.countedCashTotal==null?null:counts.countedCashTotal-expectedCash;
  return <div className="space-y-3">
    <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Card className="min-w-0 shadow-none">
        <CardHeader className="flex-row items-center justify-between gap-2 pb-3"><CardTitle>{closed?"Resultado al corte":"Resultado de jornada"}</CardTitle><StatusBadge tone={closed?"success":"warning"}>{closed?"Cerrado":"Abierto"}</StatusBadge></CardHeader>
        <CardContent className="space-y-3">
          {closed&&<p className="text-sm text-muted-foreground">Cerrado el {formatDateTime(closure.closed_at)} · solo lectura.</p>}
          <div className="rounded-lg border bg-success/5 p-3"><p className="text-xs font-semibold uppercase text-muted-foreground">Efectivo a rendir</p><AmountDisplay value={expectedCash} size="hero" allowHorizontalScroll className="mt-2 text-success"/></div>
          <div className="divide-y divide-border/60">
            <DetailLine label="Efectivo remito + facturable" value={cashBeforeExpenses}/>
            <DetailLine label="Gastos en efectivo" value={-Number(closure.expected_cash_expenses_total??0)}/>
            <DetailLine label="Ventas − devoluciones" value={Number(closure.expected_sales_total??0)}/>
            <DetailLine label="Efectivo remito" value={Number(closure.expected_cash_remito_total??0)}/>
            <DetailLine label="Efectivo facturable" value={Number(closure.expected_cash_facturable_total??0)}/>
            <DetailLine label="Servicios / remito (neto de ajustes)" value={Number(closure.expected_services_remito_total??0)}/>
            <DetailLine label="Point esperado" value={Number(closure.expected_point_sales_total??0)}/>
            <DetailLine label="Transferencias" value={Number(closure.expected_transfer_sales_total??0)}/>
            <DetailLine label="Cuenta corriente" value={Number(closure.expected_account_sales_total??0)}/>
            <DetailLine label="Gastos fuera de caja" value={Number(closure.expected_account_expenses_total??0)}/>
          </div>
          <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">El cierre conserva los importes al corte. Los movimientos posteriores se consultan por separado y no modifican ese cierre.</p>
        </CardContent>
      </Card>
      <Card className="min-w-0 shadow-none">
        <CardHeader className="pb-3"><CardTitle>{closed?"Importes registrados":"Conteo y conciliación"}</CardTitle><p className="text-xs text-muted-foreground">{closed?"Datos guardados del cierre":"Opcional. Dejá en blanco los valores sin controlar; no se interpretan como cero."}</p></CardHeader>
        <CardContent className="space-y-4">
          {closed?<div className="divide-y">
            <DetailLine label="Efectivo contado" value={closure.counted_cash_total}/>
            <DetailLine label="Diferencia de efectivo" value={closure.cash_difference}/>
            <DetailLine label="Point conciliado" value={closure.counted_point_total}/>
            <DetailLine label="Diferencia Point" value={closure.point_difference}/>
            <DetailLine label="Transferencias conciliadas" value={closure.counted_transfer_total}/>
            <DetailLine label="Diferencia transferencias" value={closure.transfer_difference}/>
          </div>:<>
            <div className="space-y-1"><Label htmlFor="closure-counted-cash">Efectivo contado</Label><Input id="closure-counted-cash" inputMode="decimal" value={countedCash} onChange={event=>setCountedCash(event.target.value)} disabled={!canCloseCash||closePending} placeholder="Sin contar"/></div>
            {countsValid&&cashDifference!==null&&<div className="rounded-md border border-warning/30 bg-warning/5 px-3"><DetailLine label="Diferencia de efectivo" value={cashDifference}/></div>}
            <div className="space-y-1"><Label htmlFor="closure-counted-point">Point conciliado</Label><Input id="closure-counted-point" inputMode="decimal" value={countedPoint} onChange={event=>setCountedPoint(event.target.value)} disabled={!canCloseCash||closePending} placeholder="Sin conciliar"/></div>
            <div className="space-y-1"><Label htmlFor="closure-counted-transfer">Transferencias conciliadas</Label><Input id="closure-counted-transfer" inputMode="decimal" value={countedTransfer} onChange={event=>setCountedTransfer(event.target.value)} disabled={!canCloseCash||closePending} placeholder="Sin conciliar"/></div>
            {!countsValid&&<p role="alert" className="text-sm text-destructive">Ingresá importes numéricos iguales o mayores a cero.</p>}
          </>}
          <div className="space-y-1"><Label htmlFor="close-notes">Observaciones del cierre</Label><Textarea id="close-notes" rows={3} value={closeNotes} onChange={event=>onCloseNotesChange(event.target.value)} disabled={closed||!canCloseCash||closePending}/></div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            {closed?<Button variant="outline" onClick={()=>onOpenSummary(closure.id)}>Ver resumen</Button>:<>
              <Button variant="outline" disabled={closePending||!canCloseCash} onClick={onRecalculate}>Actualizar totales</Button>
              <Button data-ux-control="cash.close" onClick={()=>onCloseClosure(counts)} disabled={!countsValid||closePending||!canCloseCash}>{closePending?"Cerrando...":"Cerrar caja"}</Button>
            </>}
          </div>
          {!canCloseCash&&!closed&&<p className="text-xs text-muted-foreground">Tu rol no tiene permiso para cerrar la caja.</p>}
        </CardContent>
      </Card>
    </div>
    {!closed&&pendingCount>0&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm"><span><strong>{pendingCount}</strong> movimientos sin comprobante. Revisalos antes de cerrar.</span>{onReviewPending&&<Button type="button" variant="outline" size="sm" onClick={onReviewPending}>Ver pendientes</Button>}</div>}
  </div>;
}
