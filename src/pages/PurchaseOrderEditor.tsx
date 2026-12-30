import { useEffect, useRef, useState } from "react";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { Trash2 } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/AppLayout";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { ItemSupplierSelect } from "@/features/items/components/ItemSupplierSelect";
import { ManualPurchaseOrderError, saveManualPurchaseOrder, type ManualPurchaseOrderInput } from "@/features/purchase-orders/api";
import { purchaseOrderKeys, useSupplierPurchaseOrders, useSupplierPurchaseOrderLines } from "@/features/purchase-orders/hooks";
import { useToast } from "@/hooks/use-toast";
import { manualOrderPendingKey, persistManualOrderPending, readManualOrderPending } from "@/features/purchase-orders/manual-pending";

import { PurchaseOrderCollectorSelect } from "@/features/purchase-orders/PurchaseOrderCollectorSelect";

type Line = ManualPurchaseOrderInput["lines"][number] & { key: string };
const newLine = (): Line => ({ key: crypto.randomUUID(), description: "", code: "", quantity: 1, unit_cost: 0, currency: "ARS" });
const fields = [["date", "Fecha", "date"], ["address", "Domicilio del proveedor", "text"], ["condition", "Condición de compra", "text"], ["collected_by", "Retira", "text"], ["reference", "Referencia", "text"], ["authorized_by", "Autorizado por", "text"], ["prepared_by", "Preparado por", "text"], ["notes", "Observaciones", "text"]] as const;

export default function PurchaseOrderEditor() {
  const { currentCompany, actorUser, user } = useAuth();
  const { orderId } = useParams();
  return <AppLayout><PageContainer>{currentCompany && actorUser && user ? <Editor key={`${currentCompany.id}:${actorUser.id}:${user.id}:${orderId ?? "new"}`} companyId={currentCompany.id} orderId={orderId} actorId={actorUser.id} userId={user.id} /> : <p>Seleccioná una empresa activa para cargar una orden.</p>}</PageContainer></AppLayout>;
}

function Editor({ companyId, orderId, actorId, userId }: { companyId: string; orderId?: string; actorId: string; userId: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { roles, companyPermissionCodes, isImpersonating } = useAuth();
  const canEdit = !isImpersonating && (roles.includes("admin") || roles.includes("superadmin") || companyPermissionCodes.includes("suppliers.edit"));
  const orders = useSupplierPurchaseOrders(orderId ? companyId : null);
  const source = orders.data?.find(order => order.id === orderId);
  const sourceLines = useSupplierPurchaseOrderLines(companyId, orderId);
  const scope = manualOrderPendingKey(companyId, actorId, userId, orderId ?? null);
  const [recovery, setRecovery] = useState(() => {
    try { return { pending: readManualOrderPending(scope, companyId, orderId ?? null), error: "" }; }
    catch (error) { return { pending: null, error: error instanceof Error ? error.message : "No se pudo recuperar la operación." }; }
  });
  const pending = recovery.pending;
  const [supplierId, setSupplierId] = useState(pending?.supplierId ?? "");
  const [form, setForm] = useState<Record<string, string>>(pending?.form ?? { date: new Date().toLocaleDateString("en-CA") });
  const [lines, setLines] = useState<Line[]>(() => pending?.lines.map(line=>({...line,key:crypto.randomUUID()})) ?? [newLine()]);
  const initialized = useRef(Boolean(pending));
  const initialForm = useRef(JSON.stringify({ supplierId, form, lines }));
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveError,setSaveError]=useState("");
  const dirty = initialForm.current !== JSON.stringify({ supplierId, form, lines });
  const sending=useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!source || !sourceLines.data || initialized.current) return;
    initialized.current = true;
    setSupplierId(source.supplier_id);
    const nextForm = { ...source.form_data, notes: source.notes ?? "" };
    const nextLines = sourceLines.data.map(line => ({ key: line.id, description: line.product_name_snapshot, code: line.supplier_code_snapshot ?? "", quantity: Number(line.quantity), unit_cost: Number(line.unit_cost), currency: line.currency }));
    initialForm.current = JSON.stringify({ supplierId: source.supplier_id, form: nextForm, lines: nextLines });
    setForm(nextForm);
    setLines(nextLines);
  }, [source, sourceLines.data]);
  const save = useMutation({
    mutationFn: ({input}: {input:ManualPurchaseOrderInput; retry:boolean}) => saveManualPurchaseOrder(input),
    onSuccess: async order => {
      await queryClient.invalidateQueries({ queryKey: ["supplier-purchase-orders", companyId] });
      await queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.lines(companyId, order.id) });
      if (!mounted.current) return;
      try { sessionStorage.removeItem(scope); } catch {
        setSaveError("La orden se guardó, pero no se pudo limpiar la recuperación. Revisá el historial antes de generar otra.");
        return;
      }
      setRecovery({pending:null,error:""});
      toast({ title: "Orden guardada", description: `Número ${order.order_number}. Ya podés imprimirla o descargar el PDF.` });
      navigate(`/purchase-orders?order=${order.id}`);
    },
    onError: (error: Error,variables) => {
      if (!mounted.current) return;
      if (!variables.retry && error instanceof ManualPurchaseOrderError && error.definiteRejection) {
        try { sessionStorage.removeItem(scope); setRecovery({pending:null,error:""}); }
        catch { setRecovery({pending:variables.input,error:"No se pudo limpiar la operación anterior. Revisá las órdenes."}); }
        setSaveError(error.message);
      } else setSaveError("No se pudo confirmar el guardado. Reintentá exactamente la misma operación antes de crear otra.");
      toast({title:"No se pudo confirmar la orden",description:error.message,variant:"destructive"});
    },
    onSettled:()=>{sending.current=false;},
  });
  function submit(){
    if(!canEdit || recovery.error || save.isPending || sending.current) return;
    setSaveError("");
    if(pending){sending.current=true;save.mutate({input:pending,retry:true});return;}
    if(!valid) return;
    const input:ManualPurchaseOrderInput={companyId,orderId:orderId??null,requestId:crypto.randomUUID(),supplierId,form:{...form},lines:lines.map(({description,code,quantity,unit_cost,currency})=>({description,code,quantity,unit_cost,currency}))};
    try { persistManualOrderPending(scope,input);setRecovery({pending:input,error:""}); }
    catch(error){setSaveError(error instanceof Error?error.message:"No se pudo conservar el guardado.");return;}
    sending.current=true;
    save.mutate({input,retry:false});
  }
  useNavigationRisk({ dirty: dirty || Boolean(pending), busy: save.isPending, protectReload: true });
  if (!pending && orderId && (orders.isLoading || sourceLines.isLoading)) return <p role="status">Cargando orden...</p>;
  if (!pending && orderId && (orders.error || sourceLines.error)) return <div role="alert"><p>No se pudo cargar la orden. Volvé a intentar.</p><Button onClick={() => { void orders.refetch(); void sourceLines.refetch(); }}>Reintentar</Button></div>;
  if (!pending && orderId && (!source || source.status !== "DRAFT" || source.source_catalog_version_id)) return <p role="alert">Esta orden no se puede editar desde la carga manual.</p>;
  const valid = supplierId && form.date && lines.length > 0 && lines.every(line => line.description.trim() && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 1000000 && Number.isFinite(line.unit_cost) && line.unit_cost >= 0.01 && line.unit_cost <= 1_000_000_000);
  const updateLine = (key: string, patch: Partial<Line>) => setLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line));
  const totals = lines.reduce<Record<string, number>>((summary, line) => {
    summary[line.currency] = (summary[line.currency] ?? 0) + (Number.isFinite(line.quantity * line.unit_cost) ? line.quantity * line.unit_cost : 0);
    return summary;
  }, {});
  return <><form className="space-y-6" onSubmit={event => { event.preventDefault(); submit(); }}>
    <PageHeader eyebrow="Compras" title={source ? `Editar orden #${source.order_number}` : "Nueva orden de compra"} description="Guardá el borrador antes de imprimir o compartir. Esta orden no modifica stock, caja ni cuenta corriente." actions={<Button type="submit" disabled={(!pending&&!valid) || !canEdit || save.isPending || Boolean(recovery.error)}>{save.isPending ? "Guardando..." : pending ? "Reintentar misma orden" : "Guardar borrador"}</Button>} />
    {pending&&<p role="status" className="rounded-md border border-warning/40 bg-muted/40 p-3 text-sm">Confirmación pendiente. Los datos están bloqueados para que el reintento recupere exactamente la misma orden, incluso tras F5.</p>}{!canEdit && <p role="alert">Necesitás permiso para editar proveedores para cargar órdenes.</p>}
    <fieldset disabled={save.isPending || !canEdit || Boolean(pending) || Boolean(recovery.error)} className="space-y-6">
      <Card><CardContent className="grid gap-4 pt-6 md:grid-cols-2"><div className="space-y-2"><Label htmlFor="po-supplier">Proveedor registrado *</Label><ItemSupplierSelect inputId="po-supplier" inputLabel="Proveedor registrado" companyId={companyId} value={supplierId} onChange={(id, _name, address) => { setSupplierId(id); setForm(current => ({ ...current, address })); }} /></div>{fields.map(([key, label, type]) => <div key={key} className="space-y-2"><Label htmlFor={`po-${key}`}>{label}</Label>{key === "collected_by" ? <PurchaseOrderCollectorSelect companyId={companyId} value={form.collected_by ?? ""} onChange={name => setForm(current => ({ ...current, collected_by: name }))} /> : <Input id={`po-${key}`} type={type} required={key === "date"} maxLength={key === "notes" ? 240 : 120} value={form[key] ?? ""} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />}</div>)}</CardContent></Card>
      <div data-table-id="purchase-order-editor-lines" data-table-pattern="editor" data-table-layout="editable-grid" className="space-y-3"><h2 className="text-lg font-semibold">Productos solicitados</h2>{lines.map((line, index) => <div key={line.key} role="group" aria-label={`Producto ${index + 1}`} className="stock-table-card grid grid-cols-2 items-end gap-2 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto]">
        <div className="col-span-2 min-w-0 space-y-1 lg:col-span-1"><Label htmlFor={`description-${line.key}`}>Descripción {index + 1}</Label><Input id={`description-${line.key}`} required maxLength={240} value={line.description} onChange={event => updateLine(line.key, { description: event.target.value })} /></div>
        <div className="min-w-0 space-y-1"><Label htmlFor={`code-${line.key}`}>Código del proveedor</Label><Input id={`code-${line.key}`} maxLength={100} value={line.code} onChange={event => updateLine(line.key, { code: event.target.value })} /></div>
        <div className="min-w-0 space-y-1"><Label htmlFor={`qty-${line.key}`}>Cantidad</Label><Input id={`qty-${line.key}`} type="number" min={1} max={1000000} step={1} required value={line.quantity} onChange={event => updateLine(line.key, { quantity: Number(event.target.value) })} /></div>
        <div className="min-w-0 space-y-1"><Label htmlFor={`cost-${line.key}`}>Costo unitario</Label><Input id={`cost-${line.key}`} type="number" min={0.01} max={1000000000} step={0.01} required value={line.unit_cost} onChange={event => updateLine(line.key, { unit_cost: Number(event.target.value) })} /></div>
        <div className="min-w-0 space-y-1"><Label htmlFor={`currency-${line.key}`}>Moneda</Label><select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm md:h-10" id={`currency-${line.key}`} value={line.currency} onChange={event => updateLine(line.key, { currency: event.target.value as Line["currency"] })}><option value="ARS">ARS</option><option value="USD">USD</option></select></div>
        <Button type="button" variant="ghost" size="icon" className="h-11 w-11 md:h-9 md:w-9 text-destructive" aria-label={`Quitar producto ${index + 1}`} title={`Quitar producto ${index + 1}`} onClick={() => setLines(current => current.filter(item => item.key !== line.key))}><Trash2 aria-hidden="true" /></Button>
      </div>)}<Button type="button" variant="outline" disabled={lines.length >= 200} onClick={() => setLines(current => [...current, newLine()])}>Agregar producto</Button></div>
    </fieldset>
    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-background py-4">
      <div className="space-y-1" aria-label="Totales de la orden">{Object.entries(totals).map(([currency, total]) => <p key={currency} className="font-medium tabular-nums">{currency} {total.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>)}</div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={(!pending&&!valid) || !canEdit || save.isPending || Boolean(recovery.error)}>{pending?"Reintentar misma orden":"Guardar borrador"}</Button><Button type="button" variant="outline" disabled={save.isPending} onClick={() => { if (pending || recovery.error) navigate("/purchase-orders"); else if (dirty) setConfirmDiscard(true); else navigate("/purchase-orders"); }}>{pending?"Ver listado y conservar reintento":"Volver al listado"}</Button></div>
    </div>
    {(saveError||recovery.error)&&<p role="alert" className="text-sm text-destructive">{saveError||recovery.error}</p>}
  </form><ConfirmDeleteDialog open={confirmDiscard} onOpenChange={setConfirmDiscard} title="¿Descartar cambios?" description="Los datos y productos modificados de esta orden no se guardaron." confirmLabel="Descartar y volver" cancelLabel="Seguir editando" onConfirm={() => navigate("/purchase-orders")} /></>;
}
