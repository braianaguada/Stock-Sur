import { useRef, useState } from "react";
import { Lock, RotateCcw } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { DataState } from "@/components/common/DataState";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { StatusBadge, MoneyCell } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { useRemitoReturnContext, saveRemitoReturn } from "../hooks/useRemitoWorkflow";
import { evaluateReturnSelection, formatQty, initialReturnSelection, selectAllAvailable, type ReturnContext, type RemitoCapability, type ReturnSelection } from "../lib/remito-workflow";
import { formatNumber } from "../utils";
import { DocumentConfirmationDialog } from "./DocumentConfirmationDialog";

type Props = {
  companyId: string; scope: string; originId: string; returnId: string | null; requestId: string;
  capability: RemitoCapability | null | undefined; capabilityError?: boolean;
  isCurrentScope: () => boolean; onClose: () => void; onSaved: (result: { documentId: string; status: string; total: number }) => void;
};

export function RemitoReturnEditor(props: Props) {
  const context = useRemitoReturnContext(props.companyId, props.originId, props.returnId, Boolean(props.capability && !props.capabilityError), props.scope);
  if (!props.capability || props.capabilityError || context.isLoading || !context.data) return <EntityDialog open onOpenChange={open => { if (!open) props.onClose(); }} title="Nueva devolución" mobileFullScreen footer={<Button type="button" variant="outline" onClick={props.onClose}>Volver al remito</Button>}>
    {context.error ? <DataState variant="error" title="No se pudo consultar el remito original" description={getErrorMessage(context.error)} actionLabel="Reintentar" onAction={() => void context.refetch()} /> : context.isLoading || props.capability === undefined && !props.capabilityError ? <DataState variant="loading" title="Verificando disponibilidad de devolución" /> : <DataState variant="error" title="Flujo seguro de devolución no disponible" description="La actualización de remitos todavía no está disponible. No se crea ni emite una devolución por el procedimiento anterior." />}
  </EntityDialog>;
  return <ReturnSelectionForm {...props} data={context.data} stale={Boolean(context.error)} fetching={context.isFetching} refetch={() => void context.refetch()} />;
}

function ReturnSelectionForm({ companyId, originId, returnId, requestId, data, capability, stale, fetching, refetch, isCurrentScope, onClose, onSaved }: Props & { data: ReturnContext; stale: boolean; fetching: boolean; refetch: () => void }) {
  const draft = data.returnDraft;
  const editing = Boolean(returnId);
  const [selection, setSelection] = useState<ReturnSelection>(() => initialReturnSelection(data.rows, editing));
  const [notes, setNotes] = useState(() => draft?.notes ?? data.return_document?.notes ?? "");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  const [retryIssue, setRetryIssue] = useState(false);
  const busyRef = useRef(false);
  const initialVersion = useRef(draft?.updatedAt ?? null);
  const attempts = useRef<{ signature: string; id: string } | null>(null);
  const internal = data.origin.customerKind === "INTERNO" || data.financial.kind === "INTERNAL";
  const report = evaluateReturnSelection(data.rows, selection, internal);
  const currentDraftStatus = draft?.status ?? data.return_document?.status;
  const changedVersion = editing && initialVersion.current !== (draft?.updatedAt ?? null);
  const maySave = Boolean(capability && !stale && !fetching && !changedVersion && (editing ? capability.can_edit && data.capabilities.edit && currentDraftStatus === "BORRADOR" && initialVersion.current : capability.can_create && data.capabilities.create));
  const mayIssue = maySave && Boolean(capability?.can_issue && data.capabilities.issue);
  const editable = maySave && !busy && !ambiguous;
  const guard = useDialogDiscardGuard({ open: true, snapshot: JSON.stringify([selection, notes]), ready: true, busy, onClose });
  const lockMessage = stale ? "Los datos no se pudieron actualizar. Reintentá sin perder la selección." : changedVersion ? "Este borrador cambió en otra sesión. Volvé al detalle y abrilo nuevamente antes de guardar." : !maySave && !fetching ? "No tenés permiso para guardar o el documento ya no es editable." : null;

  const submit = async (issue: boolean) => {
    if (busyRef.current || !isCurrentScope() || !report.valid || (issue ? !mayIssue : !maySave) || (ambiguous && issue !== retryIssue)) return;
    const signature = JSON.stringify([returnId, report.quantities, notes.trim(), issue, initialVersion.current]);
    if (attempts.current?.signature !== signature) {
      if (ambiguous) return;
      attempts.current = { signature, id: attempts.current ? crypto.randomUUID() : requestId };
    }
    busyRef.current = true; setBusy(true); setError(null); setReview(false);
    try {
      const result = await saveRemitoReturn({ companyId, originId, returnId, quantities: report.quantities, notes, issue, requestId: attempts.current.id, expectedUpdatedAt: initialVersion.current });
      if (isCurrentScope()) onSaved(result);
    } catch (err) {
      if (!isCurrentScope()) return;
      const code = String((err as { code?: unknown } | null)?.code ?? "");
      // A SQL rejection is definite; a transport failure may have committed.
      const definite = /^(22|23|40|42|P0001|PGRST202)/.test(code);
      setError(definite ? getErrorMessage(err) : "La respuesta no confirmó el resultado. No vuelvas a crear otra devolución: reintentá exactamente este intento o consultá el historial del remito.");
      setAmbiguous(!definite); setRetryIssue(issue);
      if (definite) { attempts.current = null; refetch(); }
    } finally { busyRef.current = false; setBusy(false); }
  };

  return <>
    <EntityDialog open onOpenChange={open => { if (!open) guard.requestClose(); }} title={editing ? "Editar devolución" : "Nueva devolución"} description="Seleccioná únicamente los materiales que regresan del remito original. Guardar borrador no mueve stock." mobileFullScreen focusHeading busy={busy} contentClassName="domain-commercial sm:!w-[min(96vw,1360px)] sm:!max-w-[1360px]" footer={
      <div className="flex w-full flex-wrap items-center justify-between gap-2"><div className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{report.quantities.length} líneas seleccionadas · {internal ? "Sólo inventario" : formatMoney(report.total)}</span><p>Estimación con valores del origen; se valida al guardar.</p></div><div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={guard.requestClose}>Cancelar</Button>
        <Button type="button" variant="outline" disabled={!report.valid || !maySave || busy || ambiguous} onClick={() => void submit(false)}>{busy ? "Guardando…" : "Guardar borrador"}</Button>
        <Button type="button" disabled={!report.valid || !mayIssue || busy || ambiguous} onClick={() => setReview(true)}>Revisar devolución</Button>
        {ambiguous ? <Button type="button" disabled={busy || !isCurrentScope() || (retryIssue ? !mayIssue : !maySave)} onClick={() => void submit(retryIssue)}>Reintentar mismo intento</Button> : null}
      </div></div>
    }>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 text-xs"><StatusBadge tone="info">1 · Seleccionar productos</StatusBadge><span className="self-center text-muted-foreground">2 · Revisar devolución</span><span className="self-center text-muted-foreground">3 · Emitida</span></div>
        <Card className="border-border/70 p-3 shadow-none sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Remito origen {formatNumber(data.origin.documentNumber, data.origin.pointOfSale)}</h2><StatusBadge tone={internal ? "default" : "info"}>{internal ? "Retiro interno · inventario" : "Remito comercial"}</StatusBadge></div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <div><p className="text-xs text-muted-foreground">{internal ? "Técnico" : "Cliente"}</p><p className="break-words font-medium">{internal ? data.origin.technicianName ?? "Técnico del origen" : data.origin.customerName ?? "Consumidor Final"}</p></div>
            <div><p className="text-xs text-muted-foreground">Fecha de origen</p><p>{data.origin.issueDate ? formatBusinessDate(data.origin.issueDate) : "Sin fecha"}</p></div>
            <div><p className="text-xs text-muted-foreground">Total original</p><MoneyCell value={data.origin.total} /></div>
            <div><p className="text-xs text-muted-foreground">Destinatario y precios</p><p className="flex items-center gap-1"><Lock className="h-3.5 w-3.5" /> Heredados</p></div>
          </div>
        </Card>
        {lockMessage ? <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">{lockMessage}<Button size="sm" variant="outline" onClick={refetch}>Actualizar disponibilidad</Button></div> : null}
        {error ? <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,2.35fr)_minmax(0,1fr)]">
          <div className="space-y-3 min-w-0">
            <Card className="min-w-0 overflow-hidden border-border/70 shadow-none">
              <div className="space-y-2 border-b p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">¿Qué productos regresan?</h2><p className="text-xs text-muted-foreground">Las devoluciones emitidas reducen lo pendiente; los borradores no reservan cantidad.</p></div><div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" disabled={!editable} onClick={() => setSelection(initialReturnSelection(data.rows, false))}>Limpiar selección</Button><Button size="sm" variant="outline" disabled={!editable} onClick={() => setSelection(selectAllAvailable(data.rows))}>Seleccionar todo disponible</Button><Button size="icon" variant="ghost" aria-label="Actualizar disponibilidad" disabled={busy || fetching} onClick={refetch}><RotateCcw className="h-4 w-4" /></Button></div></div></div>
              <div data-table-id="remito-return-selection" data-table-pattern="editor" data-table-layout="editable-grid">
                <div className="hidden grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,.7fr))_minmax(0,.9fr)_minmax(0,.9fr)_minmax(0,1fr)] gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground lg:grid"><span>Producto / SKU</span><span className="text-right">Entregado</span><span className="text-right">Ya devuelto</span><span className="text-right">Disponible</span><span className="text-right">Unitario origen</span><span>Devolver ahora</span><span className="text-right">Importe</span></div>
                {!data.rows.length ? <DataState variant="empty" title="No hay líneas disponibles" description="Revisá el remito original." /> : data.rows.map(row => {
                  const rowError = report.errors[row.originLineId];
                  const chosen = report.chosen.find(x => x.row.originLineId === row.originLineId);
                  return <div key={row.originLineId} className={`grid grid-cols-2 gap-x-2 gap-y-1.5 border-b p-3 text-sm last:border-0 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,.7fr))_minmax(0,.9fr)_minmax(0,.9fr)_minmax(0,1fr)] lg:items-center ${chosen ? "bg-primary/5" : ""}`}>
                    <div className="col-span-2 min-w-0 lg:col-span-1"><p className="break-words font-semibold">{row.description}</p><p className="text-xs text-muted-foreground">{row.sku ?? "Sin SKU"} · {row.unit}</p></div>
                    <div className="text-right tabular-nums"><span className="block text-xs text-muted-foreground lg:hidden">Entregado</span>{formatQty(row.originalQty, row.unit)}</div>
                    <div className="text-right tabular-nums"><span className="block text-xs text-muted-foreground lg:hidden">Ya devuelto</span>{formatQty(row.returnedQty, row.unit)}</div>
                    <div className="text-right font-semibold tabular-nums"><span className="block text-xs text-muted-foreground lg:hidden">Disponible</span>{formatQty(row.availableQty, row.unit)}</div>
                    <div className="text-right"><span className="block text-xs text-muted-foreground lg:hidden">Unitario origen</span>{internal ? "No aplica" : <MoneyCell value={row.unitPrice} />}</div>
                    <div className="min-w-0"><Label className="text-xs lg:sr-only" htmlFor={`qty-${row.originLineId}`}>Devolver {row.description}</Label><Input id={`qty-${row.originLineId}`} type="text" inputMode="decimal" value={selection[row.originLineId] ?? "0"} disabled={!editable || Boolean(row.blockedReason) || row.availableQty <= 0} aria-invalid={Boolean(rowError)} aria-describedby={rowError ? `qty-error-${row.originLineId}` : undefined} onChange={e => { setError(null); setSelection(old => ({ ...old, [row.originLineId]: e.target.value })); }} className="text-right tabular-nums" /></div>
                    <div className="text-right"><span className="block text-xs text-muted-foreground lg:hidden">Importe estimado</span>{internal ? "No aplica" : <MoneyCell value={chosen?.amount ?? 0} />}</div>
                    {rowError || row.blockedReason ? <p id={`qty-error-${row.originLineId}`} role={rowError ? "alert" : undefined} className="col-span-full text-xs text-destructive">{rowError ?? row.blockedReason}</p> : null}
                  </div>;
                })}
              </div>
            </Card>
            <p className="rounded-md border border-info/25 bg-info/5 p-2.5 text-xs text-foreground">Precio, descuento, IVA, unidad y destinatario se conservan del origen. No se aplica el precio de lista actual. Si existen varias líneas del mismo ítem, cada referencia histórica se controla separadamente.</p>
            <div className="space-y-1"><Label htmlFor="return-notes">Motivo / observaciones</Label><Textarea id="return-notes" maxLength={2000} value={notes} disabled={!editable} onChange={e => setNotes(e.target.value)} /></div>
            {data.returns.length ? <Card className="space-y-2 p-3 shadow-none"><h2 className="font-semibold text-sm">Devoluciones vinculadas</h2>{data.returns.map(doc => <div key={doc.documentId} className="flex flex-wrap justify-between gap-2 text-xs"><span>{doc.number ?? "Sin número"} · {doc.issueDate ? formatBusinessDate(doc.issueDate) : "Sin emitir"}</span><StatusBadge tone={doc.status === "EMITIDO" ? "success" : "default"}>{doc.status === "EMITIDO" ? "Emitida" : doc.status === "ANULADO" ? "Anulada" : "Borrador"}</StatusBadge><MoneyCell value={doc.total} /></div>)}</Card> : null}
          </div>
          <Card className="space-y-3 min-w-0 border-border/70 p-3 shadow-none sm:p-4">
            <h2 className="font-semibold">Resumen de la devolución</h2>{internal ? <p className="text-sm font-medium">Sólo inventario · sin importe comercial.</p> : <dl className="space-y-2 text-sm"><div className="flex justify-between gap-2"><dt>Subtotal sin IVA</dt><dd className="font-semibold">{formatMoney(report.subtotal)}</dd></div><div className="flex justify-between gap-2"><dt>IVA incluido</dt><dd className="font-semibold">{formatMoney(report.tax)}</dd></div><div className="flex justify-between gap-2 border-t pt-2"><dt className="font-semibold">Valor seleccionado</dt><dd className="text-lg font-bold tabular-nums text-primary">{formatMoney(report.total)}</dd></div><div className="flex justify-between gap-2"><dt>Valor de productos pendiente antes</dt><dd className="shrink-0 font-semibold">{report.remaining === null ? "Sin verificar" : formatMoney(report.remaining)}</dd></div><div className="flex justify-between gap-2"><dt>Valor de productos pendiente después</dt><dd className="shrink-0 font-semibold">{report.after === null ? "Sin verificar" : formatMoney(report.after)}</dd></div></dl>}
            <p className="text-xs text-muted-foreground">Valor documental estimado; no es saldo de cliente ni dinero disponible.</p>
            <div className="rounded-md border border-info/25 bg-info/5 p-3 text-xs">{internal ? "Al emitir se registra sólo ingreso de inventario. No se ofrece Caja ni crédito comercial." : "Al emitir se registra ingreso de stock. Si corresponde crédito por débito real, se verifica en cuenta corriente. El reintegro de dinero requiere una acción separada y confirmada."}</div>
            {data.financial.message ? <p className="text-xs text-muted-foreground">{data.financial.message}</p> : null}
          </Card>
        </div>
      </div>
    </EntityDialog>
    <DocumentConfirmationDialog open={review} title="Confirmar emisión de devolución" description={`Se registrará ingreso de stock: ${report.chosen.map(({ row, quantity }) => `${row.description} +${formatQty(quantity, row.unit)}`).join("; ")}. Valor estimado ${formatMoney(report.total)}. ${internal ? "Sólo inventario." : "La cuenta corriente se concilia contra débito real si corresponde. No se reintegra dinero automáticamente."} Se validará nuevamente la disponibilidad.`} confirmLabel="Emitir devolución" tone="warning" isPending={busy} onOpenChange={setReview} onConfirm={() => void submit(true)} />
    <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
  </>;
}
