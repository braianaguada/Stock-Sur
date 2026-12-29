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
  return <section className="space-y-4 rounded-lg border p-4">
    <h3 className="font-semibold">Stock, costo y precios iniciales</h3>
    <p className="text-sm text-muted-foreground">La ficha y los valores se guardan juntos. Los campos opcionales se pueden completar después.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><Label htmlFor="item-initial-stock">Stock inicial ({form.unit})</Label><Input id="item-initial-stock" type="number" min={0} step={form.unit === "un" ? 1 : "any"} value={form.initial_stock} onChange={e=>onChange({...form,initial_stock:e.target.value})}/></div>
      {canPrice && <div><Label htmlFor="item-initial-cost">Costo base inicial (ARS)</Label><Input id="item-initial-cost" type="number" min={0} step="any" value={form.initial_cost} onChange={e=>onChange({...form,initial_cost:e.target.value})}/></div>}
    </div>
    <div><Label htmlFor="item-initial-aliases">Códigos alternativos (uno por línea)</Label><Textarea id="item-initial-aliases" rows={2} value={form.initial_aliases} onChange={e=>onChange({...form,initial_aliases:e.target.value})}/></div>
    {canPrice && <>
      <h4 className="text-sm font-semibold">Listas de precios</h4>
      {lists.isLoading && <p role="status">Cargando listas…</p>}
      {lists.isError && <div role="alert">No pudimos consultar las listas. <Button type="button" variant="outline" onClick={()=>void lists.refetch()}>Reintentar</Button></div>}
      {(lists.data ?? []).map(list=>{
        const override = parsePriceDraft(form.initial_prices[list.id] ?? "");
        const preview = cost === null ? null : previewListPrice({
          price_list_id:list.id,calculated_price:0,base_cost:cost,final_price_override:override,
          manual_price_enabled:override!==null,manual_price_note:null,needs_recalculation:false,
          price_lists:list
        },cost,rounding);
        return <div key={list.id} className="grid gap-2 border-t pt-2 sm:grid-cols-2">
          <div><p className="font-medium">{list.name}</p><p className="text-xs text-muted-foreground">Fórmula {preview ? money(preview.formula) : "sin costo"}{preview ? " · Margen " + (preview.margin === null ? "sin dato" : preview.margin.toFixed(1)+"%") : ""}</p>{preview && <p className="text-sm">Precio efectivo: {money(preview.effective)}</p>}</div>
          <div><Label htmlFor={"initial-price-"+list.id}>Precio particular (opcional)</Label><Input id={"initial-price-"+list.id} placeholder="Usar fórmula" type="number" min={0} step="any" value={form.initial_prices[list.id] ?? ""} onChange={e=>onChange({...form,initial_prices:{...form.initial_prices,[list.id]:e.target.value}})}/></div>
        </div>
      })}
    </>}
  </section>;
}
