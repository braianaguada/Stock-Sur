import { formatStockBalance } from "@/lib/stock-existence";
import { useState, useRef, useMemo } from "react";
import { MetricCard, MetricGrid } from "@/components/common/VisualSystem";
import { StockCostLotsPanel } from "@/features/stock/components/StockCostLotsDialog";
import { useStockCostLots } from "@/features/stock/hooks/useStockCostLots";
import { analyzePurchaseCosts } from "@/features/stock/purchase-cost-insights";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { invalidatePricingQueries, invalidateStockQueries } from "@/lib/invalidate";
import type { Item } from "../types";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { previewListPrice, registerItemStockEntry, recoverStockEntryAttempt, validateStockEntryAttempt, type ItemListSnapshot, type StockEntryAttempt } from "../item-operations";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { calculateGrossMargin, knownBaseCost } from "@/features/price-lists/margin";
import { formatDateTime } from "@/lib/formatters";
import { ItemReadOnlyDetails } from "./ItemReadOnlyDetails";
import { ItemPurchaseCostsTab } from "./ItemPurchaseCostsTab";
import { ItemSupplierSelect } from "./ItemSupplierSelect";

const money = (value: number | null | undefined) => value == null ? "Sin dato" : value.toLocaleString("es-AR", { style: "currency", currency: "ARS" });

type Props = {
  item: Item; companyId: string; userId: string; canPrice: boolean; canPriceEdit: boolean; canStock: boolean; canStockEdit: boolean;
  stock: number | undefined; rounding: PriceRoundingConfig; onClose: () => void;
  canReadAliases?: boolean; canReadPurchaseSources?: boolean; onEdit?: () => void;
};

export function ItemOperationsDialog({ item, companyId, userId, canPrice, canPriceEdit, canStock, canStockEdit, stock, rounding, onClose, canReadAliases = false, canReadPurchaseSources = false, onEdit }: Props) {
  const qc = useQueryClient();
  const key = ["item-operational-sheet", companyId, item.id] as const;
  const [costDraft, setCostDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState<{listId: string; value: string; manual: boolean} | null>(null);
  const entryKey = `item-entry-attempt:${userId}:${companyId}:${item.id}`;
  const [recovery] = useState(()=>{try{return {attempt:recoverStockEntryAttempt(sessionStorage.getItem(entryKey),{companyId,itemId:item.id,userId}),blocked:false};}catch{return {attempt:null,blocked:true};}});
  const [attempt,setAttempt]=useState<StockEntryAttempt|null>(recovery.attempt);
  const [activeSection,setActiveSection]=useState<"summary"|"stock"|"prices"|"suppliers"|"history">(recovery.attempt||recovery.blocked?"stock":"summary");
  const [quantity,setQuantity]=useState(attempt?String(attempt.quantity):"");
  const [entryLotCost,setEntryLotCost]=useState(attempt?.unitCostArs==null?"":String(attempt.unitCostArs));
  const [entrySupplierId,setEntrySupplierId]=useState(attempt?.supplierId??"");
  const [entrySupplierName,setEntrySupplierName]=useState(attempt?.supplierName??"");
  const [entryUnknownConfirmed,setEntryUnknownConfirmed]=useState(attempt?.costUnknownConfirmed===true);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const stockCapabilities = useQuery({
    queryKey:[...key,"entry-capabilities",userId],enabled:canStockEdit&&item.is_active,retry:false,staleTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("stock_entry_capabilities",{p_company_id:companyId}); if(error)throw error;
      const capabilities=data as {legacy?:boolean;v2?:boolean}|null;return {legacy:capabilities?.legacy===true,v2:capabilities?.v2===true};}
  });
  const entryReady=!stockCapabilities.isError&&(attempt&&attempt.version===undefined?stockCapabilities.data?.legacy===true:stockCapabilities.data?.v2===true);
  const prices = useQuery({
    queryKey: [...key, "prices"], enabled: canPrice,
    queryFn: async () => {
      const [base, rows, history] = await Promise.all([
        supabase.from("item_pricing_base").select("base_cost,cost_known,updated_at").eq("company_id", companyId).eq("item_id", item.id).maybeSingle(),
        supabase.from("price_list_items").select("price_list_id, calculated_price, base_cost, final_price_override, manual_price_enabled, manual_price_note, needs_recalculation, flete_pct, utilidad_pct, impuesto_pct, price_lists!inner(name, flete_pct, utilidad_pct, impuesto_pct)").eq("company_id", companyId).eq("price_lists.company_id", companyId).eq("item_id", item.id).eq("is_active", true).order("price_list_id"),
        supabase.from("item_pricing_base_history").select("id, changed_at, previous_base_cost, new_base_cost").eq("company_id", companyId).eq("item_id", item.id).order("changed_at", { ascending: false }).limit(10),
      ]);
      if (base.error) throw base.error;
      if (rows.error) throw rows.error;
      if (history.error) throw history.error;
      const baseRow = base.data;
      const confirmed = knownBaseCost(baseRow?.base_cost,baseRow?.cost_known);
      const lists = ((rows.data ?? []) as unknown as (ItemListSnapshot & {flete_pct?:number;utilidad_pct?:number;impuesto_pct?:number})[]).map(row => {
        const formula = confirmed==null ? null : previewListPrice(row,confirmed,{enabled:false,increment:null}).formula;
        const stale = confirmed!==null && (row.base_cost!==confirmed || Math.abs(row.calculated_price-formula!)>0.005 ||
          (row.flete_pct!==undefined && row.flete_pct!==row.price_lists.flete_pct) || (row.utilidad_pct!==undefined && row.utilidad_pct!==row.price_lists.utilidad_pct) ||
          (row.impuesto_pct!==undefined && row.impuesto_pct!==row.price_lists.impuesto_pct));
        return {...row,base_cost:confirmed??row.base_cost,cost_known:confirmed!==null,needs_recalculation:row.needs_recalculation||stale};
      });
      return { base: baseRow, lists, history: history.data ?? [] };
    },
  });
  const movements = useQuery({
    queryKey: [...key, "movements"], enabled: canStock,
    queryFn: async () => {
      const { data, error } = await supabase.from("stock_movements").select("id, type, quantity, reference, created_at").eq("company_id", companyId).eq("item_id", item.id).order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      return data ?? [];
    },
  });
  const execute = async (fn: () => Promise<void>, message: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(""); setSuccess("");
    try { await fn(); setSuccess(message); }
    catch { setError("No se pudo confirmar la operación. Los datos ingresados se conservaron; revisá el estado antes de continuar."); }
    finally { running.current = false; setBusy(false); }
  };
  const parsedCost = parsePriceDraft(costDraft);
  const parsedQuantity = parsePriceDraft(quantity);
  const parsedEntryLotCost=parsePriceDraft(entryLotCost);
  const entryValid=Boolean(!recovery.blocked&&parsedQuantity&&parsedQuantity>0&&(normalizeSaleUnit(item.unit)!=="un"||Number.isInteger(parsedQuantity))&&(attempt||(entryLotCost.trim()?parsedEntryLotCost!==null:entryUnknownConfirmed)));
  const parsedOverride = priceDraft && parsePriceDraft(priceDraft.value);
  const currentCost = prices.isError ? null : knownBaseCost(prices.data?.base?.base_cost,prices.data?.base?.cost_known);
  async function saveCost() {
    if (!canPriceEdit || parsedCost === null) return;
    await execute(async () => {
      const { error } = await supabase.rpc("update_item_base_cost", { p_company_id: companyId, p_item_id: item.id, p_base_cost: parsedCost });
      if (error) throw error;
      setCostDraft("");
      await Promise.all([invalidatePricingQueries(qc), prices.refetch()]);
    }, "Costo base actualizado automáticamente en las listas por fórmula. Los precios particulares se conservan.");
  }
  async function saveOverride() {
    if (!canPriceEdit || !priceDraft || (priceDraft.manual && parsedOverride === null)) return;
    const draft = priceDraft;
    await execute(async () => {
      const { error, data } = await supabase.from("price_list_items").update({
        manual_price_enabled: draft.manual, final_price_override: draft.manual ? parsedOverride : null,
        manual_price_updated_at: new Date().toISOString(), manual_price_updated_by: userId,
      }).eq("company_id", companyId).eq("item_id", item.id).eq("price_list_id", draft.listId).eq("is_active", true).select("item_id").single();
      if (error || !data) throw error ?? new Error("Precio no disponible");
      setPriceDraft(null);
      await Promise.all([invalidatePricingQueries(qc), prices.refetch()]);
    }, "Precio de lista actualizado.");
  }
  async function saveStock() {
    if (!canStockEdit || !entryReady || !entryValid || !parsedQuantity) return;
    // Persist before any request to protect against reload or uncertain commit.
    const operation:StockEntryAttempt = attempt ?? { id: crypto.randomUUID(), companyId, itemId:item.id,userId,quantity:parsedQuantity,version:2,unitCostArs:parsedEntryLotCost,supplierId:entrySupplierId||null,supplierName:entrySupplierName,costUnknownConfirmed:parsedEntryLotCost===null&&entryUnknownConfirmed };
    await execute(async () => {
      validateStockEntryAttempt(operation,item.unit);
      sessionStorage.setItem(entryKey, JSON.stringify(operation)); setAttempt(operation);
      await registerItemStockEntry(operation, item.unit);
      sessionStorage.removeItem(entryKey); setAttempt(null); setQuantity("");setEntryLotCost("");setEntrySupplierId("");setEntrySupplierName("");setEntryUnknownConfirmed(false);
      await Promise.all([invalidateStockQueries(qc), movements.refetch()]);
    }, "Entrada de stock registrada.");
  }
  const hasEntryDraft=Boolean(quantity||entryLotCost||entrySupplierId||entryUnknownConfirmed);
  const hasDraft=Boolean(costDraft||priceDraft||hasEntryDraft);
  const hasUnsavedDraft=Boolean(costDraft||priceDraft||(hasEntryDraft&&!attempt));
  useNavigationRisk({ dirty: hasUnsavedDraft, busy, protectReload: true });
  const [confirmClose, setConfirmClose] = useState(false);
  function close(force = false) {
    if (busy) return;
    if (hasDraft && !force) { setConfirmClose(true); return; }
    onClose();
  }

  const lotsQuery = useStockCostLots(companyId, canStock ? item.id : "");
  const lotTotals = useMemo(()=>analyzePurchaseCosts(lotsQuery.data ?? []),[lotsQuery.data]);
  const listed = prices.data?.lists ?? [];
  const mainList = listed.find(row=>row.price_lists.name.trim().toLocaleLowerCase("es-AR")==="consumidor final") ?? listed[0];
  const mainEffective=mainList ? getOperationalPrice({calculatedPrice:mainList.calculated_price,manualOverridePrice:mainList.final_price_override,
    manualPriceEnabled:mainList.manual_price_enabled,config:rounding}) : null;
  const mainPrice=mainList&&mainEffective&&!prices.isError&&(mainEffective.isProductOverride||(currentCost!==null&&!mainList.needs_recalculation&&mainEffective.price>0))&&mainEffective.source!=="FALLBACK" ? mainEffective.price : null;
  const mainMargin=mainList&&mainPrice!=null&&currentCost!=null&&(!mainList.needs_recalculation||mainEffective?.isProductOverride) ? calculateGrossMargin({baseCost:currentCost,baseCostKnown:true,grossPrice:mainPrice,freightPct:mainList.price_lists.flete_pct,taxPct:mainList.price_lists.impuesto_pct}) : null;
  const tabs = [
    {id:"summary" as const,label:"Resumen",allowed:true},
    {id:"stock" as const,label:"Stock y movimientos",allowed:canStock},
    {id:"prices" as const,label:"Costos y precios",allowed:canPrice||canStock},
    {id:"suppliers" as const,label:"Proveedores y códigos",allowed:canReadAliases||canReadPurchaseSources||!!item.supplier},
    {id:"history" as const,label:"Historial",allowed:canPrice||canStock}
  ].filter(tab=>tab.allowed);
  const visibleSection=tabs.some(tab=>tab.id===activeSection)?activeSection:"summary";
  const stockLabel=stock==null?"Sin datos":formatStockBalance(stock)+" "+item.unit;
  const listLabel=mainList?.price_lists.name??"Sin lista";
  const costState=(lotsQuery.isError?"Sin verificar":lotsQuery.isLoading?"Consultando":!lotsQuery.data?.length?"Sin partidas":lotTotals.knownQuantity>0?money(lotTotals.knownValue):lotTotals.unvaluedQuantity>0||lotTotals.estimatedQuantity>0?"Sin costo confirmado":"Sin saldo positivo");
  return <EntityDialog open onOpenChange={open=>{if(!open)close();}}
    title={item.name} description={"SKU "+item.sku+" · Unidad de venta "+item.unit+" · Cada operación se confirma por separado."}
    contentClassName="sm:max-w-[1280px]" mobileFullScreen focusHeading busy={busy}
    footer={<>
      {!confirmClose&&onEdit&&<Button className="mr-auto" variant="outline" disabled={busy||hasDraft} onClick={onEdit}>Editar ficha</Button>}
      {confirmClose&&<p role="alert" className="mr-auto text-sm text-muted-foreground">Hay datos pendientes. {attempt?"La entrada pendiente se conservará para verificar al volver.":"Los valores sin guardar se perderán."}</p>}
      {confirmClose&&<Button variant="outline" disabled={busy} onClick={()=>setConfirmClose(false)}>Continuar editando</Button>}
      <Button disabled={busy} onClick={()=>close(confirmClose)}>{confirmClose?"Salir de ficha":"Terminar"}</Button>
    </>}>
    <div className="space-y-4 min-w-0">
      {error&&<div role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{error}</div>}
      {success&&<div role="status" className="rounded-lg border p-3 text-sm">{success}</div>}
      <nav className="flex flex-wrap gap-2 border-b pb-2" aria-label="Secciones del producto">
        {tabs.map(tab=><Button key={tab.id} size="sm" variant={visibleSection===tab.id?"secondary":"outline"} type="button"
          aria-pressed={visibleSection===tab.id} disabled={busy} onClick={()=>{setActiveSection(tab.id);setConfirmClose(false);}}>{tab.label}</Button>)}
      </nav>
      {(canStock||canPrice)&&<MetricGrid columns={4}>
        {canStock&&<MetricCard label="Existencia" value={stockLabel} format="plain" helper="Stock informado por catálogo"/>}
        {canStock&&<MetricCard label="Valor con costo registrado" value={costState} format="plain" helper={lotTotals.estimatedQuantity>0?formatStockBalance(lotTotals.estimatedQuantity)+" "+item.unit+" estimados (separados)":lotTotals.unvaluedQuantity>0?formatStockBalance(lotTotals.unvaluedQuantity)+" "+item.unit+" sin costo confirmado":"Valuación histórica por partida"}/>}
        {canPrice&&<MetricCard label="Costo base vigente" value={prices.isLoading?"Consultando":prices.isError?"Sin verificar":currentCost===null?"Sin costo confirmado":money(currentCost)} format="plain" helper="Referencia actual para venta; no revaloriza partidas"/>}
        {canPrice&&<MetricCard label="Precio efectivo" value={money(mainPrice)} format="plain" helper={listLabel+(mainEffective?.isProductOverride?" · Particular":" · Fórmula")+(mainMargin==null?" · Margen sin verificar":" · Margen "+mainMargin.toLocaleString("es-AR",{maximumFractionDigits:1})+"%")}/>}
      </MetricGrid>}
      {visibleSection==="summary"&&<div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <ItemReadOnlyDetails item={item} companyId={companyId} canReadAliases={canReadAliases}/>
        <aside className="min-w-0 space-y-4">
          {canStock&&<section className="rounded-lg border p-4 space-y-2"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Últimas compras</h3><Button type="button" size="sm" variant="outline" onClick={()=>setActiveSection("history")}>Ver historial</Button></div>
            {lotsQuery.isLoading?<p role="status" className="text-sm text-muted-foreground">Consultando partidas.</p>:lotsQuery.isError?<div role="alert" className="text-sm text-destructive">No pudimos consultar las partidas. <Button size="sm" variant="outline" onClick={()=>void lotsQuery.refetch()}>Reintentar</Button></div>:lotTotals.latest?<><p className="text-xs text-muted-foreground">Último costo unitario confirmado</p><p className="text-lg font-semibold tabular-nums">{money(lotTotals.latest.unitCost)}</p><p className="text-sm text-muted-foreground">{lotTotals.variationPct==null?"Sin comparación equivalente":(lotTotals.variationPct>0?"+":"")+lotTotals.variationPct.toLocaleString("es-AR",{maximumFractionDigits:1})+"% frente a compra anterior"}</p>
            <p className="text-xs text-muted-foreground">Cada partida conserva su costo; promedio solo informativo.</p></>:<p className="text-sm text-muted-foreground">Sin compras con costo confirmado.</p>}
          </section>}
          {canStock&&<section className="rounded-lg border p-4 space-y-2"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Actividad reciente</h3><Button type="button" variant="outline" size="sm" onClick={()=>setActiveSection("stock")}>{canStockEdit?"Registrar entrada / ver stock":"Ver movimientos"}</Button></div>
            {movements.isLoading?<p role="status" className="text-sm text-muted-foreground">Consultando movimientos.</p>:movements.isError?<div role="alert" className="text-sm text-destructive">No se pudieron consultar movimientos. <Button size="sm" variant="outline" onClick={()=>void movements.refetch()}>Reintentar</Button></div>:!movements.data?.length?<p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>:movements.data.slice(0,4).map(row=><div key={row.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm"><div><p className="font-medium break-words">{row.reference??(row.type==="IN"?"Entrada":row.type==="OUT"?"Salida":"Ajuste")}</p><p className="text-xs text-muted-foreground">{formatDateTime(row.created_at)}</p></div><strong className="tabular-nums">{row.type==="IN"?"+":row.type==="OUT"?"−":""}{formatStockBalance(row.quantity)} {item.unit}</strong></div>)}
          </section>}
          {!canPrice&&<p className="rounded-lg border p-4 text-sm text-muted-foreground">Sin permiso para consultar precios.</p>}
          {!canStock&&<p className="rounded-lg border p-4 text-sm text-muted-foreground">Sin permiso para consultar stock.</p>}
        </aside>
      </div>}
      {visibleSection==="stock"&&canStock&&<section className="rounded-lg border p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-semibold">Stock y movimientos</h3>{canStock && <span className="text-sm">Stock en catálogo: {stock == null ? "Sin datos" : `${formatStockBalance(stock)} ${item.unit}`}</span>}</div>
          {!canStock ? <p className="text-sm text-muted-foreground">Sin permiso para consultar stock.</p> : <>
            {canStockEdit&&item.is_active&&<section aria-label="Entrada rápida con costo de partida" className="space-y-3 rounded-lg border p-3">
              <div><h4 className="font-semibold">Registrar entrada de stock</h4><p className="text-xs text-muted-foreground">La cantidad se suma al inventario. El costo real neto de la partida no modifica el costo base vigente ni las listas de precios.</p></div>
              {!entryReady&&<div role="status" className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">{stockCapabilities.isLoading?"Verificando compatibilidad de stock…":"La versión de stock no está disponible en esta base. No se enviará la entrada; conservá los datos."} {!stockCapabilities.isLoading&&<Button variant="outline" size="sm" onClick={()=>void stockCapabilities.refetch()}>Verificar disponibilidad</Button>}</div>}
              {recovery.blocked&&<p role="alert" className="text-sm text-destructive">No se pudo recuperar una entrada anterior. Revisá sus movimientos; no se enviará otra operación mientras no pueda verificarse.</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label htmlFor="item-entry-quantity">Cantidad de entrada ({item.unit})</Label><Input id="item-entry-quantity" type="number" min={0} step={normalizeSaleUnit(item.unit)==="un"?1:"any"} value={quantity} disabled={busy||!!attempt||recovery.blocked} onChange={e=>setQuantity(e.target.value)}/></div>
                {attempt?.version===undefined&&attempt?<p className="text-sm text-muted-foreground">Entrada anterior pendiente: conservamos su solicitud original sin deducir un costo.</p>:<div className="space-y-1"><Label htmlFor="item-entry-lot-cost">Costo real unitario neto (ARS por {item.unit})</Label><Input id="item-entry-lot-cost" placeholder="Sin confirmar" type="number" min={0} step="any" value={entryLotCost} disabled={busy||!!attempt||recovery.blocked} onChange={e=>{setEntryLotCost(e.target.value);setEntryUnknownConfirmed(false);}}/></div>}
              </div>
              {attempt?.version===2&&canReadPurchaseSources&&entrySupplierId&&<p className="text-sm">Proveedor de la entrada pendiente: {entrySupplierName||"Seleccionado"}</p>}
              {!attempt&&canReadPurchaseSources&&!recovery.blocked&&<div className="space-y-1"><Label htmlFor="item-entry-supplier">Proveedor de esta entrada (opcional)</Label><ItemSupplierSelect inputId="item-entry-supplier" inputLabel="Proveedor de esta entrada" companyId={companyId} value={entrySupplierId} onChange={(id,name)=>{if(!running.current){setEntrySupplierId(id);setEntrySupplierName(name);}}}/></div>}
              {!attempt&&!entryLotCost.trim()&&<label className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-2 text-sm"><input type="checkbox" checked={entryUnknownConfirmed} disabled={busy||recovery.blocked} onChange={e=>setEntryUnknownConfirmed(e.target.checked)}/>Confirmo que esta entrada queda sin costo real confirmado; no equivale a $0.</label>}
              {parsedEntryLotCost!==null&&parsedQuantity!==null&&<p className="text-sm tabular-nums">Valor neto de esta partida: <strong>{money(parsedEntryLotCost*parsedQuantity)}</strong></p>}
              <div className="flex flex-wrap items-center gap-2"><Button data-ux-control="items.stock" disabled={busy||!entryReady||!entryValid} onClick={()=>void saveStock()}>{attempt?"Verificar / reintentar entrada":"Registrar entrada"}</Button></div>
              {attempt&&<p className="text-xs text-muted-foreground">Hay una operación pendiente. Se comprobará el mismo identificador con las mismas cantidades, costo y proveedor para evitar duplicados.</p>}
            </section>}
          {movements.isLoading ? <p role="status" className="text-sm">Consultando movimientos…</p> : movements.isError ? <div role="alert"><p>No se pudieron consultar los movimientos.</p><Button variant="outline" onClick={() => void movements.refetch()}>Reintentar</Button></div> : <div>
              <p className="text-sm font-medium">Últimos 10 movimientos</p>
              {(movements.data ?? []).map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"><span>{formatDateTime(row.created_at)} · {row.reference ?? "Sin referencia"}</span><span className="tabular-nums">{row.type === "IN" ? "Entrada" : row.type === "OUT" ? "Salida" : "Ajuste"} · {row.quantity.toLocaleString("es-AR")} {item.unit}</span></div>)}
              {!movements.data?.length && <p className="py-2 text-sm text-muted-foreground">Sin movimientos registrados.</p>}
            </div>}
          </>}
        </section>}
      {visibleSection==="prices"&&<div className="space-y-4">
        <section className="rounded-lg border p-4 space-y-3">
          <h3 className="text-lg font-semibold">Costo y precios de venta</h3>
          {!canPrice ? <p className="text-sm text-muted-foreground">Sin permiso para consultar precios.</p> : prices.isLoading ? <p role="status" className="text-sm">Cargando precios…</p> : prices.isError ? <div role="alert"><p>No se pudieron consultar los precios.</p><Button variant="outline" onClick={() => void prices.refetch()}>Reintentar</Button></div> : <>
            <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
              <div className="mr-auto"><p className="text-sm text-muted-foreground">Costo base vigente / {item.unit}</p><p className="font-semibold tabular-nums">{currentCost===null?"Sin costo confirmado":money(currentCost)}</p></div>
              {canPriceEdit && item.is_active && <><div className="space-y-1"><Label htmlFor="item-new-cost">Nuevo costo</Label><Input id="item-new-cost" type="number" min={0} step="any" value={costDraft} disabled={busy} onChange={e => setCostDraft(e.target.value)} /></div><Button data-ux-control="items.cost" disabled={busy || parsedCost === null} onClick={() => void saveCost()}>Guardar costo</Button></>}
            </div>
            {parsedCost !== null && <p role="status" className="text-sm text-muted-foreground">Vista previa de fórmulas con el nuevo costo. Los precios particulares se conservan. Las listas sin verificar no muestran un precio por fórmula definitivo.</p>}
            {!!listed.length && <div className="hidden rounded-md bg-muted/50 p-3 text-xs font-semibold text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.7fr)_minmax(0,.8fr)_auto] lg:gap-3"><span>Lista</span><span className="text-right">Fórmula registrada</span><span className="text-right">Precio final</span><span className="text-right">Margen bruto</span><span>Origen</span><span>Acción</span></div>}
            {(prices.data?.lists ?? []).map(row => {
              const saved = getOperationalPrice({ calculatedPrice: row.calculated_price, manualOverridePrice: row.final_price_override, manualPriceEnabled: row.manual_price_enabled, config: rounding });
              const preview = parsedCost === null ? null : previewListPrice(row, parsedCost, rounding);
              const margin = (row.needs_recalculation && !saved.isProductOverride) || currentCost == null ? null : calculateGrossMargin({ baseCost: currentCost, baseCostKnown:true, grossPrice: saved.price, freightPct: row.price_lists.flete_pct, taxPct: row.price_lists.impuesto_pct });
              const editing = priceDraft?.listId === row.price_list_id;
              return <div key={row.price_list_id} className="space-y-2 rounded-md border p-3">
                <div className="grid min-w-0 grid-cols-2 items-start gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.7fr)_minmax(0,.8fr)_auto]">
                  <div className="col-span-2 min-w-0 lg:col-span-1"><p className="break-words font-medium">{row.price_lists.name}</p><p className="text-xs text-muted-foreground">Flete {row.price_lists.flete_pct}% · Ganancia {row.price_lists.utilidad_pct}% · IVA {row.price_lists.impuesto_pct}%</p></div>
                  <div className="min-w-0 text-right tabular-nums"><p className="text-xs text-muted-foreground lg:hidden">Fórmula registrada</p><p className="break-words text-sm">{money(currentCost===null||row.needs_recalculation?null:row.calculated_price)}</p></div>
                  <div className="min-w-0 text-right tabular-nums"><p className="text-xs text-muted-foreground lg:hidden">Precio final</p><p className="break-words font-semibold">{money(!saved.isProductOverride && (row.needs_recalculation || currentCost===null || saved.price===0) ? null : saved.price)}</p></div>
                  <div className="min-w-0 text-right tabular-nums"><p className="text-xs text-muted-foreground lg:hidden">Margen bruto</p><p className="break-words text-sm">{margin===null?"Sin dato":margin.toLocaleString("es-AR",{maximumFractionDigits:1})+"%"}</p></div>
                  <div className="min-w-0 text-xs"><p className="text-muted-foreground lg:hidden">Origen</p><p className="font-medium">{saved.isProductOverride?"Particular":"Fórmula"}</p>{row.needs_recalculation&&<p className="text-muted-foreground">Sin verificar</p>}</div>
                  <div className="col-span-2 flex justify-end lg:col-span-1">{canPriceEdit && item.is_active && !editing && <Button size="sm" variant="outline" disabled={busy || priceDraft !== null} onClick={() => setPriceDraft({ listId: row.price_list_id, value: row.final_price_override == null ? "" : String(row.final_price_override), manual: row.manual_price_enabled })}>Cambiar precio</Button>}</div>
                </div>
                {preview && <p className="text-sm">Proyectado: <strong>{money(preview.effective)}</strong> · {preview.isManual ? "Particular protegido" : `Fórmula ${money(preview.formula)}`} · Margen bruto {preview.margin === null ? "sin dato" : `${preview.margin.toFixed(1)}%`}</p>}
                {editing && priceDraft && <div className="flex flex-wrap items-end gap-2 rounded-lg bg-muted/40 p-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={priceDraft.manual} disabled={busy} onChange={e => setPriceDraft({...priceDraft, manual: e.target.checked})}/> Precio particular</label>
                  {priceDraft.manual && <div className="space-y-1"><Label htmlFor="item-particular">Importe particular</Label><Input id="item-particular" type="number" min={0} step="any" value={priceDraft.value} disabled={busy} onChange={e => setPriceDraft({...priceDraft, value:e.target.value})}/></div>}
                  {!priceDraft.manual && <span className="text-sm text-muted-foreground">Volver a fórmula de lista</span>}
                  <Button variant="outline" disabled={busy} onClick={() => setPriceDraft(null)}>Cancelar</Button><Button data-ux-control="items.price" disabled={busy || (priceDraft.manual && parsedOverride === null)} onClick={() => void saveOverride()}>Guardar precio</Button>
                </div>}
              </div>;
            })}
            {!prices.data?.lists.length && <p className="text-sm text-muted-foreground">No hay precios activos para este producto.</p>}
            <details className="text-sm"><summary className="cursor-pointer font-medium">Últimos cambios de costo</summary>
              {(prices.data?.history ?? []).map(row => <p key={row.id} className="py-1">{formatDateTime(row.changed_at)} · {money(row.previous_base_cost)} → {money(row.new_base_cost)}</p>)}
              {!prices.data?.history.length && <p className="py-2 text-muted-foreground">Sin cambios registrados.</p>}
            </details>
          </>}
        </section>
        {canStock&&<section className="rounded-lg border p-4"><h3 className="mb-3 font-semibold">Lotes y costo real</h3><StockCostLotsPanel companyId={companyId} item={{item_id:item.id,item_name:item.name,item_sku:item.sku,item_unit:item.unit,total:stock??null}} canReadPurchaseSources={canReadPurchaseSources} canCorrectCosts={canStock&&canStockEdit} actorId={userId}/></section>}
      </div>}
      {visibleSection==="suppliers"&&<div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ItemReadOnlyDetails item={item} companyId={companyId} canReadAliases={canReadAliases} section="suppliers"/>
        <section className="rounded-lg border p-4 space-y-3"><h3 className="font-semibold">Compras relacionadas</h3><p className="text-sm text-muted-foreground">Los pedidos y recepciones confirmados se consultan por su partida de origen en Costos y precios e Historial. No se confunde una oferta con una compra.</p>
          {canReadPurchaseSources&&canStock?<Button type="button" variant="outline" onClick={()=>setActiveSection("prices")}>Ver partidas de compra</Button>:<p className="text-sm text-muted-foreground">Sin permiso para consultar fuentes de compra.</p>}
        </section>
      </div>}
      {visibleSection==="history"&&<ItemPurchaseCostsTab item={item} companyId={companyId} stock={stock??null}
        canStock={canStock} canPrice={canPrice} canReadPurchaseSources={canReadPurchaseSources} lists={listed}
        priceStatus={prices.isLoading?"loading":prices.isError?"error":"ready"} rounding={rounding} onRetryPrices={()=>void prices.refetch()}/>}
    </div>
  </EntityDialog>;
}
