import { tablePreferenceScope } from "@/hooks/useScopedTablePreference";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageContainer } from "@/components/ui/page";
import { useAuth } from "@/contexts/AuthContext";
import {
  deleteSupplierPurchaseOrderDraft,
  transitionSupplierPurchaseOrder,
  updateSupplierPurchaseOrderDraft,
} from "@/features/purchase-orders/api";
import {
  purchaseOrderKeys,
  useSupplierPurchaseOrderLines,
  useSupplierPurchaseOrders,
} from "@/features/purchase-orders/hooks";
import {
  type SupplierPurchaseOrder,
} from "@/features/purchase-orders/types";
import { SupplierReturnPanel } from "@/features/purchase-orders/SupplierReturnPanel";
import { SupplierPurchaseAccountPanel } from "@/features/purchase-orders/SupplierPurchaseAccountPanel";
import { PurchaseCostPanel } from "@/features/purchase-orders/PurchaseCostPanel";
import { PurchaseIntakePanel } from "@/features/purchase-orders/PurchaseIntakePanel";
import { fetchSuppliers } from "@/features/suppliers/queries";
import { PurchaseReceiptPanel } from "@/features/purchase-orders/PurchaseReceiptPanel";
import { PurchaseOrderOutput } from "@/features/purchase-orders/PurchaseOrderOutput";
import { PrintModelButton } from "@/features/purchase-orders/PrintModelButton";
import { useToast } from "@/hooks/use-toast";
import { PurchaseOrdersWorkspace } from "@/features/purchase-orders/workspace/PurchaseOrdersWorkspace";
import { PurchaseOrderDetailWorkspace } from "@/features/purchase-orders/workspace/PurchaseOrderDetailWorkspace";

function OrderOperationLink({ title, description, onOpen }: { title: string; description: string; onOpen: () => void }) {
  return <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3"><div className="min-w-0"><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-xs text-muted-foreground">{description}</p></div><Button variant="outline" onClick={onOpen}>Abrir {title.toLocaleLowerCase("es-AR")}</Button></section>;
}

type PendingAction = { order: SupplierPurchaseOrder; action: "SENT" | "CANCELLED" | "DELETE" };

export default function PurchaseOrders() {
  const { currentCompany, user, actorUser, roles, companyPermissionCodes, isImpersonating } = useAuth();
  const hasPermission = (code: string) => companyPermissionCodes.includes(code) || roles.some(role => role === "admin" || role === "superadmin");
  const canEdit = !isImpersonating && hasPermission("suppliers.edit");
  const canReceive = canEdit && hasPermission("suppliers.view") && hasPermission("stock.edit") && hasPermission("stock.view");
  const [receiptRisk, setReceiptRisk] = useState({ dirty: false, busy: false });
  const [intakeRisk, setIntakeRisk] = useState({dirty:false,busy:false});
  const preferences = tablePreferenceScope("purchase-orders", currentCompany?.id, user?.id);
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [draftNotes, setDraftNotes] = useState("");
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [draftConflict,setDraftConflict]=useState(false);
  const draftBaseline=useRef<{id:string;notes:string;quantities:Record<string,number>}|null>(null);
  const draftCurrent=useRef({notes:draftNotes,quantities:draftQuantities});
  draftCurrent.current={notes:draftNotes,quantities:draftQuantities};
  const [confirmation, setConfirmation] = useState<PendingAction | null>(null);
  const [pendingExit, setPendingExit] = useState<(() => void) | null>(null);

  const companyId = currentCompany?.id ?? null;
  const direct = searchParams.get("intake") === "direct" && canReceive;
  const costs = searchParams.get("intake") === "costs" && hasPermission("suppliers.view") && hasPermission("stock.view");
  const payables = searchParams.get("intake") === "payables" && hasPermission("suppliers.view") && hasPermission("suppliers.account.view");
  const supplierReturns = searchParams.get("intake") === "returns" && hasPermission("suppliers.view") && hasPermission("stock.view");
  const directSupplier = searchParams.get("supplier") ?? "";
  const activeSuppliers = useQuery({queryKey:["purchase-intake-suppliers",companyId,direct?"active":"all"], enabled:Boolean(companyId&&(direct||costs||payables||supplierReturns)), queryFn:()=>fetchSuppliers({companyId:companyId!,statusFilter:direct?"active":"all",search:""})});
  const supplierForDirect = activeSuppliers.data?.find(s=>s.id===directSupplier);
  const ordersQuery = useSupplierPurchaseOrders(companyId);
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const selected = orders.find((order) => order.id === searchParams.get("order")) ?? null;
  const returnOrder = orders.find(order => order.id === searchParams.get("returnOrder"))?.id;
  const linesQuery = useSupplierPurchaseOrderLines(companyId, selected?.id);
  const lines = useMemo(() => linesQuery.data ?? [], [linesQuery.data]);
  // Frontend previews may run against a database where the additive migration is
  // not installed yet. Missing fields mean unknown, not zero received.
  const receiptSchemaAvailable = orders.every(order => order.receipt_status !== undefined);
  const receiptDetailAvailable = selected?.receipt_status !== undefined && lines.length > 0 &&
    lines.every(line => typeof line.received_quantity === "number");
  const remoteDraft=useMemo(()=>selected ? {id:selected.id,notes:selected.notes??"",quantities:Object.fromEntries(lines.map(line=>[line.id,Number(line.quantity)]))} : null,[selected,lines]);
  const latestRemoteDraft=useRef(remoteDraft);
  latestRemoteDraft.current=remoteDraft;
  const equalDraft=(a:{notes:string;quantities:Record<string,number>},b:{notes:string;quantities:Record<string,number>}) =>
    a.notes===b.notes&&Object.keys(a.quantities).length===Object.keys(b.quantities).length&&Object.entries(a.quantities).every(([id,value])=>b.quantities[id]===value);
  useEffect(() => {
    if(!remoteDraft){draftBaseline.current=null;setDraftConflict(false);setDraftNotes("");setDraftQuantities({});return;}
    if(linesQuery.isLoading||linesQuery.isError)return;
    const baseline=draftBaseline.current, current=draftCurrent.current;
    if(baseline?.id===remoteDraft.id && !equalDraft(current,baseline) && !equalDraft(current,remoteDraft)){
      setDraftConflict(!equalDraft(baseline,remoteDraft));return;
    }
    draftBaseline.current=remoteDraft;
    setDraftConflict(false);
    setDraftNotes(remoteDraft.notes);
    setDraftQuantities(remoteDraft.quantities);
  }, [remoteDraft,linesQuery.isLoading,linesQuery.isError]);
  const restoreRemoteDraft=()=>{
    const latest=latestRemoteDraft.current;
    if(!latest||linesQuery.isError||linesQuery.isLoading)return;
    draftBaseline.current=latest;setDraftNotes(latest.notes);setDraftQuantities(latest.quantities);setDraftConflict(false);
  };
  const draftIsValid = !draftConflict && !linesQuery.isError && !linesQuery.isLoading && lines.length > 0 && lines.every((line) => {
    const quantity = draftQuantities[line.id];
    return Number.isInteger(quantity) && quantity > 0;
  });
  const refreshOrder = async (orderId?: string) => {
    await queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.list(companyId) });
    if (orderId) await queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.lines(companyId, orderId) });
  };

  const actionMutation = useMutation({
    mutationFn: async ({ order, action }: PendingAction) => {
      if (!companyId) throw new Error("Necesitás una empresa activa.");
      if (action === "DELETE") return deleteSupplierPurchaseOrderDraft(companyId, order.id);
      return transitionSupplierPurchaseOrder(companyId, order.id, action);
    },
    onSuccess: async (_, variables) => {
      await refreshOrder(variables.order.id);
      if (variables.action === "DELETE") setSearchParams({});
      toast({ title: variables.action === "DELETE" ? "Borrador eliminado" : "Estado de la orden actualizado" });
      setConfirmation(null);
    },
    onError: (error: Error) => toast({ title: "No se pudo actualizar la orden", description: error.message, variant: "destructive" }),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!companyId || !selected || selected.status !== "DRAFT") {
        throw new Error("Solo se pueden editar órdenes en borrador.");
      }
      if (!draftIsValid) throw new Error("Revisá las cantidades: deben ser números enteros mayores a cero.");
      return updateSupplierPurchaseOrderDraft({
        companyId,
        orderId: selected.id,
        notes: draftNotes,
        lines: lines.map((line) => ({ lineId: line.id, quantity: draftQuantities[line.id] })),
      });
    },
    onSuccess: async (order) => {
      await refreshOrder(order.id);
      toast({ title: "Borrador actualizado" });
    },
    onError: (error: Error) => toast({ title: "No se pudo guardar el borrador", description: error.message, variant: "destructive" }),
  });

  const hasDraftChanges = Boolean(selected?.status === "DRAFT" &&
    (draftBaseline.current?.id===selected.id && !equalDraft({notes:draftNotes,quantities:draftQuantities},draftBaseline.current)));
  useNavigationRisk({ dirty: hasDraftChanges || receiptRisk.dirty || intakeRisk.dirty, busy: actionMutation.isPending || saveMutation.isPending || receiptRisk.busy || intakeRisk.busy, protectReload: true });
  const requestExit = (action: () => void) => {
    if (actionMutation.isPending || saveMutation.isPending || receiptRisk.busy || intakeRisk.busy) return;
    if (hasDraftChanges || receiptRisk.dirty || intakeRisk.dirty) setPendingExit(() => action);
    else action();
  };

  return (
    <AppLayout>
      <PageContainer className="page-shell">
        {!currentCompany ? <CompanyAccessNotice description="Necesitás una empresa activa para consultar órdenes de compra." /> : null}
        <PurchaseOrdersWorkspace
          orders={orders}
          loading={ordersQuery.isLoading}
          error={ordersQuery.isError ? `No se pudieron cargar las órdenes: ${ordersQuery.error.message}` : undefined}
          retry={() => void ordersQuery.refetch()}
          scope={preferences}
          canEdit={Boolean(companyId && canEdit)}
          canReceive={Boolean(companyId && canReceive)}
          receiptSchemaAvailable={receiptSchemaAvailable}
          selectedOrderId={selected?.id}
          actionsBusy={actionMutation.isPending}
          onOpen={order => requestExit(() => setSearchParams({ order: order.id }))}
          onAction={(order, action) => requestExit(() => setConfirmation({ order, action }))}
          onNew={() => requestExit(() => navigate("/purchase-orders/new"))}
          onDirect={() => requestExit(() => setSearchParams({ intake: "direct" }))}
          onCatalog={() => requestExit(() => navigate("/suppliers"))}
          onCompare={() => requestExit(() => navigate("/suppliers?view=comparison"))}
          operations={hasPermission("suppliers.view") && (hasPermission("stock.view") || hasPermission("suppliers.account.view")) ? <>
            {hasPermission("suppliers.view") && hasPermission("stock.view") && <Button variant="outline" onClick={() => requestExit(() => setSearchParams({ intake: "costs" }))}>Facturas y costos</Button>}
            {hasPermission("suppliers.view") && hasPermission("suppliers.account.view") && <Button variant="outline" onClick={() => requestExit(() => setSearchParams({ intake: "payables" }))}>Cuenta de proveedor</Button>}
            {hasPermission("suppliers.view") && hasPermission("stock.view") && <Button variant="outline" onClick={() => requestExit(() => setSearchParams({ intake: "returns" }))}>Devoluciones a proveedor</Button>}
          </> : undefined}
          templates={<PrintModelButton key={companyId}/>}
        />
      </PageContainer>

      <EntityDialog
        open={Boolean(selected)}
        onOpenChange={(open) => { if (!open) requestExit(() => setSearchParams({})); }}
        mobileFullScreen
        busy={saveMutation.isPending || receiptRisk.busy || intakeRisk.busy}
        contentClassName="sm:max-w-[960px]"
        bodyClassName="min-w-0 overflow-x-hidden"
        title={selected ? `Orden de compra #${selected.order_number}` : "Orden de compra"}
        description={selected?.supplier_name_snapshot}
        footer={<><Button variant="outline" disabled={saveMutation.isPending || receiptRisk.busy || intakeRisk.busy} onClick={() => requestExit(() => setSearchParams({}))}>{selected?.status === "DRAFT" ? "Cancelar" : "Cerrar"}</Button>{canEdit && selected?.status === "DRAFT" && <Button disabled={!draftIsValid || saveMutation.isPending || linesQuery.isLoading || linesQuery.isError} onClick={() => saveMutation.mutate()}>{saveMutation.isPending ? "Guardando…" : "Guardar cambios"}</Button>}</>}
      >
        {selected ? <PurchaseOrderDetailWorkspace
          key={`${selected.company_id}:${selected.id}`}
          order={selected} lines={lines} linesLoading={linesQuery.isLoading}
          linesError={linesQuery.isError ? `No se pudieron cargar los productos: ${linesQuery.error.message}` : undefined}
          retry={() => void linesQuery.refetch()} canEdit={canEdit}
          busy={saveMutation.isPending || receiptRisk.busy || intakeRisk.busy}
          draftDirty={hasDraftChanges} draftQuantities={draftQuantities}
          onQuantityChange={(lineId, quantity) => setDraftQuantities(current => ({ ...current, [lineId]: quantity }))}
          onSupplier={hasPermission("suppliers.view") ? () => requestExit(() => navigate(`/suppliers?supplier=${selected.supplier_id}`)) : undefined}
          onCompare={hasPermission("suppliers.view") ? () => requestExit(() => navigate("/suppliers?view=comparison")) : undefined}
          output={<><PurchaseOrderOutput key={`${selected.company_id}:${selected.id}:${selected.updated_at}`} order={selected} lines={lines} loading={linesQuery.isLoading || Boolean(linesQuery.error) || hasDraftChanges} />{canEdit && selected.status === "DRAFT" && !selected.source_catalog_version_id && <Button variant="outline" disabled={saveMutation.isPending} onClick={() => requestExit(() => navigate(`/purchase-orders/${selected.id}/edit`))}>Editar orden completa</Button>}</>}
          notes={selected.status === "DRAFT" ? <>{draftConflict&&<div role="alert" className="mb-2 rounded-md border border-warning/30 p-3 text-sm">La orden cambió en el servidor mientras editabas. Conservamos tus cambios, pero no se pueden guardar sobre una versión diferente.<Button variant="outline" className="mt-2" onClick={()=>setPendingExit(()=>restoreRemoteDraft)}>Descartar cambios y cargar versión actual</Button></div>}<Input aria-label="Notas de la orden" value={draftNotes} disabled={!canEdit || saveMutation.isPending || linesQuery.isLoading || linesQuery.isError} placeholder="Notas de la orden" onChange={event => setDraftNotes(event.target.value)}/></> : selected.notes ? <div className="rounded-md bg-muted/50 p-3 text-sm"><p className="text-xs text-muted-foreground">Notas de la orden</p><p className="break-words">{selected.notes}</p></div> : undefined}
          intake={selected.status === "SENT" && !linesQuery.isError && !linesQuery.isLoading && receiptDetailAvailable && hasPermission("stock.view") && companyId ? <PurchaseIntakePanel key={`intake:${companyId}:${selected.id}`} companyId={companyId} supplierId={selected.supplier_id} orderId={selected.id} orderLines={lines} canEdit={canReceive && (selected.receipt_status === "NONE" || selected.receipt_status === "PARTIAL")} onReceived={() => void refreshOrder(selected.id)} onRisk={setIntakeRisk}/> : undefined}
          receipts={selected.status === "SENT" && !linesQuery.isError && !linesQuery.isLoading ? receiptDetailAvailable && user && actorUser ? <PurchaseReceiptPanel key={`${selected.company_id}:${actorUser.id}:${user.id}:${selected.id}`} order={selected} lines={lines} actorId={actorUser.id} userId={user.id} canReceive={canReceive} canClose={canEdit} onRisk={setReceiptRisk}/> : !receiptDetailAvailable ? <p role="status" className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">No hay datos de recepción vinculada disponibles. No se informan cantidades recibidas ni se permite registrar ingresos hasta que esté habilitado el esquema.</p> : undefined : undefined}
          costs={hasPermission("suppliers.view") && hasPermission("stock.view") ? <OrderOperationLink title="Facturas y costos" description="Conciliá los comprobantes reales del proveedor con sus recepciones; no se registra stock otra vez." onOpen={() => requestExit(() => setSearchParams({ intake: "costs", supplier: selected.supplier_id, returnOrder: selected.id }))}/> : undefined}
          payables={hasPermission("suppliers.view") && hasPermission("suppliers.account.view") ? <OrderOperationLink title="Cuenta de proveedor" description="Consultá los saldos del proveedor por factura y moneda, no el importe de esta orden." onOpen={() => requestExit(() => setSearchParams({ intake: "payables", supplier: selected.supplier_id, returnOrder: selected.id }))}/> : undefined}
          returns={hasPermission("suppliers.view") && hasPermission("stock.view") ? <OrderOperationLink title="Devoluciones a proveedor" description="Gestioná las devoluciones por partida de stock y su nota comercial." onOpen={() => requestExit(() => setSearchParams({ intake: "returns", supplier: selected.supplier_id, returnOrder: selected.id }))}/> : undefined}
        /> : null}
      </EntityDialog>
      <EntityDialog open={direct||costs||payables||supplierReturns} onOpenChange={open=>{if(!open)requestExit(()=>setSearchParams(returnOrder?{order:returnOrder}:{}));}} mobileFullScreen busy={intakeRisk.busy} contentClassName="sm:max-w-[980px]" title={supplierReturns?"Devoluciones a proveedor":payables?"Cuenta de proveedor":costs?"Facturas y costos":"Compra directa"} description={supplierReturns?"Gestioná salidas físicas por partida y vinculá las notas comerciales por separado.":payables?"Consultá facturas, gastos externos y registrá pagos que ya ocurrieron.":costs?"Conciliá una factura con recepciones y gastos reales, sin ingresar mercadería otra vez.":"Ingresá productos desde un comprobante, incluso si no existe una orden."} footer={<Button variant="outline" disabled={intakeRisk.busy} onClick={()=>requestExit(()=>setSearchParams(returnOrder?{order:returnOrder}:{}))}>{returnOrder?"Volver a la orden":"Cerrar"}</Button>}>
        <div className="space-y-3">
          <div className="space-y-1"><label htmlFor="direct-supplier" className="text-sm font-medium">Proveedor</label><Select value={directSupplier||undefined} disabled={intakeRisk.busy||intakeRisk.dirty||activeSuppliers.isLoading||activeSuppliers.isError} onValueChange={id=>setSearchParams({intake:supplierReturns?"returns":payables?"payables":costs?"costs":"direct",supplier:id,...(returnOrder?{returnOrder}:{})})}><SelectTrigger id="direct-supplier"><SelectValue placeholder={direct?"Seleccioná un proveedor activo":"Seleccioná un proveedor"}/></SelectTrigger><SelectContent>{activeSuppliers.data?.map(s=><SelectItem key={s.id} value={s.id}>{s.name}{s.is_active?"":" (inactivo)"}</SelectItem>)}</SelectContent></Select></div>
          {activeSuppliers.isError&&<div role="alert" className="text-sm">No se pudieron cargar los proveedores. <Button variant="outline" onClick={()=>void activeSuppliers.refetch()}>Reintentar</Button></div>}
          {!activeSuppliers.isLoading&&!activeSuppliers.isError&&!activeSuppliers.data?.length&&<p className="text-sm text-muted-foreground">{direct?"Primero registrá un proveedor activo.":"No hay proveedores registrados."}</p>}
          {companyId&&supplierForDirect&&supplierReturns&&user&&<SupplierReturnPanel key={`returns:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={canReceive} canCredit={hasPermission("suppliers.account.view")&&hasPermission("suppliers.account.edit")&&!isImpersonating} onRisk={setIntakeRisk}/>}
          {companyId&&supplierForDirect&&payables&&user&&<SupplierPurchaseAccountPanel key={`payables:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={!isImpersonating&&hasPermission("suppliers.account.edit")} canCash={hasPermission("cash.view")&&hasPermission("cash.create")} canLinkCash={hasPermission("cash.view")&&hasPermission("cash.edit")} onRisk={setIntakeRisk}/>}
          {costs&&supplierForDirect&&!supplierForDirect.is_active&&<p role="status" className="text-sm text-muted-foreground">Proveedor inactivo. Podés consultar sus facturas y costos históricos; para conciliar nuevos comprobantes, reactivá el proveedor.</p>}
          {companyId&&supplierForDirect&&costs&&user&&<PurchaseCostPanel key={`costs:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={canReceive&&supplierForDirect.is_active} canPrice={canReceive&&supplierForDirect.is_active&&hasPermission("price_lists.edit")} onRisk={setIntakeRisk}/>}
          {companyId&&supplierForDirect&&direct&&<PurchaseIntakePanel key={`direct:${companyId}:${supplierForDirect.id}`} companyId={companyId} supplierId={supplierForDirect.id} orderId={null} canEdit={canReceive} onRisk={setIntakeRisk} startOpen/>}
        </div>
      </EntityDialog>
      <UnsavedChangesDialog open={pendingExit !== null} onOpenChange={open => { if (!open) setPendingExit(null); }} onDiscard={() => { const action = pendingExit; setPendingExit(null); action?.(); }} />

      <ConfirmDeleteDialog
        open={Boolean(confirmation)}
        onOpenChange={(open) => { if (!open) setConfirmation(null); }}
        title={confirmation?.action === "DELETE" ? "Eliminar borrador" : confirmation?.action === "SENT" ? "Marcar orden como enviada" : "Cancelar orden"}
        description={confirmation ? `Orden #${confirmation.order.order_number}. ${confirmation.action === "SENT" ? "Solo registra el envío; no envía mensajes ni modifica stock. Los ingresos se registran por separado." : confirmation.action === "DELETE" ? "Se eliminará el borrador sin movimientos de stock." : "Se cancelará únicamente si no registra ingresos; se conserva su historial."}` : ""}
        confirmLabel={confirmation?.action === "DELETE" ? "Eliminar" : "Confirmar"}
        waitForResult
        tone={confirmation?.action === "DELETE" ? "danger" : "neutral"}
        isPending={actionMutation.isPending}
        onConfirm={() => { if (confirmation) actionMutation.mutate(confirmation); }}
      />
    </AppLayout>
  );
}
