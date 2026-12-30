import { itemCommercialAttributesText } from "@/lib/item-display";
import { useMemo } from "react";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";
import { Pencil } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { CategoryBadge, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { OverflowTooltip } from "@/components/common/OverflowTooltip";
import { DataTable } from "@/components/data-table/DataTable";
import { StockBadge } from "@/features/price-lists/components/StockBadge";
import type { PriceListProductRow } from "@/features/price-lists/types";
import { formatMoney } from "@/features/price-lists/utils";
import { OperationalPriceDisplay } from "@/features/pricing/OperationalPriceDisplay";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { calculateGrossMargin, knownBaseCost } from "@/features/price-lists/margin";

type PriceListProductsTableProps = {
  isLoading?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  rows: PriceListProductRow[];
  columnVisibility: VisibilityState;
  /** Map item_id → total stock qty */
  stockByItemId?: Map<string, number>;
  priceRoundingConfig?: PriceRoundingConfig | null;
  freightPct?: number;
  taxPct?: number;
  onViewProduct?: (row: PriceListProductRow) => void;
  canEdit?: boolean;
  onEditProductOverride?: (row: PriceListProductRow) => void;
};

export function PriceListProductsTable({ rows, isLoading, errorMessage, onRetry, columnVisibility, stockByItemId, priceRoundingConfig, freightPct = 0, taxPct = 0, canEdit = true, onViewProduct, onEditProductOverride }: PriceListProductsTableProps) {
  const showAttributesInline = columnVisibility.attributes === false;

  const columns = useMemo<ColumnDef<PriceListProductRow, unknown>[]>(() => [
    {
      accessorKey: "name",
      header: () => "Producto",
      cell: ({ row }) => (
        <PrimaryCell title={onViewProduct ? <button type="button" onClick={() => onViewProduct(row.original)} className="w-full break-words text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{row.original.name}</button> : row.original.name} metadata={showAttributesInline ? itemCommercialAttributesText(row.original) : undefined} />
      ),
      meta: {
        className: "min-w-[11rem]",
      },
    },
    {
      accessorKey: "sku",
      header: () => "SKU",
      cell: ({ row }) => <OverflowTooltip text={row.original.sku} className="block break-words text-xs text-muted-foreground md:whitespace-nowrap" />,
      meta: {
        className: "min-w-[6rem]",
      },
    },
    {
      id: "stock",
      header: () => "Stock",
      cell: ({ row }) => <StockBadge total={stockByItemId?.get(row.original.item_id)} unit={row.original.unit} />,
      meta: {
        className: "min-w-[8rem]",
      },
    },
    {
      accessorKey: "attributes",
      header: () => "Atributos",
      cell: ({ row }) => <OverflowTooltip text={itemCommercialAttributesText(row.original)} className="block break-words text-xs text-muted-foreground md:whitespace-nowrap" />,
      meta: {
        className: "min-w-[8rem]",
      },
    },
    {
      accessorKey: "calculated_price",
      header: () => <div className="text-right">Precio operativo</div>,
      cell: ({ row }) => {
        if (row.original.needs_recalculation && !(row.original.manual_price_enabled && row.original.final_price_override !== null)) {
          return <p className="text-right text-xs text-muted-foreground">Sin verificar</p>;
        }
        if (row.original.manual_price_enabled && row.original.final_price_override !== null) {
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span className="tabular-nums text-sm font-semibold text-foreground">
                ${formatMoney(row.original.final_price_override)}
              </span>
              <span className="text-xs whitespace-nowrap text-muted-foreground">
                {row.original.needs_recalculation || knownBaseCost(row.original.base_cost,row.original.cost_known) === null ? "Fórmula sin verificar" : "Fórmula: $" + formatMoney(row.original.calculated_price)}
              </span>
            </div>
          );
        }

        if (knownBaseCost(row.original.base_cost, row.original.cost_known) === null) return <p className="text-right text-xs text-muted-foreground">Sin costo confirmado</p>;
        if (row.original.calculated_price === 0) return <span className="block text-right text-muted-foreground">—</span>;
        return (
          <OperationalPriceDisplay
            value={row.original.calculated_price}
            config={priceRoundingConfig}
            formatValue={(value) => `$${formatMoney(value)}`}
            valueClassName="tabular-nums text-sm font-semibold text-foreground"
          />
        );
      },
      meta: {
        className: "whitespace-nowrap",
      },
    },
    {
      id: "price_source",
      header: () => "Tipo de precio",
      cell: ({ row }) => {
        const operationalPrice = getOperationalPrice({
          calculatedPrice: row.original.calculated_price,
          manualOverridePrice: row.original.final_price_override,
          manualPriceEnabled: row.original.manual_price_enabled,
          config: priceRoundingConfig,
        });
        return (
          <CategoryBadge noWrap
            title={operationalPrice.source === "PRODUCT_OVERRIDE" ? "Usa precio personalizado para esta lista" : "Usa precio calculado por fórmula"}
          >
            {operationalPrice.source === "PRODUCT_OVERRIDE" ? "Personalizado" : "Fórmula"}
          </CategoryBadge>
        );
      },
      meta: {
        className: "whitespace-nowrap min-w-[112px]",
      },
    },
    {
      id: "estimated_margin",
      header: () => <div className="text-right">Margen bruto</div>,
      cell: ({ row }) => {
        const operationalPrice = getOperationalPrice({
          calculatedPrice: row.original.calculated_price,
          manualOverridePrice: row.original.final_price_override,
          manualPriceEnabled: row.original.manual_price_enabled,
          config: priceRoundingConfig,
        });
        const margin = row.original.needs_recalculation && !operationalPrice.isProductOverride ? null : calculateGrossMargin({
          baseCost: Number(row.original.base_cost),
          baseCostKnown: row.original.cost_known,
          grossPrice: operationalPrice.price,
          freightPct,
          taxPct,
        });
        return (
          <div className={"whitespace-nowrap text-right tabular-nums text-sm " + (margin !== null && margin < 0 ? "text-destructive font-medium" : "text-foreground")}>
            {margin === null ? "—" : `${margin.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`}
          </div>
        );
      },
      meta: {
        className: "whitespace-nowrap",
      },
    },
    {
      accessorKey: "needs_recalculation",
      header: () => "Estado",
      cell: ({ row }) => {
        const { original } = row;
        const price = getOperationalPrice({ calculatedPrice: original.calculated_price, manualPriceEnabled: original.manual_price_enabled, manualOverridePrice: original.final_price_override, config: priceRoundingConfig }).price;
        if (original.needs_recalculation) return <StatusBadge tone="warning">Sin verificar</StatusBadge>;
        if (price === 0) return <StatusBadge tone="warning">{original.manual_price_enabled ? "Precio cero" : "Sin precio"}</StatusBadge>;
        if (knownBaseCost(original.base_cost,original.cost_known) === null) return <StatusBadge tone="warning">Sin costo</StatusBadge>;
        return <StatusBadge tone="success">Actualizado</StatusBadge>;
      },
      meta: {
        className: "whitespace-nowrap",
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => (
        <RowActions>
          {canEdit && onEditProductOverride && <RowActionButton label="Precio personalizado" tone="edit" onClick={() => onEditProductOverride?.(row.original)}>
            <Pencil className="h-4 w-4" />
          </RowActionButton>}
        </RowActions>
      ),
      meta: {
        className: "whitespace-nowrap",
      },
    },
  ], [freightPct, canEdit, onViewProduct, onEditProductOverride, priceRoundingConfig, showAttributesInline, stockByItemId, taxPct]);

  return (
    <DataTable tableId="price-list-products" pattern="ledger" mobile={{primary:"name",labels:{sku:"SKU",stock:"Stock",attributes:"Atributos",calculated_price:"Precio operativo",price_source:"Tipo de precio",estimated_margin:"Margen bruto",needs_recalculation:"Estado"},wide:["stock","attributes","calculated_price"]}}
        isLoading={isLoading} errorMessage={errorMessage} onRetry={onRetry}
        columns={columns}
        data={rows}
        emptyMessage="No hay productos para mostrar."
        columnVisibility={columnVisibility}
      />
  );
}
