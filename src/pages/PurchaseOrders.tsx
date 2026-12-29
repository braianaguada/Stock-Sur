import { orderAmountBreakdown } from "@/features/purchase-orders/amounts";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Send, ShoppingCart, Trash2, XCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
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
  purchaseOrderActions,
  type SupplierPurchaseOrder,
  type SupplierPurchaseOrderLine,
} from "@/features/purchase-orders/types";
import { SupplierReturnPanel } from "@/features/purchase-orders/SupplierReturnPanel";
import { SupplierPurchaseAccountPanel } from "@/features/purchase-orders/SupplierPurchaseAccountPanel";
import { PurchaseCostPanel } from "@/features/purchase-orders/PurchaseCostPanel";
import { PurchaseIntakePanel } from "@/features/purchase-orders/PurchaseIntakePanel";
import { fetchSuppliers } from "@/features/suppliers/queries";
import { PurchaseReceiptPanel } from "@/features/purchase-orders/PurchaseReceiptPanel";
import { displayStatus, orderStatusTone, ORDER_DISPLAY_LABELS, remaining, type OrderDisplayStatus } from "@/features/purchase-orders/receipts";
import { PurchaseOrderOutput } from "@/features/purchase-orders/PurchaseOrderOutput";
import { PrintModelButton } from "@/features/purchase-orders/PrintModelButton";
import { useToast } from "@/hooks/use-toast";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";

const money = (currency: string, value: number) =>
  `${currency} ${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
  const [search, setSearch] = useState("");
  const [dates, setDates] = useState({ from: "", to: "" });
  const [status, setStatus] = useScopedTablePreference<OrderDisplayStatus | "ALL">(preferences, "status", "ALL", isOneOf(["ALL", "DRAFT", "SENT", "CANCELLED", "PARTIAL", "COMPLETE", "CLOSED"] as const));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useScopedTablePreference<number>(preferences, "page-size", 20, isOneOf([20, 50, 100]));
  const [draftNotes, setDraftNotes] = useState("");
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [confirmation, setConfirmation] = useState<PendingAction | null>(null);
  const [pendingExit, setPendingExit] = useState<(() => void) | null>(null);

  const companyId = currentCompany?.id ?? null;
  const direct = searchParams.get("intake") === "direct" && canReceive;
  const costs = searchParams.get("intake") === "costs" && hasPermission("suppliers.view") && hasPermission("stock.view");
  const payables = searchParams.get("intake") === "payables" && hasPermission("suppliers.view") && hasPermission("suppliers.account.view");
  const supplierReturns = searchParams.get("intake") === "returns" && hasPermission("suppliers.view") && hasPermission("stock.view");
  const directSupplier = searchParams.get("supplier") ?? "";
  const activeSuppliers = useQuery({queryKey:["purchase-intake-suppliers",companyId], enabled:Boolean(companyId&&(direct||costs||payables||supplierReturns)), queryFn:()=>fetchSuppliers({companyId:companyId!,statusFilter:"active",search:""})});
  const supplierForDirect = activeSuppliers.data?.find(s=>s.id===directSupplier);
  const ordersQuery = useSupplierPurchaseOrders(companyId);
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const selected = orders.find((order) => order.id === searchParams.get("order")) ?? null;
  const linesQuery = useSupplierPurchaseOrderLines(companyId, selected?.id);
  const lines = useMemo(() => linesQuery.data ?? [], [linesQuery.data]);
  // Frontend previews may run against a database where the additive migration is
  // not installed yet. Missing fields mean unknown, not zero received.
  const receiptSchemaAvailable = orders.every(order => order.receipt_status !== undefined);
  const receiptDetailAvailable = selected?.receipt_status !== undefined && lines.length > 0 &&
    lines.every(line => typeof line.received_quantity === "number");
  useEffect(() => {
    if (!ordersQuery.isLoading && !ordersQuery.isError && orders.length > 0 && !receiptSchemaAvailable &&
      ["PARTIAL","COMPLETE","CLOSED"].includes(status)) setStatus("ALL");
  }, [ordersQuery.isLoading, ordersQuery.isError, orders.length, receiptSchemaAvailable, status, setStatus]);

  useEffect(() => {
    setDraftNotes(selected?.notes ?? "");
    setDraftQuantities(Object.fromEntries(lines.map((line) => [line.id, Number(line.quantity)])));
  }, [lines, selected?.id, selected?.notes, selected?.updated_at]);

  const draftIsValid = !linesQuery.isError && !linesQuery.isLoading && lines.length > 0 && lines.every((line) => {
    const quantity = draftQuantities[line.id];
    return Number.isInteger(quantity) && quantity > 0;
  });
  const selectedTotals = useMemo(() => lines.reduce<Record<string, number>>((totals, line) => {
    const quantity = selected?.status === "DRAFT" ? draftQuantities[line.id] ?? Number(line.quantity) : Number(line.quantity);
    totals[line.currency] = (totals[line.currency] ?? 0) + quantity * Number(line.unit_cost);
    return totals;
  }, {}), [draftQuantities, lines, selected?.status]);
  const lineColumns = useMemo<ColumnDef<SupplierPurchaseOrderLine, unknown>[]>(() => [
    {
      accessorKey: "product_name_snapshot",
      header: () => "Producto",
      cell: ({ row }) => <PrimaryCell title={row.original.product_name_snapshot} metadata={`${row.original.supplier_code_snapshot ?? "S/COD"} · ${row.original.raw_description_snapshot}`} />,
    },
    {
      accessorKey: "quantity",
      header: () => <span className="block text-right">Cantidad</span>,
      cell: ({ row }) => {
        const quantity = selected?.status === "DRAFT" ? draftQuantities[row.original.id] ?? Number(row.original.quantity) : Number(row.original.quantity);
        return selected?.status === "DRAFT" ? <Input aria-label={`Cantidad de ${row.original.product_name_snapshot}`} className="ml-auto w-24 text-right" disabled={!canEdit || linesQuery.isLoading || linesQuery.isError} type="number" min="1" step="1" value={quantity} onChange={(event) => setDraftQuantities((current) => ({ ...current, [row.original.id]: Number(event.target.value) }))} /> : <span className="tabular-nums">{quantity}</span>;
      },
      meta: { className: "text-right", cellClassName: "text-right" },
    },
    {
      accessorKey: "unit_cost",
      header: () => <span className="block text-right">Costo</span>,
      cell: ({ row }) => <MoneyCell value={money(row.original.currency, row.original.unit_cost)} format="plain" />,
      meta: { className: "text-right", cellClassName: "text-right" },
    },
    {
      id: "subtotal",
      header: () => <span className="block text-right">Subtotal</span>,
      cell: ({ row }) => {
        const quantity = selected?.status === "DRAFT" ? draftQuantities[row.original.id] ?? Number(row.original.quantity) : Number(row.original.quantity);
        return <MoneyCell value={money(row.original.currency, quantity * Number(row.original.unit_cost))} format="plain" />;
      },
      meta: { className: "text-right", cellClassName: "text-right" },
    },
  ], [draftQuantities, selected?.status, linesQuery.isLoading, linesQuery.isError, canEdit]);
  const detailColumns = selected?.status === "SENT" && receiptDetailAvailable ? [...lineColumns, { id: "received", header: "Recibidas", cell: ({ row }) => <span className="tabular-nums">{row.original.received_quantity}</span> }, { id: "remaining", header: "Pendientes", cell: ({ row }) => <span className="tabular-nums">{remaining(row.original)}</span> }] satisfies ColumnDef<SupplierPurchaseOrderLine, unknown>[] : lineColumns;
  const filtered = useMemo(() => orders.filter((order) => {
    if (status !== "ALL" && displayStatus(order) !== status) return false;
    const orderDate = new Date(order.created_at).toLocaleDateString("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
    if ((dates.from && orderDate < dates.from) || (dates.to && orderDate > dates.to)) return false;
    const needle = search.trim().toLocaleLowerCase("es");
    return !needle || `${order.order_number} ${order.supplier_name_snapshot}`.toLocaleLowerCase("es").includes(needle);
  }), [orders, search, status, dates]);
  const pagination = usePaginationSlice({ items: filtered, page, pageSize });

  useEffect(() => setPage(1), [search, status, dates, companyId]);

  const columns = useMemo<ColumnDef<SupplierPurchaseOrder, unknown>[]>(() => [
    { accessorKey: "order_number", header: () => "Orden", cell: ({ row }) => <PrimaryCell title={`OC #${row.original.order_number}`} /> },
    { accessorKey: "supplier_name_snapshot", header: () => "Proveedor", cell: ({ row }) => row.original.supplier_name_snapshot },
    { accessorKey: "created_at", header: () => "Creada", cell: ({ row }) => new Date(row.original.created_at).toLocaleDateString("es-AR") },
    {
      id: "total",
      header: () => <span className="block text-right">Total</span>,
      cell: ({ row }) => <div className="space-y-1">{Object.entries(row.original.totals_by_currency).map(([currency, total]) => <MoneyCell key={currency} value={money(currency, orderAmountBreakdown(total ?? 0,row.original).total)} format="plain" />)}</div>,
      meta: { className: "text-right", cellClassName: "text-right" },
    },
    {
      accessorKey: "status",
      header: () => "Estado",
      cell: ({ row }) => <StatusBadge tone={orderStatusTone(row.original)}>{ORDER_DISPLAY_LABELS[displayStatus(row.original)]}</StatusBadge>,
    },
    {
      id: "actions",
      header: () => <span className="block text-right">Acciones</span>,
      cell: ({ row }) => {
        const actions = purchaseOrderActions(row.original.status);
        return <RowActions>
          <RowActionButton label={`Ver orden #${row.original.order_number}`} tone="view" onClick={() => setSearchParams({ order: row.original.id })}><Eye className="h-4 w-4" /></RowActionButton>
          {canEdit && actions.canSend ? <RowActionButton label="Marcar enviada" tone="success" onClick={() => setConfirmation({ order: row.original, action: "SENT" })}><Send className="h-4 w-4" /></RowActionButton> : null}
          {canEdit && actions.canCancel && (!row.original.receipt_status || row.original.receipt_status === "NONE") ? <RowActionButton label="Cancelar orden" tone="warning" onClick={() => setConfirmation({ order: row.original, action: "CANCELLED" })}><XCircle className="h-4 w-4" /></RowActionButton> : null}
          {canEdit && actions.canDelete ? <RowActionButton label="Eliminar borrador" tone="danger" onClick={() => setConfirmation({ order: row.original, action: "DELETE" })}><Trash2 className="h-4 w-4" /></RowActionButton> : null}
        </RowActions>;
      },
      meta: { className: "w-[180px] text-right", cellClassName: "text-right" },
    },
  ], [setSearchParams, canEdit]);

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

  const hasDraftChanges = Boolean(selected?.status === "DRAFT" && !linesQuery.isLoading && !linesQuery.isError &&
    (draftNotes !== (selected.notes ?? "") || lines.some(line => draftQuantities[line.id] !== undefined && draftQuantities[line.id] !== Number(line.quantity))));
  useNavigationRisk({ dirty: hasDraftChanges || receiptRisk.dirty || intakeRisk.dirty, busy: saveMutation.isPending || receiptRisk.busy || intakeRisk.busy, protectReload: true });
  const requestExit = (action: () => void) => {
    if (saveMutation.isPending || receiptRisk.busy || intakeRisk.busy) return;
    if (hasDraftChanges || receiptRisk.dirty || intakeRisk.dirty) setPendingExit(() => action);
    else action();
  };

  return (
    <AppLayout>
      <PageContainer className="page-shell">
        {!currentCompany ? <CompanyAccessNotice description="Necesitás una empresa activa para consultar órdenes de compra." /> : null}
        <PageHeader
          eyebrow="Compras"
          title="Órdenes de compra"
          actions={<div className="flex flex-wrap gap-2"><Button disabled={!canEdit} onClick={() => navigate("/purchase-orders/new")}>Nueva orden de compra</Button>{canReceive&&<Button variant="outline" onClick={()=>setSearchParams({intake:"direct"})}>Cargar compra directa</Button>}{hasPermission("suppliers.view")&&hasPermission("stock.view")&&<Button variant="outline" onClick={()=>setSearchParams({intake:"costs"})}>Facturas y costos</Button>}{hasPermission("suppliers.view")&&hasPermission("suppliers.account.view")&&<Button variant="outline" onClick={()=>setSearchParams({intake:"payables"})}>Cuenta de proveedor</Button>}{hasPermission("suppliers.view")&&hasPermission("stock.view")&&<Button variant="outline" onClick={()=>setSearchParams({intake:"returns"})}>Devoluciones a proveedor</Button>}<Button variant="outline" onClick={() => navigate("/suppliers")}><ShoppingCart className="mr-2 h-4 w-4" /> Armar desde catálogos</Button></div>}
        />
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {([{ label: "Borradores", states: ["DRAFT"], filter: "DRAFT" }, { label: "Por recibir", states: ["SENT"], filter: "SENT" }, { label: "Recepción parcial", states: ["PARTIAL"], filter: "PARTIAL" }, { label: "Recibidas", states: ["COMPLETE"], filter: "COMPLETE" }] as const).map(metric => <button type="button" key={metric.filter} disabled={metric.filter !== "DRAFT" && !receiptSchemaAvailable} aria-pressed={status === metric.filter} className={`rounded-xl border bg-card px-4 py-3 text-left hover:bg-muted/40 ${status === metric.filter ? "border-primary bg-primary/5" : ""}`} onClick={() => setStatus(status === metric.filter ? "ALL" : metric.filter)}><span className="block text-xs text-muted-foreground">{metric.label}</span><span className="mt-1 block text-xl font-semibold tabular-nums">{ordersQuery.isError || ordersQuery.isLoading || (metric.filter !== "DRAFT" && !receiptSchemaAvailable) ? "—" : orders.filter(order => metric.states.some(state => state === displayStatus(order))).length}</span></button>)}
        </div>
        {!ordersQuery.isLoading && !ordersQuery.isError && orders.length > 0 && !receiptSchemaAvailable && <div role="status" className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">El registro de recepciones aún no está habilitado en esta base. No hay datos de ingresos vinculados para mostrar.</div>}
        <details className="rounded-lg border px-3 py-2"><summary className="cursor-pointer text-sm font-medium">Plantillas de orden A4</summary><div className="mt-3"><PrintModelButton key={companyId} /></div></details>
        <FilterToolbar>
          <div className="w-full md:max-w-sm"><ClearableSearchInput aria-label="Buscar órdenes de compra" placeholder="Buscar número o proveedor…" value={search} onValueChange={setSearch} /></div>
          <Select value={status} onValueChange={(value) => setStatus(value as OrderDisplayStatus | "ALL")}>
            <SelectTrigger aria-label="Filtrar órdenes por estado" className="w-full md:w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos los estados</SelectItem>
              {Object.entries(ORDER_DISPLAY_LABELS).filter(([value]) => receiptSchemaAvailable || ["DRAFT","SENT","CANCELLED"].includes(value)).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        <div className="grid w-full grid-cols-2 gap-2 md:w-auto">
          <div><label className="block text-xs text-muted-foreground" htmlFor="purchase-from">Desde</label><Input id="purchase-from" type="date" lang="es-AR" value={dates.from} max={dates.to || undefined} onChange={e => setDates(current => ({...current, from: e.target.value}))} /></div>
          <div><label className="block text-xs text-muted-foreground" htmlFor="purchase-to">Hasta</label><Input id="purchase-to" type="date" lang="es-AR" value={dates.to} min={dates.from || undefined} onChange={e => setDates(current => ({...current, to: e.target.value}))} /></div>
        </div>
        {(search.trim() || status !== "ALL" || dates.from || dates.to) ? <Button type="button" variant="ghost" onClick={() => { setSearch(""); setStatus("ALL"); setDates({ from: "", to: "" }); }}>Limpiar filtros</Button> : null}
        </FilterToolbar>

        <Card className="min-w-0 border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
          <CardContent className="min-w-0 p-0">
            <DataTable tableId="purchase-orders-list" pattern="list" mobile={{primary:"order_number",labels:{"supplier_name_snapshot":"Proveedor","created_at":"Fecha","total":"Total","status":"Estado"},wide:["supplier_name_snapshot"]}}
              columns={columns}
              data={pagination.pagedItems}
              isLoading={ordersQuery.isLoading}
              loadingMessage="Cargando órdenes..."
              emptyMessage="No hay órdenes que coincidan con los filtros."
              errorMessage={ordersQuery.isError ? `No se pudieron cargar las órdenes: ${ordersQuery.error.message}` : undefined}
              onRetry={() => ordersQuery.refetch()}
            />
          </CardContent>

        {!ordersQuery.isError ? <DataTablePagination {...pagination} pageSize={pageSize} pageSizeOptions={[20, 50, 100]} onPageChange={setPage} onPageSizeChange={(nextPageSize) => { setPageSize(nextPageSize); setPage(1); }} itemLabel="órdenes" /> : null}
        </Card>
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
        {selected ? <div className="grid min-w-0 gap-4"><div className="flex flex-wrap gap-2"><PurchaseOrderOutput key={`${selected.company_id}:${selected.id}:${selected.updated_at}`} order={selected} lines={lines} loading={linesQuery.isLoading || Boolean(linesQuery.error) || hasDraftChanges} />{canEdit && selected.status === "DRAFT" && !selected.source_catalog_version_id && <Button variant="outline" disabled={saveMutation.isPending} onClick={() => requestExit(() => navigate(`/purchase-orders/${selected.id}/edit`))}>Editar orden completa</Button>}</div>
          <div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge tone={orderStatusTone(selected)}>{ORDER_DISPLAY_LABELS[displayStatus(selected)]}</StatusBadge><span className="text-sm text-muted-foreground">{new Date(selected.created_at).toLocaleString("es-AR")}</span></div>
          {selected.status === "DRAFT" ? <p className="text-sm text-muted-foreground">Guardá los cambios antes de imprimir o descargar.</p> : null}
          {selected.status === "DRAFT" ? <Input aria-label="Notas de la orden" value={draftNotes} disabled={!canEdit || saveMutation.isPending || linesQuery.isLoading || linesQuery.isError} placeholder="Notas de la orden" onChange={(event) => setDraftNotes(event.target.value)} /> : selected.notes ? <div className="rounded-md bg-muted/50 p-3 text-sm"><p className="text-xs text-muted-foreground">Notas de la orden</p><p className="break-words">{selected.notes}</p></div> : null}
          <div className="min-w-0 rounded-xl border">
            <DataTable tableId="purchase-order-detail-lines" pattern="editor" mobile={{ primary: "product_name_snapshot", labels: { quantity: "Pedidas", unit_cost: "Costo neto", subtotal: "Subtotal", received: "Recibidas", remaining: "Pendientes" } }}
              columns={detailColumns}
              data={lines}
              emptyMessage="La orden no tiene productos."
              isLoading={linesQuery.isLoading}
              loadingMessage="Cargando productos..."
              errorMessage={linesQuery.isError ? `No se pudieron cargar los productos: ${linesQuery.error.message}` : undefined}
              onRetry={() => linesQuery.refetch()}
            />
          </div>
          <div className="flex min-w-0 flex-wrap justify-end gap-4">{Object.entries(selectedTotals).map(([currency, net]) => { const amounts=orderAmountBreakdown(net,selected); return <dl key={currency} className="w-full min-w-0 space-y-1 text-sm tabular-nums sm:w-auto sm:min-w-48">{amounts.hasCharges && <><div className="flex justify-between gap-4"><dt>Neto</dt><dd>{money(currency,amounts.net)}</dd></div><div className="flex justify-between gap-4"><dt>IVA {selected.vat_rate_snapshot ?? 0}%</dt><dd>{money(currency,amounts.vat)}</dd></div><div className="flex justify-between gap-4"><dt>Flete {selected.freight_rate_snapshot ?? 0}%</dt><dd>{money(currency,amounts.freight)}</dd></div></>}<div className="flex justify-between gap-4 border-t pt-1 font-semibold"><dt>Total {currency}</dt><dd>{money(currency,amounts.total)}</dd></div></dl>; })}</div>
          {selected.status === "SENT" && !linesQuery.isError && !linesQuery.isLoading && receiptDetailAvailable && hasPermission("stock.view") && companyId && <PurchaseIntakePanel key={`intake:${companyId}:${selected.id}`} companyId={companyId} supplierId={selected.supplier_id} orderId={selected.id} orderLines={lines} canEdit={canReceive&&(selected.receipt_status==="NONE"||selected.receipt_status==="PARTIAL")} onReceived={()=>void refreshOrder(selected.id)} onRisk={setIntakeRisk}/>}
          {selected.status === "SENT" && !linesQuery.isError && !linesQuery.isLoading && receiptDetailAvailable && user && actorUser && <PurchaseReceiptPanel key={`${selected.company_id}:${actorUser.id}:${user.id}:${selected.id}`} order={selected} lines={lines} actorId={actorUser.id} userId={user.id} canReceive={canReceive} canClose={canEdit} onRisk={setReceiptRisk} />}
          {selected.status === "SENT" && !linesQuery.isError && !linesQuery.isLoading && !receiptDetailAvailable && <p role="status" className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">No hay datos de recepción vinculada disponibles. No se informan cantidades recibidas ni se permite registrar ingresos hasta que esté habilitado el esquema.</p>}
        </div> : null}
      </EntityDialog>
      <EntityDialog open={direct||costs||payables||supplierReturns} onOpenChange={open=>{if(!open)requestExit(()=>setSearchParams({}));}} mobileFullScreen busy={intakeRisk.busy} contentClassName="sm:max-w-[980px]" title={supplierReturns?"Devoluciones a proveedor":payables?"Cuenta de proveedor":costs?"Facturas y costos":"Compra directa"} description={supplierReturns?"Gestioná salidas físicas por partida y vinculá las notas comerciales por separado.":payables?"Consultá facturas, gastos externos y registrá pagos que ya ocurrieron.":costs?"Conciliá una factura con recepciones y gastos reales, sin ingresar mercadería otra vez.":"Ingresá productos desde un comprobante, incluso si no existe una orden."} footer={<Button variant="outline" disabled={intakeRisk.busy} onClick={()=>requestExit(()=>setSearchParams({}))}>Cerrar</Button>}>
        <div className="space-y-3">
          <div className="space-y-1"><label htmlFor="direct-supplier" className="text-sm font-medium">Proveedor</label><Select value={directSupplier||undefined} disabled={intakeRisk.busy||intakeRisk.dirty||activeSuppliers.isLoading||activeSuppliers.isError} onValueChange={id=>setSearchParams({intake:supplierReturns?"returns":payables?"payables":costs?"costs":"direct",supplier:id})}><SelectTrigger id="direct-supplier"><SelectValue placeholder="Seleccioná un proveedor activo"/></SelectTrigger><SelectContent>{activeSuppliers.data?.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
          {activeSuppliers.isError&&<div role="alert" className="text-sm">No se pudieron cargar los proveedores. <Button variant="outline" onClick={()=>void activeSuppliers.refetch()}>Reintentar</Button></div>}
          {!activeSuppliers.isLoading&&!activeSuppliers.isError&&!activeSuppliers.data?.length&&<p className="text-sm text-muted-foreground">Primero registrá un proveedor activo.</p>}
          {companyId&&supplierForDirect&&supplierReturns&&user&&<SupplierReturnPanel key={`returns:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={canReceive} canCredit={hasPermission("suppliers.account.view")&&hasPermission("suppliers.account.edit")&&!isImpersonating} onRisk={setIntakeRisk}/>}
          {companyId&&supplierForDirect&&payables&&user&&<SupplierPurchaseAccountPanel key={`payables:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={!isImpersonating&&hasPermission("suppliers.account.edit")} canCash={hasPermission("cash.view")&&hasPermission("cash.create")} canLinkCash={hasPermission("cash.view")&&hasPermission("cash.edit")} onRisk={setIntakeRisk}/>}
          {companyId&&supplierForDirect&&costs&&user&&<PurchaseCostPanel key={`costs:${companyId}:${supplierForDirect.id}:${user.id}`} companyId={companyId} supplierId={supplierForDirect.id} userId={user.id} canEdit={canReceive} canPrice={canReceive&&hasPermission("price_lists.edit")} onRisk={setIntakeRisk}/>}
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
