
import { Link } from "react-router-dom";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { PrimaryCell } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { Input } from "@/components/ui/input";
import { SupplierOfferPrice } from "./SupplierOfferPrice";
import type { CatalogLine } from "../types";
import type { StockRow } from "@/features/stock/types";

export function SupplierCatalogLinesTable({ lines, activeVersionId, isLoading, quantities, onQuantityChange, onAdd, footer, stockRows, history, selectedIds, stockAvailable }: {
  lines:CatalogLine[];activeVersionId:string|null;isLoading:boolean;quantities:Record<string,number>;
  onQuantityChange:(lineId:string,value:string)=>void;onAdd?:(line:CatalogLine)=>void;
  footer?:React.ReactNode;stockRows?:StockRow[];history?:Map<string,{cost:number;change:number}>;selectedIds?:Set<string>;stockAvailable?:boolean;
}) {
  const stocks=useMemo(()=>new Map(stockRows?.map(row=>[row.item_id,row])??[]),[stockRows]);
  const columns=useMemo<ColumnDef<CatalogLine,unknown>[]>(()=>[
    {id:"product",header:"Producto",cell:({row})=><div><PrimaryCell title={row.original.product_name||row.original.raw_description} metadata={[row.original.presentation_raw,row.original.supplier_code?`Cód. ${row.original.supplier_code}`:null].filter(Boolean).join(" · ")}/>{row.original.additional_description&&<p className="mt-1 break-words text-xs text-muted-foreground">{row.original.additional_description}</p>}</div>},
    {id:"stock",header:"Stock actual",cell:({row})=>{
      const stock=row.original.matched_item_id ? stocks.get(row.original.matched_item_id):undefined;
      return stock?<div><span className="font-medium tabular-nums">{stock.total.toLocaleString("es-AR")} {stock.item_unit}</span><p className="text-xs text-muted-foreground">{stock.item_sku}</p><Link className="block text-xs text-primary underline" to={`/stock?itemId=${encodeURIComponent(stock.item_id)}`}>Ver costos reales</Link></div>:<span className="text-xs text-muted-foreground">{row.original.matched_item_id?(stockAvailable?"Sin dato verificado":"No disponible"):"Sin vínculo"}</span>;
    }},
    {id:"price",header:"Precio de lista",cell:({row})=><div className="space-y-1 text-right"><SupplierOfferPrice value={row.original.cost} currency={row.original.currency} precision={6}/><p className="text-xs text-muted-foreground">{row.original.tax_treatment==="INCLUDED"?"IVA incluido":row.original.tax_treatment==="EXCLUDED"?"Más IVA":"IVA no informado"}</p></div>,meta:{className:"text-right"}},
    {id:"variation",header:"Var. anterior",cell:({row})=>{
      const prior=history?.get(row.original.id);
      return prior?<div className="text-right"><span className={prior.change>0?"text-destructive":prior.change<0?"text-emerald-700 dark:text-emerald-300":"text-muted-foreground"}>{prior.change>0?"+":""}{prior.change.toLocaleString("es-AR",{maximumFractionDigits:2})}%</span><p className="text-xs text-muted-foreground">Antes <SupplierOfferPrice value={prior.cost} currency={row.original.currency} precision={6} className="font-normal"/></p></div>:<span className="text-muted-foreground">—</span>;
    }},
    ...(onAdd?[{id:"quantity",header:"Cant.",cell:({row})=><Input aria-label={`Cantidad de ${row.original.raw_description}`} className="w-20" type="number" min={1} step={1} value={quantities[row.original.id]??1} onChange={e=>onQuantityChange(row.original.id,e.target.value)} disabled={selectedIds?.has(row.original.id)}/>} as ColumnDef<CatalogLine,unknown>,
    {id:"actions",header:"Acción",cell:({row})=><Button variant={selectedIds?.has(row.original.id)?"secondary":"outline"} size="sm" className="h-11 w-full md:h-9 md:w-auto" disabled={selectedIds?.has(row.original.id)} onClick={()=>onAdd(row.original)}>{selectedIds?.has(row.original.id)?"En carrito":"Agregar"}</Button>} as ColumnDef<CatalogLine,unknown>]:[])
  ],[stocks,history,stockAvailable,selectedIds,quantities,onQuantityChange,onAdd]);
  return <div className="min-w-0 rounded-lg border"><DataTable tableId="supplier-catalog-lines" pattern="editor" mobile={{primary:"product",labels:{stock:"Stock actual",price:"Precio de lista",variation:"Variación",quantity:"Cantidad"}}}
    columns={columns} data={lines} isLoading={Boolean(activeVersionId&&isLoading)}
    emptyMessage={activeVersionId?"No encontramos productos. Probá otra búsqueda.":"Elegí una versión para consultar las ofertas."} getRowId={row=>row.id}/>
    {footer}
  </div>;
}
