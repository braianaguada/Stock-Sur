import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Clipboard, FileText, MessageCircle, PackageCheck } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PrimaryCell, MoneyCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { useToast } from "@/hooks/use-toast";
import { displayStatus, ORDER_DISPLAY_LABELS, orderStatusTone } from "../receipts";
import { orderAmountBreakdown } from "../amounts";
import type { SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "../types";
import { dateLabel, money, orderMessage, receiptProgress } from "./model";

export type PurchaseOrderDetailWorkspaceProps = {
  order: SupplierPurchaseOrder;
  lines: SupplierPurchaseOrderLine[];
  linesLoading: boolean;
  linesError?: string;
  retry: () => void;
  canEdit: boolean;
  busy?: boolean;
  draftDirty: boolean;
  draftQuantities: Record<string, number>;
  onQuantityChange: (lineId: string, quantity: number) => void;
  output?: ReactNode;
  notes?: ReactNode;
  intake?: ReactNode;
  receipts?: ReactNode;
  costs?: ReactNode;
  payables?: ReactNode;
  returns?: ReactNode;
  onSupplier?: () => void;
  onCompare?: () => void;
};

function OrderMessagePreview({order,lines,disabled}:{order:SupplierPurchaseOrder;lines:SupplierPurchaseOrderLine[];disabled:boolean}) {
  const {toast}=useToast();
  const [open,setOpen]=useState(false);
  const [text,setText]=useState("");
  const id=useId();
  const show=()=>{setText(orderMessage(order,lines));setOpen(true);};
  if (disabled) return <Button disabled variant="outline"><MessageCircle className="mr-2 h-4 w-4"/>Preparar WhatsApp</Button>;
  return <div className="min-w-0">
    <Button variant="outline" aria-expanded={open} aria-controls={id} onClick={()=>open?setOpen(false):show()}><MessageCircle className="mr-2 h-4 w-4"/>Preparar WhatsApp</Button>
    {open&&<section id={id} className="mt-3 grid gap-2 rounded-lg border bg-muted/20 p-3">
      <div><h3 className="font-semibold text-sm">Borrador de mensaje</h3><p className="text-xs text-muted-foreground">Editá y copiá el pedido. No se envía ni cambia su estado.</p></div>
      <Textarea aria-label="Borrador para WhatsApp" value={text} onChange={e=>setText(e.target.value)} rows={8}/>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!text.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(text);toast({title:"Borrador copiado"});}catch{toast({title:"No se pudo copiar",description:"Seleccioná el mensaje y copialo manualmente.",variant:"destructive"});}}}><Clipboard className="mr-2 h-4 w-4"/>Copiar mensaje</Button><Button variant="ghost" onClick={()=>setOpen(false)}>Cerrar borrador</Button></div>
    </section>}
  </div>;
}

export function PurchaseOrderDetailWorkspace({order,lines,linesLoading,linesError,retry,canEdit,busy,draftDirty,draftQuantities,onQuantityChange,output,notes,intake,receipts,costs,payables,returns,onSupplier,onCompare}:PurchaseOrderDetailWorkspaceProps) {
  const id=useId();
  const isDraft=order.status==="DRAFT";
  const healthy=!linesLoading&&!linesError;
  const progress=healthy&&order.status==="SENT"&&order.receipt_status!==undefined?receiptProgress(lines):null;
  const selectedTotals=useMemo(()=>healthy?lines.reduce<Record<string,number>>((totals,line)=>{
    const qty=isDraft?draftQuantities[line.id]??Number(line.quantity):Number(line.quantity);
    totals[line.currency]=(totals[line.currency]??0)+qty*Number(line.unit_cost);
    return totals;
  },{}):{},[lines,healthy,isDraft,draftQuantities]);
  const columns=useMemo<ColumnDef<SupplierPurchaseOrderLine,unknown>[]>(()=>{
    const base:ColumnDef<SupplierPurchaseOrderLine,unknown>[]=[
      { accessorKey:"product_name_snapshot",header:"Producto",cell:({row})=>{
        const line=row.original;
        // Preserve the original description as expandable source context, without duplicating it in the primary label.
        const meta=[line.supplier_code_snapshot,line.presentation_raw_snapshot,line.additional_description_snapshot].filter(Boolean);
        const extra=line.raw_description_snapshot&&line.raw_description_snapshot!==line.product_name_snapshot&& !meta.includes(line.raw_description_snapshot);
        return <div className="min-w-0"><PrimaryCell title={line.product_name_snapshot} metadata={meta.length?[...new Set(meta)].join(" · "):undefined}/>{extra&&<details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Descripción de origen</summary><p className="break-words">{line.raw_description_snapshot}</p></details>}</div>;
      }},
      {accessorKey:"quantity",header:()=> <span className="block text-right">Pedidas</span>,cell:({row})=>isDraft&&canEdit?<Input className="ml-auto w-24 text-right" aria-label={`Cantidad de ${row.original.product_name_snapshot}`} type="number" min="1" step="1" disabled={busy||!healthy} value={draftQuantities[row.original.id]??row.original.quantity} onChange={e=>onQuantityChange(row.original.id,Number(e.target.value))}/>:<span className="tabular-nums">{row.original.quantity}</span>,meta:{className:"text-right",cellClassName:"text-right"}},
      {accessorKey:"unit_cost",header:()=> <span className="block text-right">Costo neto</span>,cell:({row})=><MoneyCell value={money(row.original.currency,Number(row.original.unit_cost))} format="plain"/>,meta:{className:"text-right",cellClassName:"text-right"}},
      {id:"subtotal",header:()=> <span className="block text-right">Subtotal</span>,cell:({row})=><MoneyCell value={money(row.original.currency,(isDraft?draftQuantities[row.original.id]??row.original.quantity:row.original.quantity)*row.original.unit_cost)} format="plain"/>,meta:{className:"text-right",cellClassName:"text-right"}},
    ];
    if(progress)base.push(
      {id:"received",header:"Recibidas",cell:({row})=><span className="tabular-nums">{row.original.received_quantity}</span>,meta:{className:"text-right",cellClassName:"text-right"}},
      {id:"remaining",header:"Pendientes",cell:({row})=><span className="tabular-nums">{Number(row.original.quantity)-Number(row.original.received_quantity)}</span>,meta:{className:"text-right",cellClassName:"text-right"}}
    );
    return base;
  },[isDraft,canEdit,busy,healthy,draftQuantities,progress,onQuantityChange]);
  const sections=[{key:"products",label:"Productos"},{key:"intake",label:"Cargar recepción",node:intake},{key:"receipts",label:"Historial y recepción",node:receipts},{key:"costs",label:"Costos",node:costs},{key:"payables",label:"Cuenta proveedor",node:payables},{key:"returns",label:"Devoluciones",node:returns}];
  return <div className="grid min-w-0 gap-3">
    <div className={order.status==="SENT"?"grid min-w-0 gap-3 lg:grid-cols-2":"grid min-w-0 gap-3"}><section className="rounded-xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs text-muted-foreground">Proveedor</p><p className="break-words font-semibold">{order.supplier_name_snapshot}</p></div><StatusBadge tone={orderStatusTone(order)}>{ORDER_DISPLAY_LABELS[displayStatus(order)]}</StatusBadge></div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm"><div><dt className="text-xs text-muted-foreground">Creación</dt><dd>{dateLabel(order.created_at)}</dd></div><div><dt className="text-xs text-muted-foreground">Origen</dt><dd>{order.source_catalog_version_id?"Catálogo de proveedor":"Orden manual"}</dd></div></dl>
      <div className="mt-3 flex flex-wrap gap-2">{onSupplier&&<Button variant="outline" size="sm" disabled={busy} onClick={onSupplier}>Ver proveedor<ArrowUpRight className="ml-1 h-4 w-4"/></Button>}{onCompare&&<Button variant="outline" size="sm" disabled={busy} onClick={onCompare}>Comparar catálogo<ArrowUpRight className="ml-1 h-4 w-4"/></Button>}</div>
    </section>
    {order.status==="SENT"&&<section className="rounded-xl border bg-card p-3 sm:p-4">
      <div className="flex items-center gap-2"><PackageCheck className="h-4 w-4 text-muted-foreground"/><h3 className="text-sm font-semibold">Progreso por renglón</h3></div>
      {progress?<><div className="mt-2 h-2 overflow-hidden rounded-full bg-muted flex" role="img" aria-label={`${progress.complete} ${progress.complete===1?"completo":"completos"}, ${progress.partial} ${progress.partial===1?"parcial":"parciales"}, ${progress.pending} sin recepción`}><span className="bg-success" style={{width:`${progress.complete/progress.total*100}%`}}/><span className="bg-warning" style={{width:`${progress.partial/progress.total*100}%`}}/></div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>{progress.complete} {progress.complete===1?"completo":"completos"}</span><span>{progress.partial} {progress.partial===1?"parcial":"parciales"}</span><span>{progress.pending} sin recepción</span></div>{order.receipt_status==="CLOSED"&&<p className="mt-2 text-sm text-muted-foreground">Saldo pendiente cerrado. No representa mercadería ingresada.</p>}</>:<p className="mt-2 text-sm text-muted-foreground">No hay cantidades de recepción verificadas para mostrar.</p>}
    </section>}</div>
    <section className="grid min-w-0 gap-2 rounded-xl border bg-card p-3 sm:p-4"><h3 className="text-sm font-semibold">Documentos del pedido</h3><div className="flex flex-wrap items-start gap-2">{output}<OrderMessagePreview key={`${order.company_id}:${order.id}:${order.updated_at}`} order={order} lines={lines} disabled={!healthy||!lines.length||draftDirty||Boolean(busy)||!canEdit||order.status==="CANCELLED"}/></div>{draftDirty&&<p className="text-xs text-muted-foreground">Guardá el borrador antes de preparar documentos o mensajes.</p>}</section>
    <nav aria-label="Secciones de la orden" className="flex flex-wrap gap-2">{sections.filter(s=>s.key==="products"||s.node).map(s=><Button key={s.key} variant="outline" size="sm" type="button" onClick={()=>document.getElementById(`${id}-${s.key}`)?.scrollIntoView({block:"start",behavior:"instant"})}>{s.label}</Button>)}</nav>
    <section id={`${id}-products`} className="grid min-w-0 gap-3 scroll-mt-2 rounded-xl border bg-card">
      <div className="flex gap-2 items-center px-3 pt-3 sm:px-4"><FileText className="h-4 w-4 text-muted-foreground"/><h3 className="text-sm font-semibold">Productos del pedido {healthy?`· ${lines.length}`:""}</h3></div>
      {notes&&<div className="px-3 sm:px-4">{notes}</div>}
      <DataTable tableId="purchase-order-detail-lines" pattern="editor" mobile={{primary:"product_name_snapshot",labels:{quantity:"Pedidas",unit_cost:"Costo neto",subtotal:"Subtotal",received:"Recibidas",remaining:"Pendientes"}}} columns={columns} data={healthy?lines:[]} loadingMessage="Cargando productos..." isLoading={linesLoading} errorMessage={linesError} onRetry={retry} emptyMessage="La orden no contiene productos."/>
      {healthy&&Object.entries(selectedTotals).length>0&&<div className="grid gap-2 border-t p-3 sm:grid-cols-2 sm:p-4">{Object.entries(selectedTotals).map(([currency,net])=>{const amounts=orderAmountBreakdown(net,order);return <dl key={currency} className="min-w-0 rounded-lg border bg-muted/20 p-3 text-sm tabular-nums"><div className="flex justify-between gap-2"><dt>Neto</dt><dd>{money(currency,amounts.net)}</dd></div>{amounts.hasCharges&&<><div className="flex justify-between gap-2"><dt>IVA {order.vat_rate_snapshot??0}%</dt><dd>{money(currency,amounts.vat)}</dd></div><div className="flex justify-between gap-2"><dt>Flete {order.freight_rate_snapshot??0}%</dt><dd>{money(currency,amounts.freight)}</dd></div></>}<div className="mt-1 flex justify-between gap-2 border-t pt-2 font-semibold"><dt>Total {currency}</dt><dd>{money(currency,amounts.total)}</dd></div></dl>;})}</div>}
    </section>
    {sections.filter(s=>s.node).map(s=><section key={s.key} id={`${id}-${s.key}`} className="min-w-0 scroll-mt-2">{s.node}</section>)}
  </div>;
}
