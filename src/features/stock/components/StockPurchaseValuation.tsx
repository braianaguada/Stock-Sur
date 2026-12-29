import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { MetricCard, MetricGrid } from "@/components/common/VisualSystem";
import { DataState } from "@/components/common/DataState";
import { formatStockBalance } from "@/lib/stock-existence";

const valuationSchema=z.object({known_value:z.number(),unreconciled_value:z.number(),known_items:z.number(),unvalued_items:z.number(),unreconciled_items:z.number(),negative_items:z.number(),positive_items:z.number(),by_unit:z.array(z.object({unit:z.string(),known_qty:z.number(),unknown_qty:z.number()}))});
export function StockPurchaseValuation({companyId}:{companyId:string}) {
 const query=useQuery({queryKey:["stock-current",companyId,"purchase-valuation"],enabled:!!companyId,queryFn:async()=>{
  const {data,error}=await supabase.rpc("get_stock_purchase_valuation",{p_company_id:companyId});if(error)throw error;return valuationSchema.parse(data);
 }});
 const v=query.data;
 return <section className="space-y-3 rounded-lg border bg-card p-3 sm:p-4" aria-label="Valuación de inventario">
  <div><h3 className="font-semibold">Valuación real del stock</h3><p className="text-xs text-muted-foreground">ARS netos · partidas con costo registrado y gastos conciliados, no precio de reposición.</p></div>
  {query.isLoading?<DataState variant="loading" title="Consultando valuación"/>:query.isError||!v?<DataState variant="error" title="No se pudo verificar la valuación" description="No se muestran importes estimados." actionLabel="Reintentar" onAction={()=>void query.refetch()}/>:<>
   <MetricGrid columns={4}>
    <MetricCard label="Capital con costo registrado" value={v.known_items>0?v.known_value:"Sin costo confirmado"} helper={`${v.known_items} ítems con valor conocido`}/>
    <MetricCard label="Ítems con costo faltante" value={v.unvalued_items} format="plain" helper="Parcial o totalmente sin valor"/>
    <MetricCard label="Ítems sin conciliar" value={v.unreconciled_items} format="plain" tone={v.unreconciled_items>0?"warning":"muted"} helper="Excluidos del capital confirmado"/>
    <MetricCard label="Ítems con saldo negativo" value={v.negative_items} format="plain" tone={v.negative_items>0?"danger":"muted"} helper="No constituyen activos valorizados"/>
   </MetricGrid>
   {v.unreconciled_items>0&&<p role="status" className="text-xs text-muted-foreground">Valor registrado de partidas sin conciliación: {v.unreconciled_value.toLocaleString("es-AR",{style:"currency",currency:"ARS"})}. No se incorpora hasta verificar los saldos.</p>}
   {!!v.by_unit.length&&<details className="text-sm"><summary className="cursor-pointer font-medium">Cobertura de costos por unidad de medida</summary><div className="mt-2 divide-y">{v.by_unit.map(row=><div key={row.unit} className="flex flex-wrap justify-between gap-2 py-2"><span>{row.unit}</span><span className="tabular-nums">{formatStockBalance(row.known_qty)} con costo · {formatStockBalance(row.unknown_qty)} sin costo</span></div>)}</div></details>}
   <p className="text-xs text-muted-foreground">La existencia sin costo no equivale a cero. El valor total confirmado no incluye partidas que todavía requieren documentación o conciliación.</p>
  </>}
 </section>;
}
