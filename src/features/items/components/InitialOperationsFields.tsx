import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { previewListPrice } from "../item-operations";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import type { ItemFormState } from "../form";
import { ItemSupplierSelect } from "./ItemSupplierSelect";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

export function InitialOperationsFields({ companyId, form, onChange, canPrice, canCostStock = true, canSelectLotSupplier=false, rounding }: {
  companyId: string; form: ItemFormState; onChange: (state: ItemFormState) => void;
  canPrice: boolean; canCostStock?:boolean;canSelectLotSupplier?:boolean; rounding: PriceRoundingConfig;
}) {
  const lists = useQuery({ queryKey: ["item-creation-lists", companyId], enabled: canPrice && !!companyId, queryFn: async () => {
    const {data,error} = await supabase.from("price_lists").select("id,name,flete_pct,utilidad_pct,impuesto_pct")
      .eq("company_id",companyId).order("name");
    if(error) throw error;
    return data ?? [];
  }});
  const cost = parsePriceDraft(form.initial_cost);
  const stock = parsePriceDraft(form.initial_stock);
  const money = (value: number) => value.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
  const legacyPending=form.initial_lot_cost===undefined;
  const actualLotCost=parsePriceDraft(form.initial_lot_cost??"");
  const unknownCost = stock !== null && stock > 0 && !legacyPending && !form.initial_lot_cost?.trim();
  return <section className="space-y-4 min-w-0">
    <div><h3 className="text-base font-semibold">Stock inicial y costos</h3><p className="text-sm text-muted-foreground">El costo base es la referencia comercial actual. El costo real de la entrada pertenece a su partida; son independientes.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className={canPrice ? "min-w-0 space-y-1" : "min-w-0 sm:col-span-2 space-y-1"}><Label htmlFor="item-initial-stock">Stock inicial ({form.unit})</Label><Input id="item-initial-stock" placeholder="Sin entrada inicial" type="number" min={0} step={normalizeSaleUnit(form.unit) === "un" ? 1 : "any"} value={form.initial_stock} onChange={e=>onChange({...form,initial_stock:e.target.value,initial_lot_cost:legacyPending?undefined:(parsePriceDraft(e.target.value)??0)>0?form.initial_lot_cost:"",initial_lot_supplier_id:legacyPending?undefined:(parsePriceDraft(e.target.value)??0)>0?form.initial_lot_supplier_id:"",initial_lot_supplier_name:(parsePriceDraft(e.target.value)??0)>0?form.initial_lot_supplier_name:"",initial_unknown_cost_confirmed:false})}/></div>
      {canPrice && <div className="min-w-0 space-y-1"><Label htmlFor="item-initial-cost">Costo base inicial (ARS por {form.unit})</Label><Input id="item-initial-cost" placeholder="Sin confirmar" type="number" min={0} step="any" value={form.initial_cost} onChange={e=>onChange({...form,initial_cost:e.target.value})}/></div>}
    </div>
    {legacyPending&&<p role="status" className="rounded-md border p-3 text-sm">Alta anterior pendiente de verificar. Se conservarán sus datos originales: no se deduce un costo de partida ni se cambia una entrada existente.</p>}
    {!legacyPending&&stock!==null&&stock>0&&<section aria-label="Costo de la partida inicial" className="space-y-3 rounded-lg border p-3">
      <div><h4 className="font-semibold">Costo real del stock inicial</h4><p className="text-xs text-muted-foreground">Valor neto por unidad, sin IVA. No se usa automáticamente el costo base ni modifica los precios de venta.</p></div>
      {canCostStock&&<div className="grid sm:grid-cols-[1fr_auto] items-end gap-2"><div className="space-y-1"><Label htmlFor="item-initial-lot-cost">Costo real unitario del lote (ARS por {form.unit})</Label><Input id="item-initial-lot-cost" placeholder="Sin confirmar" type="number" min={0} step="any" value={form.initial_lot_cost??""} onChange={e=>onChange({...form,initial_lot_cost:e.target.value,initial_unknown_cost_confirmed:false})}/></div>
      {canPrice&&cost!==null&&<Button type="button" variant="outline" onClick={()=>onChange({...form,initial_lot_cost:form.initial_cost,initial_unknown_cost_confirmed:false})}>Copiar costo base al lote</Button>}</div>}
      {canSelectLotSupplier&&<div className="space-y-1"><Label htmlFor="item-initial-lot-supplier">Proveedor de esta entrada (opcional)</Label><ItemSupplierSelect inputId="item-initial-lot-supplier" inputLabel="Proveedor de esta entrada" companyId={companyId} value={form.initial_lot_supplier_id??""} onChange={(id,name)=>onChange({...form,initial_lot_supplier_id:id,initial_lot_supplier_name:name})}/><p className="text-xs text-muted-foreground">No se asigna automáticamente el proveedor habitual del catálogo.</p></div>}
      {actualLotCost!==null&&<p className="text-sm tabular-nums">Valor inicial de la partida: <strong>{money(stock*actualLotCost)}</strong></p>}
      {!canCostStock&&<p className="text-xs text-muted-foreground">Sin permiso para ingresar el costo real de la partida.</p>}
    </section>}
    {unknownCost && <label className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm"><input type="checkbox" checked={form.initial_unknown_cost_confirmed===true} onChange={e=>onChange({...form,initial_unknown_cost_confirmed:e.target.checked})}/>
      Confirmo que el stock inicial ingresa como partida sin costo confirmado. No se interpreta como costo $0.
    </label>}
    {!canPrice && <p className="text-xs text-muted-foreground">Sin permiso para configurar costos y listas de precios.</p>}
    <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-semibold">Códigos alternativos (opcional)</summary><div className="mt-3 space-y-2"><Label htmlFor="item-initial-aliases">Códigos alternativos (uno por línea)</Label><Textarea id="item-initial-aliases" rows={2} value={form.initial_aliases} onChange={e=>onChange({...form,initial_aliases:e.target.value})}/><p className="text-xs text-muted-foreground">Un código vinculado al proveedor habitual se configura en Identificación.</p></div></details>
    {canPrice && <>
      <div className="border-t pt-4"><h4 className="font-semibold">Listas de precios · ARS / {form.unit}</h4><p className="text-xs text-muted-foreground">El precio final incluye redondeo o un particular explícito. El margen usa la venta neta.</p></div>
      {lists.isLoading && <p role="status">Cargando listas.</p>}
      {lists.isError && <div role="alert">No pudimos consultar las listas. <Button type="button" variant="outline" onClick={()=>void lists.refetch()}>Reintentar</Button></div>}
      {(lists.data ?? []).map(list=>{
        const override = parsePriceDraft(form.initial_prices[list.id] ?? "");
        const preview = cost === null ? null : previewListPrice({
          price_list_id:list.id,calculated_price:0,base_cost:cost,final_price_override:override,
          manual_price_enabled:override!==null,manual_price_note:null,needs_recalculation:false,
          price_lists:list
        },cost,rounding);
        return <article key={list.id} className="rounded-lg border p-3 min-w-0 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h5 className="break-words text-sm font-semibold">{list.name}</h5><p className="text-xs text-muted-foreground">Flete {list.flete_pct}% · Ganancia {list.utilidad_pct}% · IVA {list.impuesto_pct}%</p></div>
            <div className="tabular-nums text-right"><p className="text-base font-semibold">Precio efectivo: {preview ? money(preview.effective) : override !== null ? money(override) : "Sin confirmar"}</p><p className="text-xs text-muted-foreground">{override === null ? "Fórmula" : "Particular"} · Margen {preview?.margin != null ? preview.margin.toLocaleString("es-AR",{maximumFractionDigits:1})+"%" : "sin dato"}</p></div></div>
          <div className="grid gap-3 sm:grid-cols-2"><div className="min-w-0 rounded-md bg-muted/30 p-3"><p className="text-xs text-muted-foreground">Precio por fórmula</p><p className="font-medium tabular-nums">{preview ? money(preview.formula) : "Costo desconocido"}</p></div>
          <div className="min-w-0 space-y-1"><Label htmlFor={"initial-price-"+list.id}>Precio particular (opcional)</Label><Input id={"initial-price-"+list.id} placeholder="Usar fórmula" type="number" min={0} step="any" value={form.initial_prices[list.id] ?? ""} onChange={e=>onChange({...form,initial_prices:{...form.initial_prices,[list.id]:e.target.value}})}/></div></div>
        </article>
      })}
      {!lists.isLoading && !lists.isError && !lists.data?.length && <p className="text-sm text-muted-foreground">No hay listas configuradas.</p>}
    </>}
  </section>;
}
