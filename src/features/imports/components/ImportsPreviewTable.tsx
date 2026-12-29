import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { DataTable } from "@/components/data-table/DataTable";
import { MoneyCell, PrimaryCell } from "@/components/common/VisualSystem";

type PreviewRow = {
  supplier_code: string | null;
  raw_description: string;
  price: number;
};

type ImportsPreviewTableProps = {
  rows: PreviewRow[];
};

export function ImportsPreviewTable({ rows }: ImportsPreviewTableProps) {
  const [page, setPage] = useState(1);
  const pagination = usePaginationSlice({items: rows, page, pageSize: 50});
  const columns = useMemo<ColumnDef<PreviewRow, unknown>[]>(() => [
    {
      accessorKey: "raw_description",
      header: () => "Producto",
      cell: ({ row }) => (
        <PrimaryCell
          title={row.original.raw_description}
          metadata={row.original.supplier_code ? `Codigo ${row.original.supplier_code}` : "Sin codigo de proveedor"}
        />
      ),
    },
    {
      accessorKey: "price",
      header: () => <div className="text-right">Precio</div>,
      cell: ({ row }) => <MoneyCell value={row.original.price.toLocaleString("es-AR", { minimumFractionDigits: 2 })} format="plain" />,
      meta: { className: "text-right", cellClassName: "text-right" },
    },
  ], []);

  return <>
    <DataTable tableId="import-preview" pattern="import" columns={columns} data={pagination.pagedItems} emptyMessage="Sin filas para previsualizar" />
    {rows.length > 0 && <DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={rows.length}
      rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} onPageChange={setPage} itemLabel="filas" />}
  </>;
}
