import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Pencil, Trash2 } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { DataTable } from "@/components/data-table/DataTable";
import { PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import type { Customer } from "@/features/customers/types";
import { canUseCustomerForInvoiceA } from "@/features/customers/fiscal";

type CustomersDataTableProps = {
  customers: Customer[];
  isLoading: boolean;
  error?: unknown;
  onRetry?: () => void;
  onViewAccount: (customer: Customer) => void;
  onEdit: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
};

export function CustomersDataTable({
  customers,
  isLoading,
  error,
  onRetry,
  onViewAccount,
  onEdit,
  onDelete,
}: CustomersDataTableProps) {
  const columns = useMemo<ColumnDef<Customer, unknown>[]>(() => [
    {
      accessorKey: "name",
      header: () => "Nombre",
      cell: ({ row }) => (
        <PrimaryCell
          title={row.original.name}
        />
      ),
    },
    {
      accessorKey: "cuit",
      header: () => "CUIT",
      cell: ({ row }) => <span className="font-mono tabular-nums whitespace-nowrap">{row.original.cuit ?? "—"}</span>,
    },
    {
      accessorKey: "email",
      header: () => "Correo",
      cell: ({ row }) => row.original.email ?? "—",
    },
    {
      accessorKey: "phone",
      header: () => "Teléfono",
      cell: ({ row }) => row.original.phone ?? "—",
    },
    {
      accessorKey: "account_due_days",
      header: () => "Vencimiento",
      cell: ({ row }) => `${row.original.account_due_days ?? 30} días`,
      meta: {
        className: "w-[120px]",
      },
    },
    {
      accessorKey: "is_occasional",
      header: () => "Tipo",
      cell: ({ row }) => (
        <StatusBadge tone={row.original.is_occasional ? "muted" : "success"}>
          {row.original.is_occasional ? "Sistema legacy" : "Registrado"}
        </StatusBadge>
      ),
    },
    {
      id: "fiscal",
      header: () => "Factura A",
      cell: ({ row }) => {
        const readiness = canUseCustomerForInvoiceA(row.original, row.original.fiscal_profile);
        const validation = row.original.fiscal_profile?.validation_status;
        return <StatusBadge tone={row.original.is_occasional ? "muted" : readiness.allowed ? "success" : validation === "ERROR" ? "danger" : "warning"}>
          {row.original.is_occasional ? "No aplica" : readiness.allowed ? "Listo" : validation === "ERROR" ? "Error de validación" : validation === "VALIDATED_AUTO" ? "Revisar datos" : "Pendiente"}
        </StatusBadge>;
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => (
        <RowActions>
          <RowActionButton
            label={row.original.is_occasional ? "El cliente ocasional no tiene cuenta corriente" : "Ver cuenta corriente"}
            tone="view"
            disabled={row.original.is_occasional}
            onClick={() => onViewAccount(row.original)}
          >
            <Eye className="h-4 w-4" />
          </RowActionButton>
          <RowActionButton
            label={row.original.is_occasional ? "Cliente ocasional no se edita desde Clientes" : "Editar"}
            tone="edit"
            disabled={row.original.is_occasional}
            onClick={() => onEdit(row.original)}
          >
            <Pencil className="h-4 w-4" />
          </RowActionButton>
          <RowActionButton
            label={row.original.is_occasional ? "Cliente ocasional no se elimina desde Clientes" : "Eliminar"}
            tone="danger"
            disabled={row.original.is_occasional}
            onClick={() => onDelete(row.original)}
          >
            <Trash2 className="h-4 w-4" />
          </RowActionButton>
        </RowActions>
      ),
      meta: {
        className: "min-w-[136px] text-right",
        cellClassName: "text-right",
      },
    },
  ], [onDelete, onEdit, onViewAccount]);

  return (
    <DataTable
      tableId="customers-list" pattern="list"
      mobile={{primary:"name",labels:{cuit:"CUIT",email:"Correo",phone:"Teléfono",account_due_days:"Vencimiento",is_occasional:"Tipo",fiscal:"Factura A"}}}
      getRowId={(row) => row.id}
      columns={columns}
      data={customers}
      isLoading={isLoading}
      errorMessage={error ? "No se pudieron cargar los clientes" : undefined}
      onRetry={onRetry}
      emptyMessage="No hay clientes para mostrar"
    />
  );
}
