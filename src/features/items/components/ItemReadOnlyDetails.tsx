import { useQuery } from "@tanstack/react-query";
import { buildItemDisplayName } from "@/lib/item-display";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/VisualSystem";
import { queryKeys } from "@/lib/query-keys";
import { formatCharacteristicValue } from "../characteristics";
import type { Item, ItemAlias } from "../types";

function quantity(value: number | null | undefined, unit: string) {
  return value == null || !Number.isFinite(value) ? null : `${value.toLocaleString("es-AR")} ${unit}`;
}

export function ItemReadOnlyDetails({ item, companyId, canReadAliases, section = "summary" }: {
  item: Item; companyId: string; canReadAliases: boolean; section?: "summary" | "suppliers";
}) {
  const aliases = useQuery({
    queryKey: queryKeys.items.aliases(companyId, item.id),
    enabled: canReadAliases && section === "suppliers",
    queryFn: async () => {
      const { data, error } = await supabase.from("item_aliases")
        .select("id, company_id, item_id, alias, is_supplier_code, supplier_id, created_at")
        .eq("company_id", companyId).eq("item_id", item.id).order("created_at");
      if (error) throw error;
      return (data ?? []) as ItemAlias[];
    },
  });
  const supplierName = item.supplier?.trim() || "Sin proveedor vinculado";
  if (section === "suppliers") return <section className="min-w-0 space-y-4" aria-label="Proveedor y códigos del producto">
    <div className="rounded-lg border p-4"><h3 className="font-semibold">Proveedor habitual</h3>
      <p className="mt-2 break-words text-sm">{supplierName}</p>
      {item.supplier && !item.supplier_id && <p className="mt-1 text-xs text-muted-foreground">Dato anterior sin vincular. Asociá el proveedor desde la ficha.</p>}
    </div>
    <div className="rounded-lg border p-4 space-y-2">
      <h3 className="font-semibold">Códigos alternativos</h3>
      {!canReadAliases ? <p className="text-sm text-muted-foreground">Sin permiso para consultar códigos.</p>
        : aliases.isLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando códigos.</p>
        : aliases.isError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>No se pudieron consultar los códigos.</p><Button variant="outline" onClick={() => void aliases.refetch()}>Reintentar</Button></div>
        : aliases.data?.length ? <ul className="divide-y text-sm">{aliases.data.map(alias => <li className="flex flex-wrap justify-between gap-2 py-3" key={alias.id}><span className="min-w-0 break-all font-medium">{alias.alias}</span><span className="text-xs text-muted-foreground">{alias.is_supplier_code ? "Código de proveedor" : "Alias"}{alias.supplier_id ? " · Vinculado" : ""}</span></li>)}</ul>
        : <p className="text-sm text-muted-foreground">Sin códigos registrados.</p>}
    </div>
  </section>;
  const rows = [
    ["SKU", item.sku],
    ["Unidad de venta", item.unit],
    ["Categoría", item.category],
    ["Marca", item.brand],
    ["Modelo", item.model],
    ["Proveedor habitual", supplierName],
    ["Demanda", item.demand_profile === "HIGH" ? "Alta" : item.demand_profile === "MEDIUM" ? "Media" : "Baja"],
    ["Consumo mensual estimado", quantity(item.demand_monthly_estimate, `${item.unit}/mes`) ?? "Sin estimar"],
  ].filter(([,value])=>Boolean(value?.trim()));
  const logistics = [
    ["Peso", quantity(item.weight, item.weight_unit ?? "kg")],
    ["Largo", quantity(item.length, item.dimension_unit ?? "cm")],
    ["Ancho", quantity(item.width, item.dimension_unit ?? "cm")],
    ["Alto", quantity(item.height, item.dimension_unit ?? "cm")],
  ].filter(([,value])=>value!==null);
  const canonical = Array.isArray(item.characteristics_v2) ? item.characteristics_v2 : null;
  const internalCharacteristics = canonical?.filter(row=>!row.commercial) ?? [];
  const legacy = Object.entries(item.structured_attributes ?? {});
  const hasInternal = Boolean(item.description?.trim() || item.technical_notes?.trim() || logistics.length || internalCharacteristics.length || (canonical===null && legacy.length));
  return <section className="min-w-0 space-y-4" aria-label="Ficha del producto">
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Identidad comercial</h3><StatusBadge tone={item.is_active ? "success" : "muted"}>{item.is_active ? "Activo" : "Inactivo"}</StatusBadge></div>
      <dl className="grid gap-x-5 md:grid-cols-2">
        {rows.map(([label,value])=><div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1 border-b py-2 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="max-w-full break-words font-medium">{value}</dd></div>)}
      </dl>
      <div className="rounded-md border bg-muted/30 p-3"><p className="text-xs font-semibold text-muted-foreground">Texto en comprobantes nuevos</p><p className="mt-1 break-words font-medium">{buildItemDisplayName(item)}</p><p className="mt-1 text-xs text-muted-foreground">Los comprobantes guardados conservan su descripción.</p></div>
    </div>
    {(hasInternal || canonical?.length || item.attributes) ? <div className="rounded-lg border p-4 space-y-4"><h3 className="font-semibold">Información adicional</h3>
      {canonical?.length ? <div className="space-y-2"><h4 className="text-sm font-medium">Características registradas</h4><dl className="divide-y">
        {[...canonical].sort((a,b)=>a.order-b.order).map(row=><div key={row.key} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt className="break-words text-muted-foreground">{row.label}</dt><dd className="min-w-0 break-words font-medium">{formatCharacteristicValue(row)} <span className="ml-2 text-xs font-normal text-muted-foreground">{row.commercial ? "Comercial" : "Interna"}</span></dd></div>)}</dl></div> : null}
      {canonical===null && legacy.length>0 && <div><h4 className="text-sm font-medium">Características registradas anteriormente</h4><dl className="divide-y">{legacy.map(([key,value])=><div className="flex flex-wrap justify-between gap-2 py-2 text-sm" key={key}><dt className="text-muted-foreground">{key}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl></div>}
      {item.description?.trim() && <div><h4 className="text-sm font-medium">Descripción interna</h4><p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.description}</p></div>}
      {item.technical_notes?.trim() && <div><h4 className="text-sm font-medium">Observaciones técnicas</h4><p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.technical_notes}</p></div>}
      {logistics.length>0 && <div><h4 className="text-sm font-medium">Logística</h4><dl className="grid gap-x-5 md:grid-cols-2">{logistics.map(([label,value])=><div className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm" key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl></div>}
      {item.attributes?.trim() && <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Detalle anterior conservado</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.attributes}</p></details>}
    </div>:<p className="rounded-lg border p-4 text-sm text-muted-foreground">No hay información adicional registrada.</p>}
  </section>;
}
