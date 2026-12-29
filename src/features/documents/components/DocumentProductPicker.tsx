
import { useState } from "react";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildItemDisplayName } from "@/lib/item-display";
import type { ItemSearchFields } from "@/features/items/search";
import type { ProductCharacteristic } from "@/features/items/characteristics";

export type DocumentPickerItem = ItemSearchFields & {
  sku: string;
  characteristics_v2?: ProductCharacteristic[] | null;
  available_stock?: number;
  effective_price?: number | null;
  price_state?: "ready" | "pending" | "missing" | "unknown" | "manual";
  price_source?: "Fórmula" | "Particular" | null;
  price_list_name?: string | null;
  matched_alias?: string | null;
};

type Props = {
  items: readonly DocumentPickerItem[];
  resultCount: number;
  selectedItemIds: ReadonlySet<string>;
  linkingManual: boolean;
  onAddItem: (id: string) => void;
  stockOnly?: boolean;
  disabled?: boolean;
};

const money = (amount: number) => amount.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
const quantity = (amount: number) => amount.toLocaleString("es-AR", { maximumFractionDigits: 3 });

export function canPickDocumentItem(item: DocumentPickerItem, stockOnly = false, linkingManual = false) {
  // Older isolated consumers may omit state; actual document queries always supply it.
  if (item.price_state === undefined) return true;
  if (stockOnly && !linkingManual) return true;
  return item.price_state === "ready" && typeof item.effective_price === "number" &&
    Number.isFinite(item.effective_price) && item.effective_price >= 0;
}

export function DocumentProductPicker({ items, resultCount, selectedItemIds, linkingManual, onAddItem, stockOnly = false, disabled = false }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  return <section aria-label="Productos encontrados" className="rounded-lg border bg-background">
    <div className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
      <span>{resultCount} producto{resultCount === 1 ? "" : "s"} encontrado{resultCount === 1 ? "" : "s"}</span>
      {resultCount > items.length && <span>Mostrando los primeros {items.length}</span>}
    </div>
    <div className="max-h-[min(52vh,32rem)] space-y-2 overflow-y-auto px-3 pb-3 [scrollbar-gutter:stable]">
      {items.map(item => {
        const selected = selectedItemIds.has(item.id);
        const knownStock = item.available_stock != null && Number.isFinite(item.available_stock);
        const stockText = knownStock ? quantity(item.available_stock!) : "Sin consultar";
        const possible = canPickDocumentItem(item, stockOnly, linkingManual);
        const showPrice = !stockOnly && item.price_state !== undefined;
        const ready = item.price_state === "ready" && typeof item.effective_price === "number" && Number.isFinite(item.effective_price);
        const stockCondition = knownStock ? item.available_stock! < 0 ? "Stock negativo" : item.available_stock === 0 ? "Sin existencias" : "Existencias" : "Stock sin verificar";
        const priceMessage = item.price_state === "pending" ? "Precio sin verificar" :
          item.price_state === "unknown" ? "Sin consultar" : item.price_state === "manual" ? "Elegí una lista" : "Sin precio en lista";
        return <article key={item.id} className="rounded-lg border bg-card p-3">
          <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_minmax(9rem,auto)] sm:items-start">
            <div className="min-w-0">
              <h3 className="break-words text-sm font-semibold leading-5">{buildItemDisplayName(item)}</h3>
              <p className="mt-1 break-words text-xs text-muted-foreground">{item.sku ? `SKU ${item.sku} · ` : ""}Unidad: {item.unit || "un"}</p>
              {item.matched_alias && <p className="mt-1 break-words text-xs text-muted-foreground">Código coincidente: {item.matched_alias}</p>}
              <Button type="button" variant="ghost" size="sm" className="mt-1 h-auto min-h-9 px-0 text-xs" aria-expanded={expandedId === item.id}
                onClick={() => setExpandedId(previous => previous === item.id ? null : item.id)}>
                {expandedId === item.id ? <ChevronUp className="mr-1 size-4"/> : <ChevronDown className="mr-1 size-4"/>} Ver características
              </Button>
            </div>
            <div className="min-w-0 text-xs">
              <span className="text-muted-foreground">Stock disponible: </span>
              <strong className={knownStock && item.available_stock! < 0 ? "font-semibold text-destructive tabular-nums" : "font-semibold tabular-nums"}>{stockText}{knownStock ? ` ${item.unit || "un"}` : ""}</strong>
              <p className="mt-1 text-muted-foreground">{stockCondition}</p>
              {selected && <p className="mt-1 font-medium text-muted-foreground">Ya agregado</p>}
            </div>
            <div className="flex min-w-0 flex-col items-stretch gap-1 sm:items-end sm:text-right">
              {showPrice && <div>
                <strong className={ready ? "block break-words text-base font-semibold tabular-nums" : "block text-sm font-medium text-muted-foreground"}>{ready ? money(item.effective_price!) : priceMessage}</strong>
                {ready && <span className="block text-xs text-muted-foreground">Por {item.unit || "un"} · {item.price_list_name || "Lista"}{item.price_source ? ` · ${item.price_source}` : ""}</span>}
              </div>}
              <Button type="button" size="sm" className="min-h-11 sm:min-h-9" disabled={disabled || !possible}
                onClick={() => { if (!disabled && possible) onAddItem(item.id); }}>
                {!possible ? "Revisar precio" : linkingManual ? "Vincular" : <><Plus className="mr-1 size-4"/>{selected ? "Sumar" : "Agregar"}</>}
              </Button>
            </div>
          </div>
          {expandedId === item.id && <div className="mt-2 grid min-w-0 gap-2 rounded-md bg-muted/30 p-3 text-xs sm:grid-cols-2">
            {item.category && <p className="break-words"><span className="text-muted-foreground">Categoría: </span>{item.category}</p>}
            {item.supplier && <p className="break-words"><span className="text-muted-foreground">Proveedor habitual: </span>{item.supplier}</p>}
            {(item.characteristics_v2 ?? []).filter(row => row.commercial).map(row => <p key={row.key} className="break-words"><span className="text-muted-foreground">{row.label}: </span>{row.value}{row.unit ? ` ${row.unit}` : ""}</p>)}
            {item.characteristics_v2 == null && item.attributes && <p className="break-words sm:col-span-2"><span className="text-muted-foreground">Detalle: </span>{item.attributes}</p>}
            {!possible && !stockOnly && <p role="status" className="text-muted-foreground sm:col-span-2">No se puede agregar con un precio de lista sin confirmar. Revisá la lista o usá una línea manual cuando el documento lo permita.</p>}
          </div>}
        </article>;
      })}
    </div>
  </section>;
}
