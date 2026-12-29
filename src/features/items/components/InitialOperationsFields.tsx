import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { previewListPrice } from "../item-operations";
import { parsePriceDraft } from "@/features/price-lists/utils";
import type { ItemFormState } from "../form";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

export function InitialOperationsFields({ companyId, form, onChange, canPrice, rounding }: {
  companyId: string; form: ItemFormState; onChange: (state: ItemFormState) => void;
  canPrice: boolean; rounding: PriceRoundingConfig;
}) {
  const lists = useQuery({ queryKey: ["item-creation-lists", companyId], enabled: canPrice && !!companyId, queryFn: async () => {
    const {data,error} = await supabase.from("price_lists").select("id,name,flete_pct,utilidad_pct,impuesto_pct")
      .eq("company_id",companyId).order("name");
    if(error) throw error;
    return data ?? [];
  }});
  const cost = parsePriceDraft(form.initial_cost);
  const money = (value: number) => value.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
  return <section className="space-y-4">
    <h3 className="font-semibold">Stock y costo iniciales</h3>
    <p className="text-sm text-muted-foreground">Se guardan junto con la ficha. Podés completarlos después.</p>
    <div className="grid grid-cols-2 gap-3">
      <div className={canPrice ? "min-w-0" : "col-span-2 min-w-0"}><Label htmlFor="item-initial-stock">Stock inicial ({form.unit})</Label><Input id="item-initial-stock" type="number" min={0} step={form.unit === "un" ? 1 : "any"} value={form.initial_stock} onChange={e=>onChange({...form,initial_stock:e.target.value})}/></div>
      {canPrice && <div className="min-w-0"><Label htmlFor="item-initial-cost">Costo base inicial (ARS)</Label><Input id="item-initial-cost" type="number" min={0} step="any" value={form.initial_cost} onChange={e=>onChange({...form,initial_cost:e.target.value})}/></div>}
    </div>
    <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-semibold">Códigos alternativos (opcional)</summary><div className="mt-3 space-y-2"><Label htmlFor="item-initial-aliases">Códigos alternativos (uno por línea)</Label><Textarea id="item-initial-aliases" rows={2} value={form.initial_aliases} onChange={e=>onChange({...form,initial_aliases:e.target.value})}/></div></details>
    {canPrice && <>
      <h4 className="border-t pt-4 text-sm font-semibold">Listas de precios · ARS / {form.unit}</h4>
      {lists.isLoading && <p role="status">Cargando listas…</p>}
      {lists.isError && <div role="alert">No pudimos consultar las listas. <Button type="button" variant="outline" onClick={()=>void lists.refetch()}>Reintentar</Button></div>}
      {(lists.data ?? []).map(list=>{
        const override = parsePriceDraft(form.initial_prices[list.id] ?? "");
        const preview = cost === null ? null : previewListPrice({
          price_list_id:list.id,calculated_price:0,base_cost:cost,final_price_override:override,
          manual_price_enabled:override!==null,manual_price_note:null,needs_recalculation:false,
          price_lists:list
        },cost,rounding);
        return <div key={list.id} className="space-y-2 border-b pb-3">
          <div><p className="font-medium">{list.name}</p><p className="text-xs text-muted-foreground">Flete {list.flete_pct}% · Ganancia {list.utilidad_pct}% · IVA {list.impuesto_pct}%</p><p className="text-xs text-muted-foreground">Fórmula {preview ? money(preview.formula) : "sin costo"}{preview ? " · Margen " + (preview.margin === null ? "sin dato" : preview.margin.toFixed(1)+"%") : ""}</p>{preview && <p className="text-sm">Precio efectivo: {money(preview.effective)} · {override === null ? "Fórmula" : "Particular"}</p>}</div>
          <div><Label htmlFor={"initial-price-"+list.id}>Precio particular (opcional)</Label><Input id={"initial-price-"+list.id} placeholder="Usar fórmula" type="number" min={0} step="any" value={form.initial_prices[list.id] ?? ""} onChange={e=>onChange({...form,initial_prices:{...form.initial_prices,[list.id]:e.target.value}})}/></div>
        </div>
      })}
    </>}
    <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
      <h4 className="text-sm font-semibold">Vista previa de la ficha</h4>
      <p className="break-words font-medium">{form.name.trim() || "Nombre del producto"}</p>
      <p className="text-xs text-muted-foreground">{form.sku || "Código automático"} · {form.category || "Sin categoría"} · {form.unit}</p>
      <p className="text-sm">Stock inicial: {form.initial_stock.trim() ? `${form.initial_stock} ${form.unit}` : "Sin entrada inicial"}</p>
      <p className="text-xs text-muted-foreground">La ficha mostrará los datos técnicos, los códigos, el stock y los precios según tus permisos.</p>
    </div>
  </section>;
}
