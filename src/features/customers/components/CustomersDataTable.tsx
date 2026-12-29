import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Pencil, Archive, ArchiveRestore } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { DataTable } from "@/components/data-table/DataTable";
import { MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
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
  canEdit?: boolean;
};

export function CustomersDataTable({
  customers,
  isLoading,
  error,
  onRetry,
  onViewAccount,
  onEdit,
  onDelete,
  canEdit = true,
}: CustomersDataTableProps) {
  const columns = useMemo<ColumnDef<Customer, unknown>[]>(() => [
    {
      accessorKey: "name",
      header: () => "Nombre",
      cell: ({ row }) => (
        <PrimaryCell
          title={row.original.name}
          metadata={row.original.cuit ?? "Sin CUIT"}
        />
      ),
    },
    {
      id: "contact",
      header: () => "Contacto",
      cell: ({ row }) => <PrimaryCell title={row.original.phone || row.original.email || "—"} metadata={row.original.phone && row.original.email ? row.original.email : undefined} />,
    },
    {
      accessorKey: "account_due_days",
      header: () => "Plazo habitual",
      cell: ({ row }) => row.original.account_due_days === 0 ? "Contado" : `${row.original.account_due_days ?? 30} días`,
      meta: {
        className: "w-[120px]",
      },
    },
    {
      accessorKey: "is_occasional",
      header: () => "Estado",
      cell: ({ row }) => (
        <StatusBadge tone={row.original.archived_at ? "muted" : "success"}>{row.original.is_occasional ? "Sistema legacy" : row.original.archived_at ? "Oculto" : "Visible"}</StatusBadge>
      ),
    },
    {
      accessorKey: "account_balance",
      header: () => <div className="text-right">Saldo de cuenta</div>,
      cell: ({ row }) => row.original.account_balance === undefined ? "—" : <MoneyCell value={row.original.account_balance} />,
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
            label={row.original.is_occasional ? "El cliente ocasional no tiene cuenta corriente" : "Ver ficha"}
            tone="view"
            disabled={row.original.is_occasional}
            onClick={() => onViewAccount(row.original)}
          >
            <Eye className="h-4 w-4" />
          </RowActionButton>
          {canEdit && <RowActionButton
            label={row.original.is_occasional ? "Cliente ocasional no se edita desde Clientes" : "Editar"}
            tone="edit"
            disabled={row.original.is_occasional}
            onClick={() => onEdit(row.original)}
          >
            <Pencil className="h-4 w-4" />
          </RowActionButton>}
          {canEdit && <RowActionButton
            label={row.original.is_occasional ? "Cliente ocasional no se oculta desde Clientes" : row.original.archived_at ? "Mostrar en el listado" : "Ocultar del listado"}
            tone="view"
            disabled={row.original.is_occasional}
            onClick={() => onDelete(row.original)}
          >
            {row.original.archived_at ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          </RowActionButton>}
        </RowActions>
      ),
      meta: {
        className: "min-w-[136px] text-right",
        cellClassName: "text-right",
      },
    },
  ], [onDelete, onEdit, onViewAccount, canEdit]);

  return (
    <DataTable
      tableId="customers-list" pattern="list"
      mobile={{primary:"name",labels:{contact:"Contacto",account_due_days:"Plazo habitual",is_occasional:"Estado",account_balance:"Saldo",fiscal:"Factura A"}}}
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
