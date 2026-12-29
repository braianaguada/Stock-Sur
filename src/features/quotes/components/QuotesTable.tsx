import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, FileDown, Trash2 } from "lucide-react";
import { StatusBadge, PrimaryCell, MoneyCell } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { QUOTE_STATUS_LABELS } from "@/features/quotes/constants";
import { businessDateFromTimestamp, formatBusinessDate } from "@/lib/formatters";
import type { QuoteListRow } from "@/features/quotes/types";

type QuotesTableProps = {
  quotes: QuoteListRow[];
  isLoading: boolean;
  isError: boolean;
  hasSearch: boolean;
  exportingId: string | null;
  canExport: boolean;
  canDelete: boolean;
  onRetry: () => void;
  onView: (quote: QuoteListRow, trigger: HTMLButtonElement) => void;
  onExport: (quote: QuoteListRow) => void;
  onDelete: (quote: QuoteListRow) => void;
};

export function QuotesTable({
  quotes,
  isLoading,
  isError,
  hasSearch,
  exportingId,
  canExport, canDelete,
  onRetry,
  onView,
  onExport,
  onDelete,
}: QuotesTableProps) {
  const columns = useMemo<ColumnDef<QuoteListRow, unknown>[]>(() => [
    {
      accessorKey: "quote_number",
      header: () => "Número",
      cell: ({ row }) => <span className="font-mono">{row.original.quote_number}</span>,
    },
    {
      accessorKey: "customer_name",
      header: () => "Cliente",
      cell: ({ row }) => (
        <PrimaryCell title={row.original.customer_name ?? row.original.customers?.name ?? "—"} />
      ),
    },
    {
      accessorKey: "status",
      header: () => "Estado",
      cell: ({ row }) => (
        <StatusBadge
          tone={
            row.original.status === "ACCEPTED"
              ? "success"
              : row.original.status === "REJECTED"
                ? "danger"
                : row.original.status === "SENT"
                  ? "info"
                  : "muted"
          }
        >
          {QUOTE_STATUS_LABELS[row.original.status] ?? row.original.status}
        </StatusBadge>
      ),
    },
    {
      accessorKey: "total",
      header: () => <div className="text-right">Total</div>,
      cell: ({ row }) => (
        <MoneyCell value={Number(row.original.total)} />
      ),
    },
    {
      accessorKey: "created_at",
      header: () => "Fecha",
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {formatBusinessDate(businessDateFromTimestamp(row.original.created_at))}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => "Acciones",
      cell: ({ row }) => (
        <RowActions>
          <RowActionButton id={`quote-view-${row.original.id}`} label={`Ver presupuesto #${row.original.quote_number}`} tone="view" onClick={(event) => onView(row.original,event.currentTarget)}>
            <Eye className="h-4 w-4" />
          </RowActionButton>
          {canExport ? <RowActionButton label={`Preparar PDF #${row.original.quote_number}`} disabled={Boolean(exportingId)} onClick={() => onExport(row.original)}>
            <FileDown className="h-4 w-4" />
          </RowActionButton> : null}
          {canDelete ? <RowActionButton label={`Eliminar presupuesto #${row.original.quote_number}`} tone="danger" onClick={() => onDelete(row.original)}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </RowActionButton> : null}
        </RowActions>
      ),
      meta: {
        className: "min-w-[136px] text-right",
      },
    },
  ], [canDelete, canExport, exportingId, onDelete, onExport, onView]);

  return (
    <DataTable tableId="quotes-list" pattern="list" mobile={{primary:"customer_name",labels:{"quote_number":"Número","status":"Estado","total":"Total","created_at":"Fecha"}}}
      columns={columns}
      data={quotes}
      isLoading={isLoading}
      errorMessage={isError ? "No se pudieron cargar los presupuestos." : undefined}
      onRetry={onRetry}
      getRowId={quote => quote.id}
      emptyMessage={hasSearch ? "No hay presupuestos que coincidan con la búsqueda." : "No hay presupuestos."}
    />
  );
}
