import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataState } from "@/components/common/DataState";
import { CategoryBadge, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { RowActions, RowActionButton } from "@/components/common/RowActions";
import { useCreateSupplierPurchaseOrder } from "@/features/purchase-orders/hooks";
import type { SupplierPurchaseOrder } from "@/features/purchase-orders/types";
import { useSupplierBnaRate } from "../hooks/useSupplierBnaRate";
import { fetchSupplierPricing } from "../queries";
import { cartTotals, supplierCartGroups, supplierMoney, validQuantity, type CartEntry } from "../cart";

export function SupplierCartWorkspace({ companyId, entries, onBusy, onUpdate, onRemove, onCreated, blockedSupplierIds, onStartWrite, onViewOrder }: {
  companyId: string; entries: CartEntry[]; onBusy: (busy: boolean) => void;
  onUpdate: (id: string, quantity: number) => void; onRemove: (id: string) => void;
  onCreated: (supplierId: string) => void;
  blockedSupplierIds: string[]; onStartWrite: (supplierId: string) => boolean; onViewOrder: (orderId?: string) => void;
}) {
  const exchange = useSupplierBnaRate(companyId);
  const groups = supplierCartGroups(entries);
  const [active, setActive] = useState<string | null>(null);
  const [created, setCreated] = useState<SupplierPurchaseOrder[]>([]);
  // The session keeps one request in flight; no double-click/parallel drafts.
  const lock = useRef(false);
  return <div className="space-y-4">
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div><p className="font-semibold">Dólar BNA vendedor</p><p className="text-xs text-muted-foreground">{exchange.data ? `${supplierMoney(exchange.data.rate, "ARS")} · ${exchange.data.rateDate}` : "Referencia opcional, no modifica el precio original."}</p>
      {exchange.isError && <p className="text-xs text-destructive" role="alert">No disponible. Podés seguir trabajando con moneda original.</p>}</div>
      <Button variant="outline" size="sm" disabled={exchange.isFetching} onClick={() => void exchange.refetch()}>{exchange.isFetching ? "Consultando…" : "Consultar BNA"}</Button>
    </section>
    {created.map(order => <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" role="status"><span><StatusBadge tone="success">Borrador creado</StatusBadge> #{order.order_number} · {order.supplier_name_snapshot}</span><Button variant="outline" size="sm" onClick={()=>onViewOrder(order.id)}>Ver orden</Button></div>)}
    <p className="text-sm text-muted-foreground">Los precios y las cantidades se conservan durante la navegación. El carrito dura en esta pestaña, incluso al recargar. Cambiar de empresa o cerrar sesión lo descarta. Las órdenes se guardan por proveedor sin emitir ni mover stock.</p>
    {!entries.length ? <DataState variant="empty" title="Carrito vacío" description="Agregá productos desde el catálogo de un proveedor o la comparación de listas." /> : groups.map(group => <CartGroup key={group[0].supplierId} companyId={companyId} entries={group} active={active} ambiguous={blockedSupplierIds.includes(group[0].supplierId)} onStartWrite={()=>onStartWrite(group[0].supplierId)} onViewOrder={onViewOrder} onUpdate={onUpdate} onRemove={onRemove}
      begin={() => { if (lock.current) return false; lock.current = true; setActive(group[0].supplierId); onBusy(true); return true; }}
      finish={() => { lock.current = false; setActive(null); onBusy(false); }}
      onCreated={order => { setCreated(prev => [...prev, order]); onCreated(group[0].supplierId); }} />)}
  </div>;
}

function CartGroup({ companyId, entries, active, onUpdate, onRemove, begin, finish, onCreated, ambiguous, onStartWrite, onViewOrder }: {
  companyId: string; entries: CartEntry[]; active: string | null; onUpdate: (id: string, quantity: number) => void; onRemove: (id: string) => void;
  ambiguous: boolean; onStartWrite: () => boolean; onViewOrder: () => void;
  begin: () => boolean; finish: () => void; onCreated: (order: SupplierPurchaseOrder) => void;
}) {
  const first = entries[0];
  const rates = useQuery({ queryKey: ["supplier-cart-pricing", companyId, first.supplierId], queryFn: () => fetchSupplierPricing(companyId, first.supplierId), staleTime: 0 });
  const totals = rates.data?.is_active ? cartTotals(entries, rates.data) : null;
  const [confirm, setConfirm] = useState(false);
  const [notes, setNotes] = useState("");
  const [pricingChanged, setPricingChanged] = useState(false);
  const [storageError,setStorageError] = useState(false);
  const mutation = useCreateSupplierPurchaseOrder();
  const submit = async () => {
    if (!totals || active || ambiguous || entries.length > 5000 || !begin()) return;
    try {
      // Configuration is refreshed immediately before draft creation.
      const refreshed = await rates.refetch();
      const nextTotals = refreshed.data?.is_active && !refreshed.error ? cartTotals(entries, refreshed.data) : null;
      if (!nextTotals || JSON.stringify(nextTotals) !== JSON.stringify(totals)) {
        setPricingChanged(true); setConfirm(false);
        return;
      }
      // Persist the guard before a non-idempotent RPC, including refresh while it is in flight.
      if (!onStartWrite()) {setStorageError(true);setConfirm(false);return;}
      const order = await mutation.mutateAsync({ companyId, supplierId: first.supplierId, catalogVersionId: first.versionId, lines: entries.map(row => ({ catalogLineId: row.id, quantity: row.quantity })), notes: notes.trim() || null });
      setConfirm(false); onCreated(order);
    } catch {
      // Non-idempotent legacy RPC: a lost response can conceal a committed draft.
      setConfirm(false);
    } finally { finish(); }
  };
  const disabled = Boolean(active);
  return <section className="space-y-3 rounded-lg border bg-card p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{first.supplierName}</h3><span className="text-sm text-muted-foreground">{entries.length} {entries.length===1 ? "producto" : "productos"}</span></div>
    {rates.isError ? <DataState variant="error" title="No se pudo consultar IVA y flete" actionLabel="Reintentar" onAction={() => void rates.refetch()} /> : rates.isLoading ? <DataState variant="loading" title="Consultando proveedor" /> : !rates.data?.is_active ? <p role="alert" className="text-sm text-destructive">El proveedor está inactivo o no está disponible.</p> : null}
    <DataTable tableId="supplier-global-cart" pattern="editor" mobile={{primary:"product",labels:{price:"Precio de lista",quantity:"Cantidad"}}} density="compact" emptyMessage="No hay productos en el carrito." getRowId={row => row.id} data={entries} columns={[
      { id: "product", header: "Producto / lista", cell: ({row}) => <PrimaryCell title={row.original.description} metadata={row.original.listName} /> },
      { id: "price", header: "Precio de lista", cell: ({row}) => <div className="space-y-1"><MoneyCell value={supplierMoney(row.original.cost,row.original.currency)} format="plain" /><CategoryBadge>{row.original.taxTreatment === "INCLUDED" ? "IVA incluido" : row.original.taxTreatment === "EXCLUDED" ? "Más IVA" : "IVA no informado"}</CategoryBadge></div> },
      { id: "quantity", header: "Cantidad", cell: ({row}) => <Input className="w-24" type="number" min={1} step={1} value={row.original.quantity} disabled={disabled || ambiguous} aria-label={`Cantidad de ${row.original.description}`} onChange={event => { const number = Number(event.target.value); if (validQuantity(number)) onUpdate(row.original.id, number); }} /> },
      { id: "actions", header: "Acciones", cell: ({row}) => <RowActions><RowActionButton label="Quitar producto" tone="danger" disabled={disabled} onClick={() => onRemove(row.original.id)}><Trash2 className="h-4 w-4"/></RowActionButton></RowActions> },
    ]}/>
    {totals ? <div className="grid gap-2 sm:grid-cols-2">{Object.entries(totals).map(([currency, amounts]) => <dl key={currency} className="space-y-1 rounded-md border p-3 text-sm tabular-nums">
      <div className="flex justify-between"><dt>Neto</dt><dd>{supplierMoney(amounts.net, currency)}</dd></div>
      <div className="flex justify-between"><dt>IVA {rates.data!.vat_rate}%</dt><dd>{supplierMoney(amounts.vat, currency)}</dd></div>
      <div className="flex justify-between"><dt>Flete {rates.data!.freight_rate}%</dt><dd>{supplierMoney(amounts.freight, currency)}</dd></div>
      <div className="flex justify-between border-t pt-2 font-semibold"><dt>Estimado total</dt><dd>{supplierMoney(amounts.total,currency)}</dd></div>
    </dl>)}</div> : <p className="text-sm text-muted-foreground">Para calcular y generar el borrador, revisá que todos los productos tengan moneda, precio e IVA informados y el proveedor tenga configuración válida.</p>}
    <div><Label htmlFor={`cart-notes-${first.supplierId}`}>Observaciones</Label><Input id={`cart-notes-${first.supplierId}`} value={notes} onChange={event => setNotes(event.target.value)} disabled={disabled || ambiguous} /></div>
    {storageError && <p role="alert" className="text-sm text-destructive">El navegador no permite guardar la protección de esta operación. No se envió la orden.</p>}
    {pricingChanged && <p role="alert" className="text-sm text-muted-foreground">La configuración cambió o no se pudo verificar. Revisá los totales antes de confirmar de nuevo.</p>}
    {ambiguous && !disabled && <div role="alert" className="rounded-lg border border-destructive p-3 text-sm"><p>No se pudo confirmar la creación. Revisá las órdenes antes de reintentar: la respuesta pudo perderse.</p><Button variant="link" onClick={onViewOrder}>Ver órdenes</Button></div>}
    <Button type="button" disabled={!totals || disabled || rates.isFetching || rates.isError || ambiguous || entries.length > 5000} onClick={() => {setPricingChanged(false);setConfirm(true);}}>Crear borrador para {first.supplierName}</Button>
    <AlertDialog open={confirm} onOpenChange={value => {if (!disabled) setConfirm(value);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Crear borrador de compra</AlertDialogTitle><AlertDialogDescription>{entries.length} productos de {first.supplierName}. El servidor valida las líneas y guarda el neto, moneda, IVA y flete; no confirma el pedido ni mueve stock.</AlertDialogDescription></AlertDialogHeader>{totals && <dl className="space-y-2 rounded-md border p-3 text-sm">{Object.entries(totals).map(([currency,amount])=><div key={currency}><dt className="font-semibold">{currency} · Total estimado {supplierMoney(amount.total,currency)}</dt><dd className="text-xs text-muted-foreground">Neto {supplierMoney(amount.net,currency)} · IVA {supplierMoney(amount.vat,currency)} · Flete {supplierMoney(amount.freight,currency)}</dd></div>)}</dl>}<AlertDialogFooter><AlertDialogCancel disabled={disabled}>Cancelar</AlertDialogCancel><Button onClick={() => void submit()} disabled={disabled || ambiguous}>{disabled ? "Guardando…" : "Confirmar borrador"}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}
