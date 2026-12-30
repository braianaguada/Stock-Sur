import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { DataState } from "@/components/common/DataState";
import { StockCostLotsPanel } from "@/features/stock/components/StockCostLotsDialog";
import { CostTimeline, type HistorySeries } from "@/features/stock/components/CostTimeline";
import { knownBaseCost } from "@/features/price-lists/margin";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import type { Item } from "../types";
import type { ItemListSnapshot } from "../item-operations";

const money = (value: number | null | undefined) => value==null ? "Sin dato" : value.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
const historySchema = z.object({
 rows:z.array(z.object({id:z.string(),captured_at:z.string(),event_kind:z.string(),list_name:z.string(),active:z.boolean(),
  base_cost:z.number().nullable(),freight_pct:z.number().nullable(),gain_pct:z.number().nullable(),tax_pct:z.number().nullable(),
  calculated_price:z.number().nullable(),manual_price_enabled:z.boolean(),manual_override:z.number().nullable(),pending:z.boolean(),
  rounding_enabled:z.boolean(),rounding_increment:z.number().nullable(),effective_price:z.number().nullable()})),
 total:z.number(),truncated:z.boolean(),first_capture:z.string().nullable(),
});
type PriceEvent = z.infer<typeof historySchema>["rows"][number];
const date = (value:string) => new Intl.DateTimeFormat("es-AR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date(value));
type Snapshot = { base:number|null; gain:number|null; freight:number|null; tax:number|null; stored:number|null; effective:number|null; pending:boolean; manual:boolean; rounding:boolean; };
function PriceBreakdown({snapshot}:{snapshot:Snapshot}) {
 const {base,gain,freight,tax,stored,effective,pending,manual}=snapshot;
 const complete=[base,gain,freight,tax].every(v=>v!==null&&Number.isFinite(v));
 const profit=complete ? base! * gain!/100 : null;
 const freightAmount=complete ? (base!+profit!)*freight!/100 : null;
 const taxAmount=complete ? (base!+profit!+freightAmount!)*tax!/100 : null;
 const estimate=complete ? base!+profit!+freightAmount!+taxAmount! : null;
 const rows=[
  {label:"Costo base de lista",value:base},
  {label:`Ganancia aplicada · ${gain??"—"}%`,value:profit},
  {label:`Flete / ajuste comercial · ${freight??"—"}%`,value:freightAmount},
  {label:`Impuesto configurado · ${tax??"—"}%`,value:taxAmount},
 ];
 return <div className="space-y-2">
  <dl className="divide-y">{rows.map(row=><div key={row.label} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt className="text-muted-foreground">{row.label}</dt><dd className="font-medium tabular-nums">{money(row.value)}</dd></div>)}
   <div className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt>Fórmula estimada</dt><dd className="font-medium tabular-nums">{money(estimate)}</dd></div>
   <div className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt>{pending?"Último cálculo guardado (pendiente)":"Fórmula registrada"}</dt><dd className="font-medium tabular-nums">{money(stored)}</dd></div>
   {!manual&&!pending&&stored!==null&&effective!==null&&snapshot.rounding&&Math.abs(stored-effective)>0.005&&<div className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt>Redondeo comercial</dt><dd className="font-medium tabular-nums">{money(effective-stored)}</dd></div>}
  </dl>
  <div className="rounded-lg border bg-muted/30 p-3"><div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{manual?"Precio particular":pending?"Precio vigente sin confirmar":"Precio operativo"}</span><strong className="tabular-nums">{money(effective)}</strong></div></div>
  <p className="text-xs text-muted-foreground">{manual?"El precio particular se conserva y no se desglosa como si fuera la fórmula. ":pending?"El precio por fórmula no se pudo verificar. La fórmula es orientativa, no un precio vigente. ":""}El costo de lista no revaloriza las partidas de mercadería. El ajuste comercial de flete no equivale necesariamente al gasto real de compra.</p>
 </div>;
}

export function ItemPurchaseCostsTab({item,companyId,stock,canStock,canPrice,canReadPurchaseSources,lists,priceStatus,rounding,onRetryPrices}:{
 item:Item;companyId:string;stock:number|null;canStock:boolean;canPrice:boolean;canReadPurchaseSources:boolean;
 lists:ItemListSnapshot[];priceStatus:"loading"|"error"|"ready";rounding:PriceRoundingConfig;onRetryPrices:()=>void;
}) {
 const [listId,setListId]=useState<string|null>(null);
 const [eventId,setEventId]=useState<string|null>(null);
 const [days,setDays]=useState(90);
 const list=lists.find(l=>l.price_list_id===listId)??lists[0];
 const history=useQuery({queryKey:[...queryKeys.pricing.baseHistory(companyId),"purchase-price-timeline",item.id,list?.price_list_id,days],
  enabled:canPrice&&!!list,
  queryFn:async()=>{
   if(!list)throw new Error("Lista no disponible");
   const {data,error}=await supabase.rpc("list_item_purchase_price_history",{p_company_id:companyId,p_item_id:item.id,p_price_list_id:list.price_list_id,p_days:days,p_limit:250});
   if(error)throw error;return historySchema.parse(data);
  }});
 const selected=history.data?.rows.find(e=>e.id===eventId);
 const series:HistorySeries|undefined=canPrice&&history.data&&list?{name:`Precio de venta · ${list.price_lists.name}`,color:"#2455ad",points:history.data.rows.map(e=>({id:e.id,date:e.captured_at,value:e.manual_price_enabled||Number(e.effective_price)>0?e.effective_price:null,label:e.pending?"Pendiente":e.manual_price_enabled?"Particular":e.event_kind}))}:undefined;
 const currentPrice=list?getOperationalPrice({calculatedPrice:list.calculated_price,manualOverridePrice:list.final_price_override,manualPriceEnabled:list.manual_price_enabled,config:rounding}):null;
 const snapshot:Snapshot|null=selected?eventSnapshot(selected):list&&currentPrice?{
  base:knownBaseCost(list.base_cost,list.cost_known),gain:list.price_lists.utilidad_pct,freight:list.price_lists.flete_pct,tax:list.price_lists.impuesto_pct,stored:knownBaseCost(list.base_cost,list.cost_known)===null?null:list.calculated_price,
  effective:!currentPrice.isProductOverride&&(list.needs_recalculation||knownBaseCost(list.base_cost,list.cost_known)===null||currentPrice.price===0)?null:currentPrice.price,pending:list.needs_recalculation||knownBaseCost(list.base_cost,list.cost_known)===null,manual:currentPrice.isProductOverride,rounding:!!rounding.enabled,
 }:null;
 return <section aria-label="Compras, costos y precios" className="min-w-0 space-y-4">
  <div className="flex flex-wrap items-end gap-3">
   <div className="mr-auto"><h3 className="text-lg font-semibold">Compras, costos y precios</h3><p className="text-sm text-muted-foreground">Valuación por partida y evolución confirmada por lista.</p></div>
   {canPrice&&list&&<label className="grid gap-1 text-xs font-medium">Lista<select className="h-9 rounded-md border bg-background px-2 text-sm" value={list.price_list_id} onChange={e=>{setListId(e.target.value);setEventId(null);}}>{lists.map(row=><option key={row.price_list_id} value={row.price_list_id}>{row.price_lists.name}</option>)}</select></label>}
   <label className="grid gap-1 text-xs font-medium">Período<select className="h-9 rounded-md border bg-background px-2 text-sm" value={days} onChange={e=>{setDays(Number(e.target.value));setEventId(null);}}>{[30,90,365].map(day=><option key={day} value={day}>{day} días</option>)}</select></label>
  </div>
  {canPrice&&priceStatus==="error"&&<DataState variant="error" title="No se pudieron consultar las listas de precios" actionLabel="Reintentar" onAction={onRetryPrices}/>}
  {canPrice&&priceStatus==="loading"&&<DataState variant="loading" title="Consultando listas de precios"/>}
  {canPrice&&priceStatus==="ready"&&!list&&<DataState variant="empty" title="Sin listas activas" description="El producto no tiene precio operativo confirmado."/>}
  {canPrice&&list&&history.isError&&<DataState variant="error" title="No se pudo consultar la evolución histórica" description="Los costos de partidas y la fórmula actual no se ven afectados." actionLabel="Reintentar" onAction={()=>void history.refetch()}/>}
  {history.data?.truncated&&<p role="status" className="text-sm text-muted-foreground">Se muestran los últimos 250 registros de {history.data.total}. Elegí un período menor para ver más detalle.</p>}
  {canStock?<StockCostLotsPanel companyId={companyId} item={{item_id:item.id,item_name:item.name,item_sku:item.sku,item_unit:item.unit,total:stock}} canReadPurchaseSources={canReadPurchaseSources} priceSeries={series} days={days}/>:<p className="text-sm text-muted-foreground">Sin permiso de stock para consultar costos de partidas.</p>}
  {!canStock&&series&&<CostTimeline series={[series]}/>}
  {canPrice&&snapshot&&<section className="rounded-lg border p-4">
   <div className="flex flex-wrap items-center justify-between gap-3 pb-3"><h4 className="font-semibold">Desglose del precio · {list?.price_lists.name}</h4>
    {!!history.data?.rows.length&&<label className="grid gap-1 text-xs font-medium">Momento<select value={selected?.id??"current"} onChange={e=>setEventId(e.target.value==="current"?null:e.target.value)} className="max-w-full h-9 rounded-md border bg-background px-2 text-sm"><option value="current">Actual</option>{[...history.data.rows].reverse().map(e=><option value={e.id} key={e.id}>{date(e.captured_at)} · {money(e.effective_price)}</option>)}</select></label>}
   </div>
   <PriceBreakdown snapshot={snapshot}/>
   {history.data?.first_capture&&<p className="mt-2 text-xs text-muted-foreground">Historial de precios confirmado desde {date(history.data.first_capture)}. No se reconstruyen precios anteriores.</p>}
   {history.isLoading&&<p role="status" className="mt-2 text-xs text-muted-foreground">Consultando evolución de precios…</p>}
  </section>}
  {!canPrice&&<p className="text-sm text-muted-foreground">Sin permiso para consultar precios de venta.</p>}
 </section>;
}
function eventSnapshot(e:PriceEvent): Snapshot {
 return {base:knownBaseCost(e.base_cost),gain:e.gain_pct,freight:e.freight_pct,tax:e.tax_pct,stored:e.calculated_price,effective:e.manual_price_enabled||Number(e.effective_price)>0?e.effective_price:null,pending:e.pending,manual:e.manual_price_enabled,rounding:e.rounding_enabled};
}
