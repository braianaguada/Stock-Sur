import { useQuery } from "@tanstack/react-query";
import { buildItemDisplayName } from "@/lib/item-display";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/VisualSystem";
import { queryKeys } from "@/lib/query-keys";
import type { Item, ItemAlias } from "../types";

function text(value: string | null | undefined) {
  return value?.trim() || "Sin dato";
}
function quantity(value: number | null | undefined, unit: string) {
  return value == null ? "Sin dato" : `${value.toLocaleString("es-AR")} ${unit}`;
}

export function ItemReadOnlyDetails({ item, companyId, canReadAliases }: {
  item: Item;
  companyId: string;
  canReadAliases: boolean;
}) {
  const aliases = useQuery({
    queryKey: queryKeys.items.aliases(companyId, item.id),
    enabled: canReadAliases,
    queryFn: async () => {
      const { data, error } = await supabase.from("item_aliases")
        .select("id, company_id, item_id, alias, is_supplier_code, supplier_id, created_at")
        .eq("company_id", companyId).eq("item_id", item.id).order("created_at");
      if (error) throw error;
      return (data ?? []) as ItemAlias[];
    },
  });
  const rows = [
    ["Proveedor", text(item.supplier) + (item.supplier && !item.supplier_id ? " · Dato anterior sin vincular" : "")],
    ["Categoría", text(item.category)],
    ["Marca", text(item.brand)],
    ["Modelo", text(item.model)],
    ["Unidad de venta", text(item.unit)],
    ["Demanda", item.demand_profile === "HIGH" ? "Alta" : item.demand_profile === "MEDIUM" ? "Media" : "Baja"],
    ["Consumo mensual estimado", quantity(item.demand_monthly_estimate, `${item.unit}/mes`)],
    ["Peso", quantity(item.weight, item.weight_unit ?? "kg")],
    ["Largo", quantity(item.length, item.dimension_unit ?? "cm")],
    ["Ancho", quantity(item.width, item.dimension_unit ?? "cm")],
    ["Alto", quantity(item.height, item.dimension_unit ?? "cm")],
  ];
  const attributes = Object.entries(item.structured_attributes ?? {});
  return <section className="min-w-0 space-y-4" aria-label="Ficha del producto">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold">Datos del producto</h3>
      <StatusBadge tone={item.is_active ? "success" : "muted"}>{item.is_active ? "Activo" : "Inactivo"}</StatusBadge>
    </div>
    <div className="rounded-md border bg-muted/30 p-3 text-sm">
      <p className="text-xs font-semibold text-muted-foreground">Texto en comprobantes nuevos</p>
      <p className="mt-1 break-words font-medium">{buildItemDisplayName(item)}</p>
    </div>
    <dl className="grid gap-x-5 sm:grid-cols-2 lg:grid-cols-1">
      {rows.map(([label, value]) => <div key={label} className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b py-2 text-sm">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="min-w-0 max-w-full break-words font-medium">{value}</dd>
      </div>)}
    </dl>
    <dl className="space-y-3 text-sm">
      <div><dt className="font-semibold">Descripción interna</dt><dd className="whitespace-pre-wrap break-words text-muted-foreground">{text(item.description)}</dd></div>
      <div><dt className="font-semibold">Características</dt><dd>{attributes.length
        ? <dl className="mt-1 divide-y">{attributes.map(([name, value]) => <div className="flex flex-wrap justify-between gap-x-3 py-1.5" key={name}><dt className="break-words text-muted-foreground">{name}</dt><dd className="min-w-0 break-words font-medium">{value}</dd></div>)}</dl>
        : <span className="text-muted-foreground">Sin dato</span>}</dd></div>
      <div><dt className="font-semibold">Observaciones técnicas</dt><dd className="whitespace-pre-wrap break-words text-muted-foreground">{text(item.technical_notes)}</dd></div>
      <div><dt className="font-semibold">Detalle comercial</dt><dd className="whitespace-pre-wrap break-words text-muted-foreground">{text(item.attributes)}</dd></div>
    </dl>
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Códigos alternativos</h3>
      {!canReadAliases ? <p className="text-sm text-muted-foreground">Sin permiso para consultar códigos.</p>
        : aliases.isLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando códigos…</p>
        : aliases.isError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>No se pudieron consultar los códigos.</p><Button variant="outline" onClick={() => void aliases.refetch()}>Reintentar</Button></div>
        : aliases.data?.length ? <ul className="space-y-1.5 text-sm">{aliases.data.map(alias => <li className="flex flex-wrap justify-between gap-2 border-b py-2" key={alias.id}><span className="min-w-0 break-all font-medium">{alias.alias}</span><span className="text-xs text-muted-foreground">{alias.is_supplier_code ? "Código de proveedor" : "Alias"}{alias.supplier_id ? " · Vinculado" : ""}</span></li>)}</ul>
        : <p className="text-sm text-muted-foreground">Sin códigos registrados.</p>}
    </div>
  </section>;
}
