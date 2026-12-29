import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { CategoryBadge, PrimaryCell } from "@/components/common/VisualSystem";
import { formatDateTime } from "@/lib/formatters";
import { buildItemDisplayMeta, buildItemDisplayName } from "@/lib/item-display";
import type { Movement, MovementType } from "@/features/stock/types";

type StockMovementsTableProps = {
  movements: Movement[];
  isLoading: boolean;
  pageSize: number;
  formatQuantity: (value: number, unit: string | null) => string;
  typeIcon: (type: MovementType) => JSX.Element;
  typeLabel: Record<MovementType, string>;
};

export function StockMovementsTable({
  movements,
  isLoading,
  pageSize,
  formatQuantity,
  typeIcon,
  typeLabel,
}: StockMovementsTableProps) {
  const columns = useMemo<ColumnDef<Movement, unknown>[]>(() => [
    {
      accessorKey: "created_at",
      header: () => "Fecha/Hora",
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {formatDateTime(row.original.created_at)}
        </span>
      ),
    },
    {
      accessorKey: "created_by_name",
      header: () => "Usuario",
      cell: ({ row }) => <span className="text-sm">{row.original.created_by_name ?? "Sistema"}</span>,
    },
    {
      accessorKey: "type",
      header: () => "Tipo",
      cell: ({ row }) => (
        <CategoryBadge className="gap-2">
          {typeIcon(row.original.type)}
          {typeLabel[row.original.type]}
        </CategoryBadge>
      ),
    },
    {
      id: "item",
      header: () => "Ítem",
      cell: ({ row }) => (
        <PrimaryCell title={row.original.items
              ? buildItemDisplayName({
                  name: row.original.items.name,
                  brand: row.original.items.brand,
                  model: row.original.items.model,
                  attributes: row.original.items.attributes,
                })
              : "-"} metadata={row.original.items
              ? buildItemDisplayMeta({
                  sku: row.original.items.sku,
                  brand: row.original.items.brand,
                  model: row.original.items.model,
                  attributes: row.original.items.attributes,
                })
              : ""} />
      ),
    },
    {
      accessorKey: "quantity",
      header: () => <div className="text-right">Cantidad</div>,
      cell: ({ row }) => (
        <div className="whitespace-nowrap text-right font-semibold tabular-nums">
          {formatQuantity(row.original.quantity, row.original.items?.unit ?? null)}
        </div>
      ),
    },
    {
      accessorKey: "reference",
      header: () => "Referencia",
      cell: ({ row }) => <span className="text-sm text-muted-foreground">{row.original.reference ?? "-"}</span>,
    },
  ], [formatQuantity, typeIcon, typeLabel]);

  return (
    <DataTable tableId="stock-movements" pattern="ledger"
      columns={columns}
      data={movements}
      isLoading={isLoading}
      emptyMessage="No hay movimientos para mostrar"
      density="compact"
      reserveEmptyRows={pageSize}
    />
  );
}
