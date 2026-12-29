import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EntityDialog } from "@/components/common/EntityDialog";
import { DataState } from "@/components/common/DataState";
import { MoneyCell, StatusBadge } from "@/components/common/VisualSystem";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/hooks/use-toast";
import { useRemitoReturnContext, registerReturnRefund, cancelReturnRefund } from "../hooks/useRemitoWorkflow";
import { formatQty, type RemitoCapability, type ReturnContext } from "../lib/remito-workflow";
import { formatNumber } from "../utils";
import type { DocRow } from "../types";

type Props = {
  companyId: string; scope: string; document: DocRow; capability: RemitoCapability | null | undefined; capabilityError?: boolean;
  cashView: boolean; customerView: boolean; onOpenDocument: (id: string) => void; onNewReturn: (originId: string, returnId?: string) => void;
  onAnnul: (id: string) => void; onRefresh: () => void; isCurrentScope: () => boolean;
};
export function RemitoReturnStatusPanel(props: Props) {
  const { document, companyId, scope, capability, capabilityError } = props;
  const { toast } = useToast();
  const isReturn = document.doc_type === "REMITO_DEVOLUCION";
  const originId = isReturn ? document.origin_document_id ?? document.source_document_id : document.id;
  const query = useRemitoReturnContext(companyId, originId ?? null, isReturn ? document.id : null, Boolean(capability && !capabilityError && (isReturn || document.status === "EMITIDO")), scope);
  const data = query.data;
  const [mode, setMode] = useState<"refund" | "cancel" | null>(null);
  if (document.doc_type === "PRESUPUESTO" || (!isReturn && document.status !== "EMITIDO")) return null;
  if (!capability || capabilityError || !data || query.error) return <Card className="mb-3 min-w-0 border-border/70 p-3 shadow-none sm:p-4">
    <h2 className="font-semibold text-sm">Seguimiento de remitos y devoluciones</h2>
    {query.error ? <DataState variant="error" title="No se pudo verificar el origen o las devoluciones" description={getErrorMessage(query.error)} actionLabel="Reintentar" onAction={() => void query.refetch()} /> : query.isLoading || capability === undefined && !capabilityError ? <DataState variant="loading" title="Consultando devoluciones vinculadas" /> : <p className="mt-2 text-xs text-muted-foreground">La consulta de disponibilidad segura aún no está habilitada. No se ofrecen acciones de devolución o reintegro.</p>}
    {isReturn && originId ? <Button className="mt-2" size="sm" variant="outline" onClick={() => props.onOpenDocument(originId)}>Ver remito origen <ArrowRight className="ml-1 h-4 w-4" /></Button> : null}
  </Card>;
  const internal = data.origin.customerKind === "INTERNO" || data.financial.kind === "INTERNAL";
  const issued = data.returns.filter(row => row.status === "EMITIDO");
  const issuedTotal = issued.reduce((sum, row) => sum + row.total, 0);
  const available = data.rows.some(row => !row.blockedReason && row.availableQty > 0);
  const partiallyBlocked = data.rows.some(row => Boolean(row.blockedReason));
  const remaining = internal ? null : data.rows.every(row => row.availableAmount !== null && !row.blockedReason) ? data.rows.reduce((sum, row) => sum + Number(row.availableAmount), 0) : null;
  const ready = !query.isFetching && props.isCurrentScope();
  const canNew = Boolean(!isReturn && ready && capability.can_create && data.capabilities.create && available);
  const canEdit = Boolean(isReturn && ready && document.status === "BORRADOR" && capability.can_edit && data.capabilities.edit && originId);
  const hasActiveAdjustment = Boolean(data.financial.adjustment_id && (data.financial.refundRegistered ?? 0) > 0);
  const canAnnul = Boolean(ready && capability.can_annul && data.capabilities.annul && document.status !== "ANULADO" && (isReturn ? !hasActiveAdjustment : issued.length === 0));
  const canRefund = Boolean(isReturn && document.status === "EMITIDO" && !internal && ready && props.cashView && capability.can_refund && data.capabilities.cash && data.financial.kind === "CASH_REFUND" && data.financial.can_refund === true && (data.financial.refundAvailable ?? 0) > 0 && !hasActiveAdjustment && document.issue_date);
  const canCancel = Boolean(isReturn && ready && data.capabilities.cash && data.financial.can_cancel_refund === true && hasActiveAdjustment);
  const refresh = () => { void query.refetch(); props.onRefresh(); };
  const returnStatus = available ? issued.length ? "Parcial" : "Sin devolución" : partiallyBlocked ? "Por verificar" : "Total";
  return <>
    <Card className="mb-3 min-w-0 space-y-3 border-border/70 p-3 shadow-none sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{isReturn ? "Seguimiento de la devolución" : "Devoluciones del remito"}</h2><p className="text-xs text-muted-foreground">Origen {formatNumber(data.origin.documentNumber, data.origin.pointOfSale)} · {internal ? "Retiro interno / técnico" : "Remito comercial"}</p></div><div className="flex flex-wrap items-center gap-1.5"><StatusBadge tone={returnStatus === "Total" ? "success" : returnStatus === "Parcial" || returnStatus === "Por verificar" ? "warning" : "default"}>{returnStatus}</StatusBadge><Button size="icon" variant="ghost" aria-label="Actualizar seguimiento" disabled={!ready} onClick={() => void query.refetch()}><RotateCcw className="h-4 w-4" /></Button></div></div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <div className="rounded-md border p-2.5"><p className="text-xs text-muted-foreground">Total original</p><MoneyCell value={data.origin.total} /></div>
        <div className="rounded-md border p-2.5"><p className="text-xs text-muted-foreground">Devuelto emitido</p><MoneyCell value={issuedTotal} /></div>
        <div className="col-span-2 rounded-md border p-2.5 md:col-span-1"><p className="text-xs text-muted-foreground">Valor de productos pendiente</p>{remaining === null ? <p className="text-sm font-medium">{internal ? "Sólo inventario" : "Por verificar"}</p> : <MoneyCell value={remaining} />}<p className="text-xs text-muted-foreground">No representa saldo de cuenta.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {isReturn && originId ? <Button size="sm" variant="outline" onClick={() => props.onOpenDocument(originId)}><ArrowLeft className="mr-1 h-4 w-4" />Ver remito origen</Button> : null}
        {canNew && originId ? <Button size="sm" onClick={() => props.onNewReturn(originId)}>Nueva devolución</Button> : null}
        {canEdit && originId ? <Button size="sm" onClick={() => props.onNewReturn(originId, document.id)}>Editar devolución</Button> : null}
        {!isReturn && !available ? <span className="self-center text-xs text-muted-foreground">{partiallyBlocked ? "Hay líneas históricas por verificar." : "No quedan cantidades para devolver."}</span> : null}
      </div>
      <div data-table-id="remito-return-availability" data-table-pattern="ledger" data-table-layout="ranked-list" className="overflow-hidden rounded-md border">
        <div className="hidden grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground sm:grid"><span>Producto</span><span className="text-right">Entregado</span><span className="text-right">Ya devuelto</span><span className="text-right">Disponible</span></div>
        {data.rows.map(row => <div key={row.originLineId} className="grid grid-cols-3 gap-1 border-b p-2.5 text-xs last:border-0 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] sm:items-center">
          <div className="col-span-3 min-w-0 sm:col-span-1"><p className="break-words font-medium">{row.description}</p><span className="text-muted-foreground">{row.sku}</span></div>
          <div className="tabular-nums sm:text-right"><span className="block text-muted-foreground sm:hidden">Entregado</span>{formatQty(row.originalQty,row.unit)}</div><div className="tabular-nums sm:text-right"><span className="block text-muted-foreground sm:hidden">Devuelto</span>{formatQty(row.returnedQty,row.unit)}</div><div className="font-semibold tabular-nums sm:text-right"><span className="block font-normal text-muted-foreground sm:hidden">Disponible</span>{row.blockedReason ? "Por verificar" : formatQty(row.availableQty,row.unit)}</div>
          {row.blockedReason ? <p className="col-span-full text-warning">{row.blockedReason}</p> : null}
        </div>)}
      </div>
      <div className="space-y-1"><h3 className="text-sm font-semibold">Historial de devoluciones</h3>{data.returns.length ? data.returns.map(row => <button type="button" disabled={row.documentId === document.id} key={row.documentId} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs hover:bg-muted/30 disabled:opacity-80" onClick={() => props.onOpenDocument(row.documentId)}><span>Devolución {row.number ?? "sin número"} · {row.issueDate ? formatBusinessDate(row.issueDate) : "Sin emitir"}</span><StatusBadge tone={row.status === "EMITIDO" ? "success" : "default"}>{row.status === "EMITIDO" ? "Emitida" : row.status === "ANULADO" ? "Anulada" : "Borrador"}</StatusBadge><MoneyCell value={row.total} />{row.documentId !== document.id ? <ArrowRight className="h-4 w-4" /> : null}</button>) : <p className="text-xs text-muted-foreground">No hay devoluciones vinculadas.</p>}</div>
      {isReturn && document.status === "EMITIDO" ? <div className="space-y-2 border-t pt-3">
        <h3 className="font-semibold text-sm">Efectos y conciliación</h3><div className="rounded-md border border-success/25 bg-success/5 p-2.5 text-xs"><StatusBadge tone="success">Emitida</StatusBadge> Ingreso de stock según la devolución emitida.</div>
        {internal ? <p className="rounded-md border p-2.5 text-xs">Retiro interno: sólo inventario. No corresponde crédito comercial ni reintegro en Caja.</p> : <>
          {data.financial.kind === "UNVERIFIED" ? <p className="rounded-md border p-2.5 text-xs">Conciliación no visible por permisos. No se presume crédito ni reintegro.</p> : null}
          {data.capabilities.cc && props.customerView ? <div className="rounded-md border p-2.5 text-xs"><div className="flex flex-wrap justify-between gap-2"><b>Cuenta corriente</b><StatusBadge tone={(data.financial.creditRegistered ?? 0) > 0 ? "success" : data.financial.kind === "ACCOUNT_CREDIT" ? "warning" : "default"}>{(data.financial.creditRegistered ?? 0) > 0 ? "Crédito registrado" : data.financial.kind === "ACCOUNT_CREDIT" || data.financial.kind === "UNVERIFIED" ? "Por verificar" : "Sin crédito vinculado"}</StatusBadge></div><p className="mt-1 text-muted-foreground">{data.financial.creditRegistered === null || data.financial.creditRegistered === undefined ? "Sin importe confirmado." : `Crédito real vinculado: ${formatMoney(data.financial.creditRegistered)}.`} No crear otro manualmente.</p>{data.origin.customerId ? <Link className="mt-1 inline-block text-primary underline" to="/customer-account">Consultar cuenta corriente</Link> : null}</div> : null}
          {props.cashView || data.capabilities.cash ? <div className="rounded-md border p-2.5 text-xs"><div className="flex justify-between gap-2"><b>Caja · ajuste por reintegro</b><StatusBadge tone={hasActiveAdjustment ? "success" : canRefund ? "warning" : "default"}>{hasActiveAdjustment ? "Ajuste registrado" : canRefund ? "Pendiente de confirmación" : "No automático"}</StatusBadge></div><p className="mt-1 text-muted-foreground">{hasActiveAdjustment ? `Importe del ajuste registrado: ${formatMoney(data.financial.refundRegistered ?? 0)}.` : "Sólo después de un reintegro real y si corresponde el ajuste comercial de Caja. No modifica por sí solo el efectivo esperado ni atribuye un medio de pago."}</p>{data.financial.blocked_reason ? <p className="mt-1 text-warning">{data.financial.blocked_reason}</p> : null}<div className="mt-2 flex flex-wrap gap-2">{canRefund ? <Button size="sm" onClick={() => setMode("refund")}>Registrar ajuste por reintegro</Button> : null}{canCancel ? <Button variant="outline" size="sm" onClick={() => setMode("cancel")}>Revisar cancelación del ajuste</Button> : null}{props.cashView && document.issue_date ? <Button asChild variant="ghost" size="sm"><Link to={`/cash?date=${encodeURIComponent(document.issue_date)}&view=1`}>Consultar Caja de esa fecha</Link></Button> : null}</div></div> : null}
        </>}
      </div> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"><p className="text-xs text-muted-foreground">{!isReturn && issued.length ? "No se puede anular el origen mientras tenga devoluciones emitidas." : isReturn && hasActiveAdjustment ? "El reintegro activo debe resolverse antes de anular." : "La anulación requiere permiso y revalidación del origen, stock y efectos registrados."}</p>{canAnnul ? <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => props.onAnnul(document.id)}>Revisar anulación</Button> : null}</div>
    </Card>
    {mode ? <RefundDialog key={mode} mode={mode} companyId={companyId} document={document} context={data} canRegister={canRefund} isCurrentScope={props.isCurrentScope} onClose={() => setMode(null)} onSuccess={() => { toast({ title: mode === "refund" ? "Ajuste de Caja registrado" : "Registro de ajuste cancelado", description: "No genera un pago externo ni modifica un medio de pago o efectivo físico." }); setMode(null); refresh(); }} /> : null}
  </>;
}
function RefundDialog({ mode, companyId, document, context, canRegister, isCurrentScope, onClose, onSuccess }: { mode: "refund" | "cancel"; companyId: string; document: DocRow; context: ReturnContext; canRegister: boolean; isCurrentScope: () => boolean; onClose: () => void; onSuccess: () => void }) {
  const [confirmed, setConfirmed] = useState(false), [notes, setNotes] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const pending = useRef(false), requestId = useRef(crypto.randomUUID());
  const amount = mode === "refund" ? context.financial.refundAvailable : context.financial.refundRegistered;
  const submit = async () => {
    if (pending.current || !isCurrentScope() || !confirmed || !amount || amount <= 0 || (mode === "cancel" && !notes.trim())) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      if (mode === "refund") {
        if (!canRegister || !context.capabilities.cash || context.financial.can_refund !== true || context.financial.kind !== "CASH_REFUND" || !document.issue_date) return;
        await registerReturnRefund({ companyId, documentId: document.id, amount, date: document.issue_date, notes, requestId: requestId.current });
      } else {
        if (context.financial.can_cancel_refund !== true || !context.financial.adjustment_id) return;
        await cancelReturnRefund(context.financial.adjustment_id, notes);
      }
      if (isCurrentScope()) onSuccess();
    } catch (err) { if (isCurrentScope()) setError(getErrorMessage(err, "No se confirmó la operación. Consultá el estado antes de repetir.")); }
    finally { pending.current = false; setBusy(false); }
  };
  return <EntityDialog open onOpenChange={open => { if (!open) onClose(); }} title={mode === "refund" ? "Registrar ajuste de Caja por reintegro" : "Cancelar registro del ajuste"} description="Este ajuste comercial negativo no registra salida de efectivo físico ni se atribuye a un medio de pago." busy={busy} mobileFullScreen contentClassName="domain-commercial sm:max-w-lg" footer={<><Button variant="outline" disabled={busy} onClick={onClose}>Volver</Button><Button disabled={!confirmed || !amount || amount <= 0 || busy || (mode === "refund" && !canRegister) || (mode === "cancel" && !notes.trim())} onClick={() => void submit()}>{busy ? "Procesando…" : mode === "refund" ? "Registrar ajuste confirmado" : "Cancelar registro"}</Button></>}>
    <div className="space-y-3"><div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Importe verificado · fecha {formatBusinessDate(document.issue_date)}</p><p className="text-xl font-semibold tabular-nums">{amount === null || amount === undefined ? "Sin verificar" : formatMoney(amount)}</p></div>
      {error ? <p role="alert" className="rounded-md border border-destructive/25 p-2 text-sm text-destructive">{error}</p> : null}
      <div className="flex items-start gap-2"><Checkbox id="confirm-actual-refund" checked={confirmed} disabled={busy} onCheckedChange={value => setConfirmed(value === true)} /><Label htmlFor="confirm-actual-refund" className="leading-5">{mode === "refund" ? "Confirmo que el dinero ya fue efectivamente reintegrado y que corresponde registrar este ajuste comercial sin atribuir medio de pago ni salida de efectivo físico." : "Confirmo que el registro es incorrecto o ya se revirtió el reintegro real. Entiendo que no se modifica un cierre cerrado."}</Label></div>
      <div className="space-y-1"><Label htmlFor="refund-notes">{mode === "cancel" ? "Motivo de cancelación *" : "Observaciones (opcional)"}</Label><Textarea id="refund-notes" value={notes} onChange={e => setNotes(e.target.value)} disabled={busy} maxLength={1000} /></div>
      <p className="text-xs text-muted-foreground">El servidor verifica la venta original, el monto, los permisos y el cierre. No se ejecuta pago externo, nota de crédito fiscal ni ajuste de saldo físico/medio. Si necesitás conciliar un medio o efectivo físico, este ajuste no lo resuelve.</p>
    </div>
  </EntityDialog>;
}
