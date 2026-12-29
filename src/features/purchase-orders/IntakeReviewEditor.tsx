import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge, PrimaryCell } from "@/components/common/VisualSystem";
import { searchReceiptItems, receiptKeys } from "@/features/purchase-orders/receipts";
import type { SupplierPurchaseOrderLine } from "@/features/purchase-orders/types";
import { remaining } from "@/features/purchase-orders/receipts";
import { validateIntakeRow, type DraftRow } from "./intake-model";

export function IntakeReviewEditor({row,companyId,orderLine,disabled,onChange,onRemove}:{
 row:DraftRow;companyId:string;orderLine?:SupplierPurchaseOrderLine;disabled:boolean;onChange:(row:DraftRow)=>void;onRemove?:()=>void;
}) {
 const [search,setSearch]=useState("");
 const [showSearch,setShowSearch]=useState(false);
 const query=useQuery({queryKey:receiptKeys.items(companyId,search.trim()),enabled:showSearch&&search.trim().length>=2,queryFn:()=>searchReceiptItems(companyId,search.trim())});
 const update=(patch:Partial<DraftRow>)=>onChange({...row,...patch,verified:false});
 const error=validateIntakeRow(row,orderLine?[orderLine]:undefined);
 const qty=Number(row.quantity),factor=Number(row.factor);
 const normalized=Number.isFinite(qty)&&Number.isFinite(factor)&&qty>0&&factor>0?qty*factor:null;
 const inputClass="h-9";
 return <fieldset disabled={disabled} className="min-w-0 rounded-lg border bg-card p-3 space-y-3">
  <div className="flex flex-wrap items-start justify-between gap-2">
   <div className="min-w-0 flex-1"><PrimaryCell title={row.label} metadata={orderLine?`Pendiente: ${remaining(orderLine)} · código ${row.code||"sin código"}`:`Compra directa · ${row.code||"sin código"}`}/></div>
   {orderLine?<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.included} onChange={e=>update({included:e.target.checked})}/> Incluir</label>:<Button variant="ghost" size="sm" type="button" onClick={onRemove}>Quitar</Button>}
   {row.included&&<StatusBadge tone={row.verified&&!error?"success":"warning"}>{row.verified&&!error?"Verificado":"Por revisar"}</StatusBadge>}
  </div>
  {row.included&&<>
   {row.sourceHint&&<div className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground break-words">Lectura del comprobante{row.page?` · pág. ${row.page}`:""}: {row.sourceHint}</div>}
   <div className="grid gap-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
    <label className="grid gap-1 text-xs font-medium">Descripción comprobante<Input className={inputClass} value={row.description} onChange={e=>update({description:e.target.value})}/></label>
    <label className="grid gap-1 text-xs font-medium">Código proveedor<Input className={inputClass} value={row.code} onChange={e=>update({code:e.target.value})}/></label>
   </div>
   <div className="rounded-md border p-2 space-y-2">
    <div className="flex flex-wrap gap-2 items-center">
     <span className="mr-auto text-sm font-medium">{row.item?`${row.item.name} · ${row.item.sku}`:row.isNew?"Alta de producto":"Producto pendiente de vincular"}</span>
     <Button size="sm" type="button" variant="outline" onClick={()=>{setShowSearch(!showSearch);update({isNew:false});}}>Buscar producto</Button>
     <Button size="sm" type="button" variant={row.isNew?"default":"outline"} onClick={()=>{setShowSearch(false);update({isNew:true,item:null,newName:row.newName||row.description});}}>Crear nuevo</Button>
    </div>
    {showSearch&&!row.isNew&&<div className="space-y-2">
     <Input aria-label="Buscar producto del catálogo" placeholder="SKU, nombre o alias" value={search} onChange={e=>setSearch(e.target.value)}/>
     {query.isLoading&&<p role="status" className="text-xs">Buscando…</p>}
     {query.isError&&<p role="alert" className="text-xs text-destructive">No se pudo buscar.</p>}
     {(query.data??[]).map(item=><button key={item.id} type="button" className="block w-full text-left rounded-md border p-2 text-sm hover:bg-muted" onClick={()=>{update({item,isNew:false});setShowSearch(false);setSearch("");}}>{item.name} · {item.sku} · {item.unit}</button>)}
    </div>}
    {row.isNew&&<div className="grid gap-2 sm:grid-cols-2">
     <label className="grid gap-1 text-xs font-medium">Nombre del nuevo ítem<Input value={row.newName} onChange={e=>update({newName:e.target.value})}/></label>
     <label className="grid gap-1 text-xs font-medium">Unidad de stock<select className="h-9 border rounded-md bg-background px-2" value={row.newUnit} onChange={e=>update({newUnit:e.target.value})}><option value="">Elegir</option>{["un","m","cm","kg","g","lt","ml"].map(u=><option key={u}>{u}</option>)}</select></label>
     <label className="grid gap-1 text-xs font-medium">SKU numérico (opcional)<Input placeholder="Generar automáticamente" value={row.newSku} onChange={e=>update({newSku:e.target.value})}/></label>
     <label className="grid gap-1 text-xs font-medium">Categoría<Input value={row.newCategory} onChange={e=>update({newCategory:e.target.value})}/></label>
     <p className="sm:col-span-2 text-xs text-muted-foreground">El producto se crea únicamente al confirmar todo el ingreso, sin stock o precio duplicado.</p>
    </div>}
    {!!row.code&&!!row.item&&!row.isNew&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.saveAlias} onChange={e=>update({saveAlias:e.target.checked})}/> Recordar este código para el proveedor</label>}
   </div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
    <label className="grid gap-1 text-xs font-medium">{orderLine?"Cantidad de la orden":"Cantidad comprada"}<Input type="number" min="0" step={orderLine?"1":"any"} max={orderLine?remaining(orderLine):undefined} value={row.quantity} onChange={e=>update({quantity:e.target.value})}/></label>
    <label className="grid gap-1 text-xs font-medium">Factor a stock<Input type="number" min="0.000001" step="any" value={row.factor} onChange={e=>update({factor:e.target.value})}/></label>
    <label className="grid gap-1 text-xs font-medium">Moneda<select className="h-9 rounded-md border bg-background px-2" value={row.currency} disabled={!!orderLine||disabled} onChange={e=>update({currency:e.target.value as "ARS"|"USD",rate:e.target.value==="ARS"?"1":""})}><option>ARS</option><option>USD</option></select></label>
    <label className="grid gap-1 text-xs font-medium">Costo neto / unidad<Input type="number" min="0" step="any" disabled={row.unknownConfirmed||disabled} value={row.cost} onChange={e=>update({cost:e.target.value})}/></label>
   </div>
   <div className="flex flex-wrap gap-3 justify-between items-center">
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.unknownConfirmed} onChange={e=>update({unknownConfirmed:e.target.checked})}/> Costo sin confirmar · vincular factura después</label>
    {row.currency==="USD"&&<label className="flex items-center gap-2 text-xs">TC ARS/USD <Input className="w-24" type="number" min="0" value={row.rate} onChange={e=>update({rate:e.target.value})}/></label>}
    {normalized!==null&&<span className="text-sm font-medium">Ingreso: {normalized.toLocaleString("es-AR")} {row.isNew?row.newUnit:row.item?.unit??"unidad pendiente"}</span>}
   </div>
   <div className="flex flex-wrap justify-between gap-2 border-t pt-2"><span className="text-xs text-muted-foreground">{error??"Datos listos para revisar"}</span>
    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={row.verified} disabled={!!error||disabled} onChange={e=>onChange({...row,verified:e.target.checked})}/> Verifiqué este renglón</label>
   </div>
  </>}
 </fieldset>;
}
