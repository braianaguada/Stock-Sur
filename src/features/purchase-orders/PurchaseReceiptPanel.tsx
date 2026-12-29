import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, PackageCheck, Truck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { StatusBadge } from "@/components/common/VisualSystem";
import { invalidateStockQueries } from "@/lib/invalidate";
import { useToast } from "@/hooks/use-toast";
import { purchaseOrderKeys } from "./hooks";
import type { SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "./types";
import {
  closeReceiptRemainder, fetchReceiptHistory, persistPendingReceipt, readPendingReceipt, receiptKeys, receiptStorageKey,
  registerReceipt, remaining, searchReceiptItems, validateReceiptLine, ReceiptRpcError,
  type ReceiptInput, type ReceiptItem, type ReceiptLine, type ReceiptLineInput,
} from "./receipts";

const money = (amount: number) => Number(amount).toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
const number = (value: number) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 6 });
type Editable = { item?: ReceiptItem; quantity: string; factor: string; cost: string; rate: string; confirmed: boolean };
const keyLabel = (line: SupplierPurchaseOrderLine) => line.supplier_code_snapshot ?? line.product_name_snapshot;
const fromPrevious = (line: ReceiptLine): ReceiptItem => ({ id: line.item_id, name: line.item_name_snapshot, sku: line.item_sku_snapshot, unit: line.stock_unit_snapshot });

function ReceiptItemPicker({ company, line, value, locked, onChange }: { company: string; line: SupplierPurchaseOrderLine; value?: ReceiptItem; locked: boolean; onChange: (item?: ReceiptItem) => void }) {
  const [search, setSearch] = useState("");
  const query = useQuery({ queryKey: receiptKeys.items(company, search.trim()), queryFn: () => searchReceiptItems(company, search.trim()), enabled: !locked && !value && search.trim().length >= 2 });
  if (value) return <div className="flex items-center gap-2 rounded-md border bg-background p-2"><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{value.name}</p><p className="text-xs text-muted-foreground">{value.sku} · {value.unit}</p></div>{!locked && <Button variant="ghost" size="sm" onClick={() => onChange(undefined)}>Cambiar</Button>}</div>;
  return <div className="space-y-2">
    <Input aria-label={`Buscar ítem para ${keyLabel(line)}`} placeholder="Buscar por SKU o nombre…" value={search} onChange={event => setSearch(event.target.value)} />
    {query.isFetching && <p className="text-xs text-muted-foreground">Buscando…</p>}
    {query.isError && <Button size="sm" variant="outline" onClick={() => query.refetch()}>Error de búsqueda · Reintentar</Button>}
    {query.isSuccess && search.trim().length >= 2 && !query.data.length && <p className="text-xs text-muted-foreground">No se encontraron ítems activos.</p>}
    {!query.isError && query.data?.length ? <div className="max-h-44 overflow-y-auto rounded-md border">{query.data.map(item => <button key={item.id} type="button" onClick={() => onChange(item)} className="block w-full border-b px-3 py-2 text-left text-sm hover:bg-muted last:border-0"><span className="block break-words font-medium">{item.name}</span><span className="text-xs text-muted-foreground">{item.sku} · {item.unit}</span></button>)}</div> : null}
  </div>;
}

export function PurchaseReceiptPanel({ order, lines, actorId, userId, canReceive, canClose, onRisk }: {
  order: SupplierPurchaseOrder; lines: SupplierPurchaseOrderLine[]; actorId: string; userId: string; canReceive: boolean; canClose: boolean;
  onRisk: (risk: { dirty: boolean; busy: boolean }) => void;
}) {
  const client = useQueryClient();
  const { toast } = useToast();
  const key = receiptStorageKey(order.company_id, actorId, userId, order.id);
  const history = useQuery({ queryKey: receiptKeys.history(order.company_id, order.id), queryFn: () => fetchReceiptHistory(order.company_id, order.id) });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, Editable>>({});
  const [reference, setReference] = useState("");
  const [pending, setPending] = useState<ReceiptInput | null>(null);
  const [storageError, setStorageError] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reason, setReason] = useState("");
  const submitting = useRef(false);
  const recovering = useRef(false);
  useEffect(() => {
    try { setPending(readPendingReceipt(key, order.company_id, order.id)); }
    catch { setStorageError("No se pudo recuperar el estado de la recepción. Revisá el historial antes de registrar otra."); }
  }, [key, order.company_id, order.id]);

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["supplier-purchase-orders", order.company_id] }),
      client.invalidateQueries({ queryKey: purchaseOrderKeys.lines(order.company_id, order.id) }),
      client.invalidateQueries({ queryKey: receiptKeys.history(order.company_id, order.id) }),
      invalidateStockQueries(client),
    ]);
  };
  const clearPending = () => {
    try { sessionStorage.removeItem(key); setPending(null); }
    catch { setStorageError("No se pudo limpiar la recuperación. Revisá el historial."); }
  };
  // F5 after a successful but unacknowledged request: history identifies the same request.
  useEffect(() => {
    if (pending && history.isSuccess && history.data.receipts.some(receipt => receipt.request_id === pending.requestId)) {
      try { sessionStorage.removeItem(key); setPending(null); setEditing(false); setDraft({}); setError(""); }
      catch { setStorageError("No se pudo limpiar la recuperación. Revisá el historial."); }
    }
  }, [history.data, history.isSuccess, pending, key]);
  const receiveMutation = useMutation({
    mutationFn: registerReceipt,
    onSuccess: async () => { await refresh(); clearPending(); setEditing(false); setDraft({}); setReference(""); setConfirm(false); setError(""); toast({ title: "Recepción registrada", description: "Stock y lotes actualizados. No se generaron movimientos de caja." }); },
    onError: async (err: Error) => {
      setConfirm(false);
      if (err instanceof ReceiptRpcError && err.definiteRejection && !recovering.current) {
        clearPending(); setError(err.message); await refresh();
      } else {
        setError("No pudimos confirmar la recepción. No registres otra: reintentá la misma operación o revisá su historial.");
      }
    },
    onSettled: () => { submitting.current = false; },
  });
  const closeMutation = useMutation({
    mutationFn: () => closeReceiptRemainder(order.company_id, order.id, reason.trim()),
    onSuccess: async () => { await refresh(); setCloseOpen(false); setReason(""); toast({ title: "Saldo pendiente cerrado" }); },
    onError: (err: Error) => setError(err.message),
  });
  const busy = receiveMutation.isPending || closeMutation.isPending;
  useEffect(() => { onRisk({ dirty: editing && !pending || closeOpen && Boolean(reason.trim()), busy }); return () => onRisk({ dirty: false, busy: false }); }, [editing, pending, busy, closeOpen, reason, onRisk]);

  const previousByLine = useMemo(() => new Map((history.data?.lines ?? []).map(line => [line.order_line_id, line])), [history.data?.lines]);
  const complete = lines.filter(line => remaining(line) === 0).length;
  const eligible = canReceive && order.status === "SENT" && (!order.receipt_status || ["NONE", "PARTIAL"].includes(order.receipt_status)) && !history.isError;
  const available = lines.filter(line => remaining(line) > 0);
  const start = () => {
    setError(""); setEditing(true);
    setDraft(Object.fromEntries(available.map(line => {
      const previous = previousByLine.get(line.id);
      return [line.id, { item: previous ? fromPrevious(previous) : undefined, quantity: "", factor: previous ? String(previous.conversion_factor) : "1", cost: String(line.unit_cost), rate: line.currency === "ARS" ? "1" : "", confirmed: false }];
    })));
  };
  const change = (line: string, patch: Partial<Editable>) => setDraft(current => ({ ...current, [line]: { ...current[line], ...patch, confirmed: patch.confirmed ?? false } }));
  const rows: ReceiptLineInput[] = [];
  let total = 0;
  let invalid = false;
  for (const line of available) {
    const field = draft[line.id];
    if (!editing || !field || !field.quantity || Number(field.quantity) === 0) continue;
    if (!field.item || !field.confirmed || !field.factor.trim() || !field.cost.trim() || !field.rate.trim()) { invalid = true; continue; }
    const row = { order_line_id: line.id, item_id: field.item.id, sku: field.item.sku, stock_unit: field.item.unit, quantity: Number(field.quantity), conversion_factor: Number(field.factor), currency: line.currency, net_cost_per_order_unit: Number(field.cost), exchange_rate: Number(field.rate) };
    try { total += validateReceiptLine(row, line).totalArs; rows.push(row); } catch { invalid = true; }
  }
  const canSubmit = eligible && history.isSuccess && !invalid && rows.length > 0 && !pending && !storageError && !busy;
  const submit = (input?: ReceiptInput) => {
    if (submitting.current || !canReceive || storageError) return;
    if (!input && !canSubmit) return;
    const operation = input ?? { companyId: order.company_id, orderId: order.id, requestId: crypto.randomUUID(), reference: reference.trim(), lines: rows };
    try { persistPendingReceipt(key, operation); } catch (err) { setError(err instanceof Error ? err.message : "No se pudo conservar la operación. No se envió."); setConfirm(false); return; }
    setPending(operation); recovering.current = Boolean(input); submitting.current = true; receiveMutation.mutate(operation);
  };

  return <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 text-base font-semibold"><Truck className="h-4 w-4" /> Recepción de mercadería</h3><p className="mt-1 text-xs text-muted-foreground">{complete} de {lines.length} renglones completos · Solo los ingresos confirmados modifican stock.</p></div>
      {!editing && !pending && eligible && available.length > 0 && <Button onClick={start} disabled={!history.isSuccess || !!storageError || busy}><PackageCheck className="mr-2 h-4 w-4" /> Registrar recepción</Button>}
    </div>
    {history.isLoading ? <p className="text-sm text-muted-foreground">Cargando historial…</p> : history.isError ? <div role="alert" className="rounded-md border p-3 text-sm">No pudimos cargar las recepciones. <Button variant="outline" size="sm" onClick={() => history.refetch()}>Reintentar</Button></div> : null}
    {order.receipt_status === "NONE" && history.isSuccess && history.data.receipts.length === 0 && <p className="text-xs text-muted-foreground">Si esta orden tuvo ingresos manuales anteriores, verificá sus movimientos de stock antes de recibirla para no duplicarlos.</p>}
    {!canReceive && order.status === "SENT" && <p className="text-xs text-muted-foreground">Para registrar ingresos necesitás permisos de edición de proveedores y stock.</p>}
    {storageError && <p role="alert" className="rounded-md border border-destructive p-3 text-sm">{storageError}</p>}
    {error && <p role="alert" className="rounded-md border border-destructive/60 p-3 text-sm">{error}</p>}
    {pending && <div role="status" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> Recepción pendiente de confirmación</p>
      <p>Se conserva el mismo identificador y los mismos datos. No se generará un segundo ingreso al reintentar.</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { void refresh(); }} disabled={busy}>Consultar historial</Button><Button onClick={() => submit(pending)} disabled={busy || !canReceive || !!storageError}>{busy ? "Registrando…" : "Reintentar misma recepción"}</Button></div>
    </div>}
    {editing && !pending && <div className="grid min-w-0 gap-3">
      <div className="grid gap-1.5"><Label htmlFor="purchase-receipt-reference">Remito / referencia del proveedor (opcional)</Label><Input id="purchase-receipt-reference" maxLength={250} value={reference} onChange={event => setReference(event.target.value)} placeholder="Ej. R-0002-001562" /></div>
      <p className="rounded-md bg-muted/60 p-3 text-xs leading-relaxed">Ingresá las cantidades en la unidad de compra. Confirmá el ítem del inventario, cuántas unidades de stock contiene una unidad de compra, costo neto real y, si corresponde, cotización USD. IVA y flete no se capitalizan automáticamente.</p>
      {available.map(line => {
        const field = draft[line.id]; if (!field) return null;
        const previous = previousByLine.get(line.id);
        const qty = Number(field.quantity);
        const active = Boolean(field.quantity) && qty !== 0;
        const result = field.item && Number(field.factor) > 0 && Number(field.rate) > 0 && Number.isFinite(Number(field.cost)) ? qty * Number(field.factor) : 0;
        const cost = Number(field.cost) * Number(field.rate) / Number(field.factor);
        return <article key={line.id} className="grid min-w-0 gap-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words text-sm font-semibold">{line.product_name_snapshot}</p><p className="break-words text-xs text-muted-foreground">{keyLabel(line)}{line.presentation_raw_snapshot ? ` · ${line.presentation_raw_snapshot}` : ""}</p></div><StatusBadge tone="warning">{remaining(line)} pendientes</StatusBadge></div>
          <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-md bg-muted/50 p-2"><p className="text-xs text-muted-foreground">Pedidas</p><p className="font-semibold tabular-nums">{line.quantity}</p></div>
            <div className="rounded-md bg-muted/50 p-2"><p className="text-xs text-muted-foreground">Recibidas</p><p className="font-semibold tabular-nums">{line.received_quantity ?? 0}</p></div>
            <div className="grid gap-1.5"><Label htmlFor={`rcv-${line.id}`}>Recibir hoy</Label><Input id={`rcv-${line.id}`} aria-label={`Recibir hoy ${keyLabel(line)}`} type="number" min={0} max={remaining(line)} step={1} placeholder="0" value={field.quantity} onChange={e => change(line.id, { quantity: e.target.value })} /></div>
            <div className="rounded-md bg-muted/50 p-2"><p className="text-xs text-muted-foreground">Saldo posterior</p><p className="font-semibold tabular-nums">{Number.isInteger(qty) && qty >= 0 && qty <= remaining(line) ? remaining(line) - qty : "—"}</p></div>
          </div>
          {active && <div className="grid min-w-0 gap-3">
            <div className="grid gap-1.5"><Label>Ítem de stock {previous ? "(vinculado)" : ""}</Label><ReceiptItemPicker company={order.company_id} line={line} value={field.item} locked={Boolean(previous)} onChange={item => change(line.id, { item })} /></div>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5"><Label htmlFor={`factor-${line.id}`}>Factor: stock / compra</Label><Input id={`factor-${line.id}`} type="number" min="0.000001" step="any" disabled={Boolean(previous)} value={field.factor} onChange={e => change(line.id, { factor: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor={`cost-${line.id}`}>Neto por unidad ({line.currency})</Label><Input id={`cost-${line.id}`} type="number" min="0" step="any" value={field.cost} onChange={e => change(line.id, { cost: e.target.value })} /></div>
              {line.currency === "USD" && <div className="grid gap-1.5"><Label htmlFor={`rate-${line.id}`}>Tipo de cambio ARS/USD</Label><Input id={`rate-${line.id}`} type="number" min="0.000001" step="any" placeholder="Confirmar cotización" value={field.rate} onChange={e => change(line.id, { rate: e.target.value })} /></div>}
            </div>
            <div className="flex flex-wrap justify-between gap-2 rounded-md bg-muted/50 p-2 text-sm"><span>Ingreso: <strong>{Number.isFinite(result) ? number(result) : "—"} {field.item?.unit ?? ""}</strong></span><span>Costo neto ARS / unidad stock: <strong>{Number.isFinite(cost) && field.rate ? money(cost) : "—"}</strong></span></div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={field.confirmed} onChange={e => change(line.id, { confirmed: e.target.checked })} /> Confirmo SKU, unidad, conversión y costo neto real.</label>
          </div>}
        </article>;
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><div><p className="text-xs text-muted-foreground">Valor neto confirmado de esta recepción</p><p className="text-lg font-semibold tabular-nums">{money(total)}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { setEditing(false); setDraft({}); setReference(""); }}>Descartar carga</Button><Button disabled={!canSubmit} onClick={() => setConfirm(true)}>Revisar y confirmar</Button></div></div>
      {invalid && <p className="text-xs text-muted-foreground">Completá y confirmá todos los renglones a recibir. Verificá cantidades, factor, moneda y decimales.</p>}
    </div>}
    {order.receipt_status === "CLOSED" && <p className="rounded-md bg-muted p-3 text-sm"><strong>Saldo pendiente cerrado:</strong> {order.receipt_close_reason} · {order.receipt_closed_at ? new Date(order.receipt_closed_at).toLocaleString("es-AR") : ""}</p>}
    {history.isSuccess && history.data.receipts.length > 0 ? <div className="space-y-3"><h4 className="text-sm font-semibold">Historial de ingresos</h4>{history.data.receipts.map(receipt => <div key={receipt.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium"><CheckCircle2 className="mr-1 inline h-4 w-4 text-emerald-700" /> {receipt.reference || "Recepción sin referencia"}</p><span className="text-xs text-muted-foreground">{new Date(receipt.received_at).toLocaleString("es-AR")}</span></div><div className="divide-y">{history.data.lines.filter(line => line.receipt_id === receipt.id).map(line => <div key={line.id} className="grid gap-1 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]"><div className="min-w-0 break-words"><p className="font-medium">{line.item_name_snapshot} · {line.item_sku_snapshot}</p><p className="text-xs text-muted-foreground">{line.quantity} compra × {number(line.conversion_factor)} = {number(line.stock_quantity)} {line.stock_unit_snapshot} · {line.net_cost_per_order_unit===null?"Sin costo confirmado":`${line.currency} ${number(line.net_cost_per_order_unit)}`}{line.currency === "USD" && line.exchange_rate!==null ? ` × ${number(line.exchange_rate)} ARS/USD` : ""}</p><details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Ver identificador del movimiento</summary><p className="break-all select-all">{line.movement_id}</p></details></div><span className="tabular-nums">{line.unit_cost_ars===null?"Sin costo confirmado":`${money(line.unit_cost_ars)} / ${line.stock_unit_snapshot}`}</span></div>)}</div></div>)}</div> : history.isSuccess && !editing && !pending ? <p className="text-sm text-muted-foreground">Todavía no se registraron recepciones.</p> : null}
    {order.receipt_status === "PARTIAL" && canClose && !editing && !pending && history.isSuccess && <div className="border-t pt-3">{closeOpen ? <div className="grid gap-2"><Label htmlFor="receipt-close-reason">Motivo del cierre</Label><Input id="receipt-close-reason" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej. El proveedor no entregará el saldo" /><p className="text-xs text-muted-foreground">Se conservan los ingresos y su trazabilidad. El saldo deja de estar disponible para nuevas recepciones.</p><div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={() => setCloseOpen(false)}>Volver</Button><Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={() => closeMutation.mutate()}>Confirmar cierre del saldo</Button></div></div> : <Button variant="outline" onClick={() => setCloseOpen(true)}>Cerrar saldo pendiente</Button>}</div>}
    <ConfirmDeleteDialog open={confirm} onOpenChange={setConfirm} title="Confirmar ingreso a stock" description={`Vas a registrar ${rows.length} renglones por un valor neto de ${money(total)}. Se crean movimientos de ingreso y lotes FIFO; no se modifica la caja, cuenta corriente, precios ni factura. Esta operación conserva el historial.`} confirmLabel="Registrar ingreso" tone="neutral" waitForResult isPending={busy} onConfirm={() => submit()} />
  </section>;
}
