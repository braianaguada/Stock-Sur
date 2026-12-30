import { knownBaseCost } from "@/features/price-lists/margin";
import { itemCommercialAttributesText } from "@/lib/item-display";
import { useMemo, useState } from "react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataState } from "@/components/common/DataState";
import { StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StockBadge } from "@/features/price-lists/components/StockBadge";
import type { PriceListProductRow, PriceListSummary } from "@/features/price-lists/types";
import { formatMoney } from "@/features/price-lists/utils";
import { matchesNaturalItemSearch } from "@/features/items/search";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

const RESULT_LIMIT = 30;

type QuickPriceConsultationDialogProps = {
  open: boolean;
  isLoading?: boolean;
  listsError?: string | null;
  onRetryLists?: () => void;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  resultsLoading?: boolean;
  resultsError?: string | null;
  onRetry?: () => void;
  page?: number;
  hasMore?: boolean;
  onPageChange?: (page: number) => void;
  priceLists: PriceListSummary[];
  selectedListId: string | null;
  products: PriceListProductRow[];
  stockByItemId: Map<string, number>;
  priceRoundingConfig?: PriceRoundingConfig | null;
  onOpenChange: (open: boolean) => void;
  onSelectedListIdChange: (priceListId: string) => void;
};

export function QuickPriceConsultationDialog({
  open,
  isLoading = false,
  listsError,
  onRetryLists,
  searchValue,
  onSearchChange,
  resultsLoading = false,
  resultsError,
  onRetry,
  page = 1,
  hasMore = false,
  onPageChange,
  priceLists,
  selectedListId,
  products,
  stockByItemId,
  priceRoundingConfig,
  onOpenChange,
  onSelectedListIdChange,
}: QuickPriceConsultationDialogProps) {
  const [localSearch, setLocalSearch] = useState("");
  const search = searchValue ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const normalizedSearch = search.trim();
  const matchingProducts = useMemo(
    () => searchValue !== undefined ? products : normalizedSearch
      ? products
        .filter((row) => matchesNaturalItemSearch({ id: row.item_id, ...row }, normalizedSearch))
        .slice(0, RESULT_LIMIT)
      : [],
    [normalizedSearch, products, searchValue],
  );

  return (
    <EntityDialog open={open} onOpenChange={onOpenChange} title="Consulta rápida de precios"
      description="Buscá productos, verificá existencias y el precio final de la lista elegida."
      mobileFullScreen contentClassName="sm:max-w-3xl" footer={<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>}>
        {listsError ? <DataState variant="error" title="No se pudieron cargar las listas" description={listsError} actionLabel={onRetryLists ? "Reintentar" : undefined} onAction={onRetryLists} /> : isLoading ? (
          <DataState variant="loading" title="Cargando listas de precios" />
        ) : priceLists.length === 0 ? (
          <DataState variant="empty" title="No hay listas de precios disponibles" description="Creá una lista de precios o consultá tus permisos." />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,220px)_1fr]">
              <div className="space-y-1 min-w-0"><label className="text-xs font-medium" htmlFor="quick-list">Lista</label><Select value={selectedListId ?? undefined} onValueChange={onSelectedListIdChange}>
                <SelectTrigger id="quick-list" aria-label="Lista para consultar">
                  <SelectValue placeholder="Elegir lista" />
                </SelectTrigger>
                <SelectContent>
                  {priceLists.map((priceList) => (
                    <SelectItem key={priceList.id} value={priceList.id}>{priceList.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select></div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium" htmlFor="quick-product-search">Producto</label>
                <ClearableSearchInput autoFocus id="quick-product-search" value={search} onValueChange={setSearch}
                  placeholder="Código, nombre, marca o modelo" aria-label="Buscar producto para consultar" />
              </div>
            </div>

            {resultsError && !resultsLoading ? (
              <div role="alert" className="space-y-2 text-sm text-destructive">
                <p>{resultsError}</p>
                <Button type="button" variant="outline" onClick={onRetry}>Reintentar</Button>
              </div>
            ) : resultsLoading ? (
              <p role="status" className="py-8 text-center text-sm text-muted-foreground">Buscando precios...</p>
            ) : !normalizedSearch ? (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                Escribí al menos parte del código o nombre del producto.
              </div>
            ) : matchingProducts.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                No hay productos que coincidan en esta lista.
              </div>
            ) : (
              <div className="space-y-2" aria-label="Resultados de precios">
                <p role="status" className="text-xs text-muted-foreground">{matchingProducts.length} resultado{matchingProducts.length === 1 ? "" : "s"} en esta página</p>
                {matchingProducts.map((product) => {
                  const operationalPrice = getOperationalPrice({
                    calculatedPrice: product.calculated_price,
                    manualOverridePrice: product.final_price_override,
                    manualPriceEnabled: product.manual_price_enabled,
                    config: priceRoundingConfig,
                  });

                  return (
                    <div key={product.item_id} className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                      <div className="min-w-0 col-span-2 sm:col-span-1">
                        <p className="break-words font-semibold">{product.name}</p>
                        <p className="break-words text-xs text-muted-foreground">
                          {product.sku || "Sin código"}{product.brand ? ` · ${product.brand}` : ""}{product.model ? ` · ${product.model}` : ""}{product.unit ? ` · ${product.unit}` : ""}
                        </p>
                        {Array.isArray(product.characteristics_v2)&&itemCommercialAttributesText(product)&&<p className="break-words text-xs text-muted-foreground">{itemCommercialAttributesText(product)}</p>}
                      </div>
                      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:justify-end">
                        <span className="text-xs text-muted-foreground">Stock</span><StockBadge total={stockByItemId.get(product.item_id)} unit={product.unit} />
                        {product.needs_recalculation ? <StatusBadge tone="warning">Pendiente</StatusBadge> : null}
                      </div>
                      <div className="col-span-2 min-w-0 text-right sm:col-span-1 sm:min-w-32">
                        <p className="break-words tabular-nums text-lg font-semibold">{product.needs_recalculation && !operationalPrice.isProductOverride ? "Sin verificar" : knownBaseCost(product.base_cost,product.cost_known)===null && !operationalPrice.isProductOverride ? "Sin costo confirmado" : operationalPrice.price === 0 && !operationalPrice.isProductOverride ? "Sin precio" : "$" + formatMoney(operationalPrice.price)}</p>
                        <p className="text-xs text-muted-foreground">
                          {operationalPrice.source === "PRODUCT_OVERRIDE" ? "Personalizado" : "Precio de lista"}
                        </p>
                      </div>
                    </div>
                  );
                })}
                {onPageChange === undefined && matchingProducts.length === RESULT_LIMIT ? (
                  <p className="py-2 text-center text-xs text-muted-foreground">Mostrando los primeros {RESULT_LIMIT} resultados. Afiná la búsqueda para reducirlos.</p>
                ) : null}
              </div>
            )}

            {onPageChange && normalizedSearch && !resultsError ? (
              <div className="sticky bottom-0 flex items-center justify-between gap-2 bg-background py-2 border-t" aria-label="Páginas de precios">
                <Button type="button" variant="outline" disabled={page <= 1 || resultsLoading} onClick={() => onPageChange(page - 1)}>Anterior</Button>
                <span className="text-sm">Página {page}</span>
                <Button type="button" variant="outline" disabled={!hasMore || resultsLoading} onClick={() => onPageChange(page + 1)}>Siguiente</Button>
              </div>
            ) : null}
          </div>
        )}
    </EntityDialog>
  );
}
