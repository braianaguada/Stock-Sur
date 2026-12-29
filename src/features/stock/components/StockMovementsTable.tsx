import { Eye } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { StatusBadge, PrimaryCell } from "@/components/common/VisualSystem";
const movementDateTime = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
import { buildItemDisplayMeta } from "@/lib/item-display";
import type { Movement, MovementType } from "@/features/stock/types";

type StockMovementsTableProps = {
  movements: Movement[];
  isLoading: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  hasFilters?: boolean;
  onView?: (movement: Movement) => void;
  pageSize: number;
  formatQuantity: (value: number, unit: string | null) => string;
  typeIcon: (type: MovementType) => JSX.Element;
  typeLabel: Record<MovementType, string>;
};

export function StockMovementsTable({
  movements,
  isLoading, errorMessage, onRetry, hasFilters, onView,
  pageSize,
  formatQuantity,
  typeIcon,
  typeLabel,
}: StockMovementsTableProps) {
  const columns = useMemo<ColumnDef<Movement, unknown>[]>(() => [
    {
      accessorKey: "created_at",
      header: () => "Fecha y hora",
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
          {movementDateTime.format(new Date(row.original.created_at))}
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
        <StatusBadge tone={row.original.type === "IN" ? "success" : row.original.type === "OUT" ? "danger" : "warning"} className="gap-1">
          {typeIcon(row.original.type)}
          {typeLabel[row.original.type]}
        </StatusBadge>
      ),
    },
    {
      id: "item",
      header: () => "Producto",
      cell: ({ row }) => (
        <PrimaryCell title={onView ? <button type="button" className="w-full break-words text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onView(row.original)}>{row.original.items?.name ?? "Producto no disponible"}</button> : row.original.items?.name ?? "—"} metadata={row.original.items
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
      cell: ({ row }) => <span className="text-sm text-muted-foreground break-words">{row.original.reference ?? "-"}</span>,
    },
    ...(onView ? [{ id: "actions", header: "Acciones", cell: ({ row }: { row: { original: Movement } }) => <RowActions><RowActionButton label="Ver movimiento" tone="view" onClick={() => onView(row.original)}><Eye className="h-4 w-4" /></RowActionButton></RowActions> }] : []),
  ], [formatQuantity, typeIcon, typeLabel, onView]);

  return (
    <DataTable tableId="stock-movements" pattern="list" mobile={{primary:"item",labels:{created_at:"Fecha y hora",created_by_name:"Usuario",type:"Tipo",quantity:"Cantidad",reference:"Referencia"},wide:["reference"]}}
      errorMessage={errorMessage} onRetry={onRetry}
      columns={columns}
      data={movements}
      isLoading={isLoading}
      emptyMessage={hasFilters ? "No hay movimientos que coincidan con la búsqueda." : "No hay movimientos para mostrar."}
      reserveEmptyRows={pageSize}
    />
  );
}
