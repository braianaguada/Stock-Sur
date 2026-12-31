import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ClipboardList, Eye, MoreHorizontal, PackageCheck, PackagePlus, ShoppingCart, SlidersHorizontal, Send, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActionGrid, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { FilterToolbar, PageHeader } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { isDateFilter, isOneOf, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { displayStatus, orderStatusTone, ORDER_DISPLAY_LABELS } from "../receipts";
import { purchaseOrderActions, type SupplierPurchaseOrder } from "../types";
import { orderAmountBreakdown } from "../amounts";
import { countOrderStates, dateLabel, emptyOrderFilters, filterOrders, money, orderedAmounts, orderStates, type OrderFilters, type OrderFilterState } from "./model";

export type OrderWorkspaceAction = "SENT" | "CANCELLED" | "DELETE";
export type PurchaseOrdersWorkspaceProps = {
  orders: SupplierPurchaseOrder[];
  loading: boolean;
  error?: string;
  retry: () => void;
  scope: string | null;
  canEdit: boolean;
  canReceive: boolean;
  receiptSchemaAvailable: boolean;
  selectedOrderId?: string | null;
  actionsBusy?: boolean;
  onOpen: (order: SupplierPurchaseOrder) => void;
  onAction: (order: SupplierPurchaseOrder, action: OrderWorkspaceAction) => void;
  onNew: () => void;
  onDirect: () => void;
  onCatalog: () => void;
  onCompare: () => void;
  templates?: ReactNode;
  operations?: Array<{ label: string; onSelect: () => void }>;
};

const statuses = {
  ALL: "Todas las etapas",
  ...ORDER_DISPLAY_LABELS,
};

export function PurchaseOrdersWorkspace({
  orders, loading, error, retry, scope, canEdit, canReceive, receiptSchemaAvailable,
  selectedOrderId, actionsBusy, onOpen, onAction, onNew, onDirect, onCatalog, onCompare, templates, operations,
}: PurchaseOrdersWorkspaceProps) {
  const [local, setLocal] = useState({ scope, search: "", supplier: "ALL" });
  const current = local.scope === scope ? local : { scope, search: "", supplier: "ALL" };
  const [status, setStatus] = useScopedTablePreference<OrderFilterState>(scope, "status", "ALL", isOneOf(orderStates));
  const [currency, setCurrency] = useScopedTablePreference<OrderFilters["currency"]>(scope, "currency", "ALL", isOneOf(["ALL", "ARS", "USD"] as const));
  const [from, setFrom] = useScopedTablePreference(scope, "from", "", isDateFilter);
  const [to, setTo] = useScopedTablePreference(scope, "to", "", isDateFilter);
  const [pageSize, setPageSize] = useScopedTablePreference<number>(scope, "page-size", 20, isOneOf([20, 50, 100]));
  const [page, setPage] = useState(1);
  const [advanced, setAdvanced] = useState(Boolean(from || to));
  const safeStatus = !receiptSchemaAvailable && ["PARTIAL", "COMPLETE", "CLOSED"].includes(status) ? "ALL" : status;
  const filters: OrderFilters = { search: current.search, supplier: current.supplier, status: safeStatus, currency, from, to };
  const healthy = !loading && !error;
  const invalidRange = Boolean(from && to && from > to);
  const filtered = useMemo(() => healthy ? filterOrders(orders, {search:current.search,supplier:current.supplier,status:safeStatus,currency,from,to}) : [], [orders, healthy, current.search,current.supplier,safeStatus,currency,from,to]);
  const counts = useMemo(() => countOrderStates(healthy ? orders : []), [orders, healthy]);
  const totals = useMemo(() => orderedAmounts(filtered), [filtered]);
  const suppliers = useMemo(() => [...new Map(orders.map(order => [order.supplier_id, order.supplier_name_snapshot])).entries()].sort((a,b) => a[1].localeCompare(b[1],"es-AR")), [orders]);
  const pagination = usePaginationSlice({items:filtered,page,pageSize});
  useEffect(() => { setPage(1); }, [scope, current.search,current.supplier,safeStatus,currency,from,to]);
  useEffect(() => { if (local.scope !== scope) setLocal({scope,search:"",supplier:"ALL"}); }, [scope,local.scope]);
  const clear = () => { setLocal({scope,search:"",supplier:"ALL"}); setStatus("ALL"); setCurrency("ALL"); setFrom(""); setTo(""); };
  const hasFilters = Object.entries(filters).some(([key,value]) => value !== emptyOrderFilters[key as keyof OrderFilters]);
  const allowedStates = orderStates.filter(value => receiptSchemaAvailable || !["PARTIAL","COMPLETE","CLOSED"].includes(value));
  const columns = useMemo<ColumnDef<SupplierPurchaseOrder, unknown>[]>(() => [
    { accessorKey:"order_number", header:"Orden", cell:({row}) => <button type="button" aria-current={selectedOrderId === row.original.id ? "true" : undefined} className="min-h-11 text-left hover:underline" onClick={() => onOpen(row.original)}><PrimaryCell title={`OC #${row.original.order_number}`} metadata={row.original.source_catalog_version_id ? "Desde catálogo" : "Orden manual"}/></button> },
    { accessorKey:"supplier_name_snapshot", header:"Proveedor", cell:({row}) => <PrimaryCell title={row.original.supplier_name_snapshot}/> },
    { accessorKey:"created_at", header:"Fecha", cell:({row}) => <span className="whitespace-nowrap tabular-nums">{dateLabel(row.original.created_at)}</span> },
    { accessorKey:"status", header:"Etapa", cell:({row}) => <StatusBadge tone={orderStatusTone(row.original)}>{ORDER_DISPLAY_LABELS[displayStatus(row.original)]}</StatusBadge> },
    { id:"total", header:() => <span className="block text-right">Total del pedido</span>, cell:({row}) => <div className="space-y-1">{Object.entries(row.original.totals_by_currency).map(([curr,net]) => <MoneyCell key={curr} value={typeof net === "number" ? money(curr,orderAmountBreakdown(net,row.original).total) : "Sin verificar"} format="plain"/>)}</div>, meta:{className:"text-right",cellClassName:"text-right"} },
    { id:"actions", header:() => <span className="block text-right">Acciones</span>, cell:({row}) => {
      const order=row.original, actions=purchaseOrderActions(order.status);
      return <RowActions><RowActionButton label={`Ver orden #${order.order_number}`} tone="view" onClick={()=>onOpen(order)}><Eye className="h-4 w-4"/></RowActionButton>
        {canEdit && actions.canSend && <RowActionButton label="Marcar enviada" tone="success" disabled={actionsBusy} onClick={()=>onAction(order,"SENT")}><Send className="h-4 w-4"/></RowActionButton>}
        {canEdit && actions.canCancel && (!order.receipt_status || order.receipt_status === "NONE") && <RowActionButton label="Cancelar orden" tone="warning" disabled={actionsBusy} onClick={()=>onAction(order,"CANCELLED")}><XCircle className="h-4 w-4"/></RowActionButton>}
        {canEdit && actions.canDelete && <RowActionButton label="Eliminar borrador" tone="danger" disabled={actionsBusy} onClick={()=>onAction(order,"DELETE")}><Trash2 className="h-4 w-4"/></RowActionButton>}
      </RowActions>;
    },meta:{className:"text-right",cellClassName:"text-right"} },
  ],[canEdit,actionsBusy,onOpen,onAction,selectedOrderId]);

  return <div className="grid min-w-0 gap-3">
    <PageHeader eyebrow="Compras" title="Órdenes de compra" description="Organizá pedidos, recepciones y seguimiento de proveedores." actions={<>
      {canEdit ? <Button onClick={onNew} aria-label="Nueva orden de compra"><ClipboardList className="h-4 w-4" aria-hidden="true"/><span className="sm:hidden">Nueva orden</span><span className="hidden sm:inline">Nueva orden de compra</span></Button> : <Button variant="outline" onClick={onCompare}>Comparar proveedores</Button>}
      <Dialog>
        <DialogTrigger asChild><Button variant="outline" aria-label="Más acciones de compras"><MoreHorizontal className="h-4 w-4" aria-hidden="true"/>Más acciones</Button></DialogTrigger>
        <DialogContent variant="quick">
          <DialogHeader><DialogTitle>Más acciones de compras</DialogTitle><DialogDescription>Catálogos, compras directas, comprobantes y otras operaciones según tus permisos.</DialogDescription></DialogHeader>
          <DialogActionGrid className="[&_button]:min-h-11 sm:[&_button]:min-h-10">
            {canReceive && <DialogClose asChild><Button variant="outline" onClick={onDirect}><PackagePlus className="h-4 w-4" aria-hidden="true"/>Cargar compra directa</Button></DialogClose>}
            <DialogClose asChild><Button variant="outline" onClick={onCatalog}><ShoppingCart className="h-4 w-4" aria-hidden="true"/>Armar desde catálogos</Button></DialogClose>
            {canEdit && <DialogClose asChild><Button variant="outline" onClick={onCompare}>Comparar proveedores</Button></DialogClose>}
            {operations?.map(operation => <DialogClose key={operation.label} asChild><Button variant="outline" onClick={operation.onSelect}>{operation.label}</Button></DialogClose>)}
          </DialogActionGrid>
        </DialogContent>
      </Dialog>
    </>}/>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {([{state:"DRAFT",label:"Borradores",sub:"Preparar pedido"},{state:"SENT",label:"Por recibir",sub:"Enviadas sin ingreso"},{state:"PARTIAL",label:"Recepción parcial",sub:"Con saldo pendiente"},{state:"COMPLETE",label:"Recibidas",sub:"Ingreso completo"}] as const).map(metric => {
        const enabled=healthy && (metric.state==="DRAFT"||receiptSchemaAvailable);
        return <button key={metric.state} type="button" disabled={!enabled} aria-pressed={safeStatus===metric.state} onClick={()=>setStatus(safeStatus===metric.state?"ALL":metric.state)} className={`rounded-xl border bg-card p-2.5 text-left transition-colors hover:border-primary/60 sm:p-3 ${safeStatus===metric.state?"border-primary bg-primary/5":"border-border"}`}>
          <span className="block text-xs font-medium text-muted-foreground">{metric.label}</span><span className="mt-1 block text-xl font-semibold sm:mt-2 sm:text-2xl tabular-nums">{enabled?counts[metric.state]:"—"}</span><span className="mt-1 hidden text-xs text-muted-foreground sm:block">{metric.sub}</span>
        </button>;
      })}
    </div>
    {!receiptSchemaAvailable && healthy && <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">Recepciones vinculadas no disponibles en esta base. Las cantidades recibidas no se presuponen.</p>}
    <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-3 xl:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)] xl:items-center">
      <div className="flex flex-wrap items-center justify-between gap-2 xl:justify-start"><div><h2 className="text-sm font-semibold">Importes del pedido</h2><p className="text-xs text-muted-foreground">Órdenes filtradas, salvo canceladas. No representa deuda ni stock recibido.</p></div></div>
      <div className="grid grid-cols-2 gap-2">{(["ARS","USD"] as const).map(curr=><div key={curr} className="min-w-0 rounded-lg border bg-muted/20 p-3"><span className="block text-xs text-muted-foreground">{curr==="ARS"?"Pesos argentinos":"Dólares estadounidenses"}</span><span className="mt-1 block break-words text-base font-semibold tabular-nums sm:text-lg">{healthy&&!invalidRange&&totals[curr]!==undefined?money(curr,totals[curr]):"—"}</span></div>)}</div>
    </section>
    <FilterToolbar className="max-md:grid max-md:grid-cols-2">
      <div className="w-full flex-1 min-w-[min(100%,16rem)] max-md:col-span-2"><ClearableSearchInput aria-label="Buscar órdenes de compra" placeholder="Buscar número o proveedor…" value={current.search} onValueChange={value=>setLocal({...current,search:value})}/></div>
      <Select value={safeStatus} onValueChange={value=>setStatus(value as OrderFilterState)}><SelectTrigger aria-label="Filtrar órdenes por estado" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent>{allowedStates.map(value=><SelectItem key={value} value={value}>{statuses[value]}</SelectItem>)}</SelectContent></Select>
      <Select value={current.supplier} onValueChange={supplier=>setLocal({...current,supplier})}><SelectTrigger aria-label="Filtrar órdenes por proveedor" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Proveedores</SelectItem>{suppliers.map(([id,label])=><SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select>
      <Select value={currency} onValueChange={value=>setCurrency(value as OrderFilters["currency"])}><SelectTrigger aria-label="Filtrar órdenes por moneda" className="w-full sm:w-32"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Monedas</SelectItem><SelectItem value="ARS">ARS</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent></Select>
      <Button variant="outline" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}><SlidersHorizontal className="mr-2 h-4 w-4"/>Fechas</Button>
      {hasFilters && <Button variant="ghost" onClick={clear}>Limpiar filtros</Button>}
      {advanced && <div className="grid w-full grid-cols-2 gap-2 max-md:col-span-2"><label className="min-w-0 text-xs text-muted-foreground">Desde<Input type="date" aria-label="Fecha desde" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label><label className="min-w-0 text-xs text-muted-foreground">Hasta<Input type="date" aria-label="Fecha hasta" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></div>}
    </FilterToolbar>
    {invalidRange && <p role="alert" className="text-sm text-destructive">La fecha desde no puede ser posterior a la fecha hasta.</p>}
    <section className="min-w-0 rounded-xl border bg-card"><div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-3 sm:px-4"><div><h2 className="font-semibold text-sm">Pedidos y recepciones</h2><p className="text-xs text-muted-foreground">{healthy?`${filtered.length} de ${orders.length} órdenes`:"Consultando órdenes"}</p></div><PackageCheck className="h-5 w-5 text-muted-foreground" aria-hidden/></div>
      <DataTable tableId="purchase-orders-list" pattern="list" mobile={{primary:"order_number",labels:{supplier_name_snapshot:"Proveedor",created_at:"Fecha",status:"Etapa",total:"Total"},wide:["supplier_name_snapshot","total"]}} columns={columns} data={pagination.pagedItems} isLoading={loading} loadingMessage="Cargando órdenes..." emptyMessage={invalidRange?"Revisá el rango de fechas.":"No hay órdenes que coincidan con los filtros."} errorMessage={error} onRetry={retry}/>
      {healthy&&<DataTablePagination {...pagination} pageSize={pageSize} pageSizeOptions={[20,50,100]} onPageChange={setPage} onPageSizeChange={next=>{setPageSize(next);setPage(1);}} itemLabel="órdenes"/>}
    </section>
    {templates&&<details className="rounded-lg border bg-card p-3"><summary className="cursor-pointer text-sm font-medium">Plantillas de orden A4</summary><div className="mt-3">{templates}</div></details>}
  </div>;
}
