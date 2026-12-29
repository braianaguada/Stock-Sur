import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { HealthBadge, PrimaryCell } from "@/components/common/VisualSystem";
import { buildItemDisplayMeta } from "@/lib/item-display";
import { Eye, Plus } from "lucide-react";
import { RowActions, RowActionButton } from "@/components/common/RowActions";
import { cn } from "@/lib/utils";
import type { DemandProfile, StockHealth, StockRow } from "@/features/stock/types";

type StockCurrentTableProps = {
  rows: StockRow[];
  isLoading: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  hasFilters?: boolean;
  onView?: (row: StockRow) => void;
  onCreateMovement?: (row: StockRow) => void;
  pageSize: number;
  formatCoverage: (value: number | null, unit: "m" | "d") => string;
  formatQuantity: (value: number, unit: string | null) => string;
  healthLabel: Record<StockHealth, string>;
  demandProfileLabel: Record<DemandProfile, string>;
};

const healthTone: Record<StockHealth, "danger" | "warning" | "success" | "muted"> = { RED: "danger", YELLOW: "warning", GREEN: "success", GRAY: "muted" };

function CoverageBar({ row, formatCoverage }: { row: StockRow; formatCoverage: (value: number | null, unit: "m" | "d") => string }) {
  const isLowRot = row.low_rotation;
  const rawValue = isLowRot ? row.months_of_cover_low_rotation : row.days_of_cover;
  const maxScale = isLowRot ? 12 : 60; // months or days to reach 100%

  const pct = rawValue !== null && rawValue > 0
    ? Math.min(100, (rawValue / maxScale) * 100)
    : 0;

  const barColor =
    row.health === "RED" ? "bg-destructive"
    : row.health === "YELLOW" ? "bg-amber-500"
    : row.health === "GREEN" ? "bg-emerald-500"
    : "bg-muted-foreground/30";

  const label = formatCoverage(rawValue, isLowRot ? "m" : "d");

  return (
    <div className="min-w-[90px]">
      <div className="mb-1 text-right text-xs tabular-nums text-foreground/80">
        {label}
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted/50 overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all duration-500", barColor)}
          style={{ width: rawValue === null || rawValue <= 0 ? "0%" : `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function StockCurrentTable({
  rows,
  isLoading, errorMessage, onRetry, hasFilters, onView, onCreateMovement,
  pageSize,
  formatCoverage,
  formatQuantity,
  healthLabel,
  demandProfileLabel,
}: StockCurrentTableProps) {
  const columns = useMemo<ColumnDef<StockRow, unknown>[]>(() => [
    {
      accessorKey: "item_name",
      header: () => "Producto",
      cell: ({ row }) => (
        <PrimaryCell title={onView ? <button type="button" className="w-full break-words text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onView(row.original)}>{row.original.item_name}</button> : row.original.item_name} metadata={buildItemDisplayMeta({
              name: row.original.item_name,
              brand: row.original.item_brand,
              model: row.original.item_model,
              attributes: row.original.item_attributes,
            })} />
      ),
      meta: {
        className: "min-w-[13rem]",
      },
    },
    {
      accessorKey: "item_sku",
      header: () => "SKU",
      cell: ({ row }) => <span className="block break-words text-xs text-muted-foreground md:whitespace-nowrap">{row.original.item_sku}</span>,
      meta: {
        className: "min-w-[7rem]",
      },
    },
    {
      accessorKey: "item_unit",
      header: () => "Unidad",
      cell: ({ row }) => <span className="text-sm">{row.original.item_unit}</span>,
      meta: {
        className: "whitespace-nowrap",
      },
    },
    {
      id: "health",
      header: () => "Estado / demanda",
      cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <HealthBadge tone={healthTone[row.original.health]}>
            {healthLabel[row.original.health]}
          </HealthBadge>
          <span className="whitespace-nowrap text-xs text-muted-foreground">{demandProfileLabel[row.original.demand_profile]}</span>
        </div>
      ),
      meta: {
        className: "min-w-[8rem]",
      },
    },
    {
      id: "coverage",
      header: () => <div className="text-right">Cobertura</div>,
      cell: ({ row }) => (
        <CoverageBar row={row.original} formatCoverage={formatCoverage} />
      ),
      meta: {
        className: "min-w-[7rem]",
      },
    },
    {
      id: "total",
      header: () => <div className="text-right">Existencia</div>,
      cell: ({ row }) => (
        <div className={cn(
          "text-right text-sm font-semibold tabular-nums",
          row.original.total <= 0 ? "text-destructive" : "text-foreground",
        )}>
          {formatQuantity(row.original.total, row.original.item_unit)}
        </div>
      ),
      meta: {
        className: "whitespace-nowrap text-right",
      },
    },
    ...(onView || onCreateMovement ? [{ id: "actions", header: "Acciones", cell: ({ row }: { row: { original: StockRow } }) => <RowActions>{onView && <RowActionButton label="Ver existencias" tone="view" onClick={() => onView(row.original)}><Eye className="h-4 w-4" /></RowActionButton>}{onCreateMovement && <RowActionButton label="Nuevo movimiento del producto" tone="edit" onClick={() => onCreateMovement(row.original)}><Plus className="h-4 w-4" /></RowActionButton>}</RowActions> }] : []),
  ], [demandProfileLabel, formatCoverage, formatQuantity, healthLabel, onView, onCreateMovement]);

  return (
    <DataTable tableId="stock-current" pattern="list" mobile={{primary:"item_name",labels:{item_sku:"SKU",item_unit:"Unidad",health:"Estado / demanda",coverage:"Cobertura",total:"Existencia"},wide:["health"]}}
      errorMessage={errorMessage} onRetry={onRetry}
      columns={columns}
      data={rows}
      isLoading={isLoading}
      loadingMessage="Cargando..."
      emptyMessage={hasFilters ? "No hay productos que coincidan con los filtros." : "No hay stock para mostrar."}
      className="table-auto"
      reserveEmptyRows={pageSize}
    />
  );
}
